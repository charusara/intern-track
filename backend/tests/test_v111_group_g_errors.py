from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import auth_headers, login_head


def test_standardized_error_shape_and_request_id(client: TestClient) -> None:
    # 1. 401 unauthorized (invalid / expired token)
    unauth = client.get("/auth/me", headers={"Authorization": "Bearer expired.invalid.jwt"})
    assert unauth.status_code == 401
    body = unauth.json()
    assert body["code"] == "unauthorized"
    assert "message" in body and body["message"]
    assert body["request_id"]
    assert unauth.headers.get("X-Request-ID") == body["request_id"]

    # 2. 403 forbidden (mentor tries manager-only endpoint)
    head_jwt = login_head(client)
    create_mentor = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"name": "Mentor One", "email": "mentor1@example.com", "role": "mentor"},
    )
    assert create_mentor.status_code == 201
    mentor_token = client.post(
        "/auth/google", json={"token": "mentor1-token"}
    ).json()["access_token"]
    forb = client.get("/people/users", headers=auth_headers(mentor_token))
    assert forb.status_code == 403
    f_body = forb.json()
    assert f_body["code"] == "forbidden"
    assert "request_id" in f_body and f_body["request_id"]
    assert f_body["hint"]

    # 3. 404 not found
    not_found = client.get("/people/interns/999999", headers=auth_headers(head_jwt))
    assert not_found.status_code == 404
    nf_body = not_found.json()
    assert nf_body["code"] == "not_found"
    assert nf_body["request_id"]

    # 4. 422 Pydantic validation error returns field_errors map + clean message
    bad_score = client.post(
        "/scoring/subject-scores",
        headers=auth_headers(head_jwt),
        json={
            "intern_id": 1,
            "scores": [{"subject": "Excel", "score": 99, "comment": ""}],
        },
    )
    assert bad_score.status_code == 422
    v_body = bad_score.json()
    assert v_body["code"] == "validation_error"
    assert isinstance(v_body["field_errors"], dict)
    assert len(v_body["field_errors"]) >= 1
    assert v_body["request_id"]

    # 5. 500 unexpected internal error includes request_id & never leaks tracebacks
    @app.get("/_test_internal_error")
    def _boom():
        raise RuntimeError("sensitive internal secret trace")

    with TestClient(app, raise_server_exceptions=False) as err_client:
        crash = err_client.get("/_test_internal_error", headers={"X-Request-ID": "req-groupg-500"})
        assert crash.status_code == 500
        c_body = crash.json()
        assert c_body["code"] == "internal_error"
        assert c_body["request_id"] == "req-groupg-500"
        assert "req-groupg-500" in (c_body["hint"] or "")
        assert "sensitive internal secret trace" not in crash.text
