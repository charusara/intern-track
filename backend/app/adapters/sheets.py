import base64
from dataclasses import dataclass
from datetime import date, datetime
import hashlib
import json
from pathlib import Path
import time
from urllib.parse import quote

import httpx

from app.adapters.exceptions import ExternalServiceError, IntegrationNotConfiguredError
from app.config import settings

# ASN.1 DigestInfo prefix for SHA-256 (RFC 8017 Section 9.2)
_SHA256_DIGEST_INFO_PREFIX = bytes.fromhex("3031300d060960864801650304020105000420")


@dataclass
class LeaveSheetRow:
    intern_name: str
    requested_date: date | None
    leave_date: date
    leave_type: str
    leave_category: str
    approver_name: str
    reason: str
    comments: str


@dataclass
class WfhSheetRow:
    intern_name: str
    wfh_date: date
    notes: str


def _read_der_length(data: bytes, offset: int) -> tuple[int, int]:
    first = data[offset]
    offset += 1
    if first < 0x80:
        return first, offset
    num_bytes = first & 0x7F
    length = int.from_bytes(data[offset : offset + num_bytes], "big")
    return length, offset + num_bytes


def _read_der_element(data: bytes, offset: int) -> tuple[int, bytes, int]:
    tag = data[offset]
    length, pos = _read_der_length(data, offset + 1)
    value = data[pos : pos + length]
    return tag, value, pos + length


def parse_pkcs8_rsa_private_key(pem_str: str) -> tuple[int, int]:
    """Extract (modulus n, private exponent d) from a PKCS#8 RSA PEM private key."""
    lines = [
        line.strip()
        for line in pem_str.strip().splitlines()
        if line.strip() and not line.strip().startswith("-----")
    ]
    der = base64.b64decode("".join(lines))

    # PrivateKeyInfo SEQUENCE -> [version, AlgorithmIdentifier, privateKey OCTET STRING]
    tag, seq_bytes, _ = _read_der_element(der, 0)
    if tag != 0x30:
        raise ValueError("Invalid PKCS#8 DER structure")
    pos = 0
    _, _, pos = _read_der_element(seq_bytes, pos)  # version
    _, _, pos = _read_der_element(seq_bytes, pos)  # algorithm
    oct_tag, rsa_der, _ = _read_der_element(seq_bytes, pos)  # privateKey
    if oct_tag != 0x04:
        raise ValueError("Expected OCTET STRING inside PKCS#8 PrivateKeyInfo")

    # RSAPrivateKey SEQUENCE -> [version, n, e, d, ...]
    rsa_tag, rsa_seq, _ = _read_der_element(rsa_der, 0)
    if rsa_tag != 0x30:
        raise ValueError("Invalid RSAPrivateKey DER structure")
    rpos = 0
    _, _, rpos = _read_der_element(rsa_seq, rpos)  # version
    _, n_bytes, rpos = _read_der_element(rsa_seq, rpos)
    _, _, rpos = _read_der_element(rsa_seq, rpos)  # e
    _, d_bytes, _ = _read_der_element(rsa_seq, rpos)

    n = int.from_bytes(n_bytes, "big")
    d = int.from_bytes(d_bytes, "big")
    return n, d


def sign_rs256_jwt(payload: dict, private_key_pem: str) -> str:
    """Create a Google OAuth2 RS256-signed JWT assertion using pure Python."""
    header = {"alg": "RS256", "typ": "JWT"}
    b64_header = base64.urlsafe_b64encode(
        json.dumps(header, separators=(",", ":")).encode("utf-8")
    ).rstrip(b"=")
    b64_payload = base64.urlsafe_b64encode(
        json.dumps(payload, separators=(",", ":")).encode("utf-8")
    ).rstrip(b"=")
    signing_input = b64_header + b"." + b64_payload

    n, d = parse_pkcs8_rsa_private_key(private_key_pem)
    k = (n.bit_length() + 7) // 8
    digest = hashlib.sha256(signing_input).digest()
    t = _SHA256_DIGEST_INFO_PREFIX + digest
    ps_len = k - len(t) - 3
    if ps_len < 8:
        raise ValueError("RSA key size is too small for SHA-256 signature")
    em = b"\x00\x01" + (b"\xff" * ps_len) + b"\x00" + t
    m = int.from_bytes(em, "big")
    s = pow(m, d, n)
    signature = s.to_bytes(k, "big")
    b64_sig = base64.urlsafe_b64encode(signature).rstrip(b"=")
    return (signing_input + b"." + b64_sig).decode("ascii")


def parse_sheet_date(raw: str) -> date | None:
    cleaned = raw.strip()
    if not cleaned:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%d %b %Y", "%d %B %Y"):
        try:
            return datetime.strptime(cleaned, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Unrecognized date format in Leave Tracker sheet: {raw!r}")


class SheetsAdapter:
    """Reads Leave Tracker rows from Google Sheets API using a Service Account."""

    OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
    SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly"

    def _load_service_account(self) -> dict:
        raw = settings.google_service_account_json.strip()
        if not raw or not settings.google_sheet_id:
            raise IntegrationNotConfiguredError(
                "Google Sheets sync requires GOOGLE_SHEET_ID and GOOGLE_SERVICE_ACCOUNT_JSON."
            )
        if raw.startswith("{"):
            return json.loads(raw)
        path = Path(raw)
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
        raise IntegrationNotConfiguredError(
            "GOOGLE_SERVICE_ACCOUNT_JSON must be valid JSON or a path to a JSON key file."
        )

    def _get_access_token(self) -> str:
        sa = self._load_service_account()
        now = int(time.time())
        assertion = sign_rs256_jwt(
            {
                "iss": sa["client_email"],
                "scope": self.SHEETS_SCOPE,
                "aud": self.OAUTH_TOKEN_URL,
                "iat": now,
                "exp": now + 3600,
            },
            sa["private_key"],
        )
        resp = httpx.post(
            self.OAUTH_TOKEN_URL,
            data={
                "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                "assertion": assertion,
            },
            timeout=15.0,
        )
        if resp.status_code != 200:
            raise ExternalServiceError(
                f"Google Service Account token exchange failed: {resp.status_code} {resp.text}"
            )
        return resp.json()["access_token"]

    def fetch_leave_rows(self) -> list[LeaveSheetRow]:
        token = self._get_access_token()
        encoded_range = quote(settings.google_sheet_range, safe="!")
        url = (
            f"https://sheets.googleapis.com/v4/spreadsheets/"
            f"{settings.google_sheet_id}/values/{encoded_range}"
        )
        resp = httpx.get(url, headers={"Authorization": f"Bearer {token}"}, timeout=20.0)
        if resp.status_code != 200:
            raise ExternalServiceError(
                f"Failed to read Google Sheet: {resp.status_code} {resp.text}"
            )
        values = resp.json().get("values", [])
        if len(values) < 2:
            return []

        headers = [h.strip().lower() for h in values[0]]
        col_index = {name: idx for idx, name in enumerate(headers)}

        def get_cell(row: list[str], *candidates: str) -> str:
            for cand in candidates:
                idx = col_index.get(cand)
                if idx is not None and idx < len(row):
                    return str(row[idx]).strip()
            return ""

        parsed: list[LeaveSheetRow] = []
        for row in values[1:]:
            intern_name = get_cell(row, "intern name", "intern", "name")
            leave_date_raw = get_cell(row, "leave date", "date")
            if not intern_name or not leave_date_raw:
                continue
            leave_date = parse_sheet_date(leave_date_raw)
            if leave_date is None:
                continue
            req_raw = get_cell(row, "requested date", "request date")
            parsed.append(
                LeaveSheetRow(
                    intern_name=intern_name,
                    requested_date=parse_sheet_date(req_raw) if req_raw else None,
                    leave_date=leave_date,
                    leave_type=get_cell(row, "leave type", "day type") or "Full Day",
                    leave_category=get_cell(row, "leave category", "category") or "casual",
                    approver_name=get_cell(row, "approver name", "approver"),
                    reason=get_cell(row, "reason"),
                    comments=get_cell(row, "comments", "comment"),
                )
            )
        return parsed

    def fetch_wfh_rows(self) -> list[WfhSheetRow]:
        token = self._get_access_token()
        encoded_range = quote(settings.google_wfh_sheet_range, safe="!")
        url = (
            f"https://sheets.googleapis.com/v4/spreadsheets/"
            f"{settings.google_sheet_id}/values/{encoded_range}"
        )
        resp = httpx.get(url, headers={"Authorization": f"Bearer {token}"}, timeout=20.0)
        if resp.status_code != 200:
            raise ExternalServiceError(
                f"Failed to read WFH Google Sheet: {resp.status_code} {resp.text}"
            )
        values = resp.json().get("values", [])
        if len(values) < 2:
            return []

        headers = [h.strip().lower() for h in values[0]]
        col_index = {name: idx for idx, name in enumerate(headers)}

        def get_cell(row: list[str], *candidates: str) -> str:
            for cand in candidates:
                idx = col_index.get(cand)
                if idx is not None and idx < len(row):
                    return str(row[idx]).strip()
            return ""

        parsed: list[WfhSheetRow] = []
        for row in values[1:]:
            intern_name = get_cell(row, "intern name", "intern", "name")
            date_raw = get_cell(row, "wfh date", "date")
            if not intern_name or not date_raw:
                continue
            wfh_date = parse_sheet_date(date_raw)
            if wfh_date is None:
                continue
            parsed.append(
                WfhSheetRow(
                    intern_name=intern_name,
                    wfh_date=wfh_date,
                    notes=get_cell(row, "notes", "reason", "comments"),
                )
            )
        return parsed
