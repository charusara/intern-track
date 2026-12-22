import json

from tests.conftest import auth_headers, login_head


def test_ai_assistant_role_scoping_no_emails_and_exports(client, fakes):
    head_jwt = login_head(client)
    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mentor1@example.com", "name": "Mentor One", "role": "mentor"},
    ).json()
    client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "outsider@example.com", "name": "Outsider Intern", "role": "intern"},
    )
    client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Sana",
            "email": "secret-intern@example.com",
            "start_date": "2026-12-01",
            "mentor_id": m1["id"],
        },
    )
    client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "HiddenPeer",
            "email": "hidden-peer@example.com",
            "start_date": "2026-12-01",
        },
    )

    # Intern users have no portal login access (403)
    intern_login = client.post("/auth/google", json={"token": "outsider-token"})
    assert intern_login.status_code == 403

    # Mentor CAN ask AI assistant, strictly scoped to their assigned interns (Sana only, not HiddenPeer)
    fakes["gemini"].last_tool_results.clear()
    m1_jwt = client.post("/auth/google", json={"token": "mentor1-token"}).json()["access_token"]
    assert (
        client.post(
            "/assistant/cohort-report",
            headers=auth_headers(m1_jwt),
        ).status_code
        == 403
    )
    m_ask = client.post(
        "/assistant/ask",
        headers=auth_headers(m1_jwt),
        json={"question": "How are my assigned interns doing?"},
    )
    assert m_ask.status_code == 200
    mentor_tools_payload = json.dumps(fakes["gemini"].last_tool_results)
    assert "Sana" in mentor_tools_payload
    assert "HiddenPeer" not in mentor_tools_payload
    assert "secret-intern@example.com" not in mentor_tools_payload

    # Head asks a question -> sees all interns and never leaks email addresses
    fakes["gemini"].last_tool_results.clear()
    ask = client.post(
        "/assistant/ask",
        headers=auth_headers(head_jwt),
        json={"question": "Prepare a cohort summary"},
    )
    assert ask.status_code == 200
    assert "active interns" in ask.json()["answer"]
    serialized_tools = json.dumps(fakes["gemini"].last_tool_results)
    assert "secret-intern@example.com" not in serialized_tools
    assert "HiddenPeer" in serialized_tools

    # Export PDF and DOCX
    pdf_resp = client.post(
        "/assistant/export",
        headers=auth_headers(head_jwt),
        json={"title": "Cohort Report", "content": ask.json()["answer"], "format": "pdf"},
    )
    assert pdf_resp.status_code == 200
    assert pdf_resp.content.startswith(b"%PDF-1.4")

    docx_resp = client.post(
        "/assistant/export",
        headers=auth_headers(head_jwt),
        json={"title": "Cohort Report", "content": ask.json()["answer"], "format": "docx"},
    )
    assert docx_resp.status_code == 200
    assert docx_resp.content.startswith(b"PK")


def test_gemini_adapter_falls_back_when_configured_model_returns_404(monkeypatch) -> None:
    from types import SimpleNamespace

    from app.adapters.gemini import GeminiAdapter
    from app.config import settings

    called_urls: list[str] = []

    def fake_post(url: str, **kwargs):
        called_urls.append(url)
        if "gemini-2.5-flash:" in url:
            return SimpleNamespace(status_code=404, text='{"error":{"code":404,"status":"NOT_FOUND"}}')
        return SimpleNamespace(
            status_code=200,
            json=lambda: {
                "candidates": [{"content": {"parts": [{"text": "Top intern is Aarav."}]}}]
            },
        )

    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    monkeypatch.setattr(settings, "gemini_model", "gemini-2.5-flash")
    monkeypatch.setattr("app.adapters.gemini.httpx.post", fake_post)

    answer, tools = GeminiAdapter().generate_with_tools(
        system_instruction="sys",
        user_prompt="hi",
        tool_declarations=[],
        tool_executor=lambda name, args: {},
    )
    assert answer == "Top intern is Aarav."
    assert tools == []
    assert len(called_urls) == 2
    assert "gemini-2.5-flash:generateContent" in called_urls[0]
    assert "gemini-3.1-flash-lite:generateContent" in called_urls[1]
