from collections.abc import Callable
from typing import Any

import httpx

from app.adapters.exceptions import ExternalServiceError, IntegrationNotConfiguredError
from app.config import settings


class GeminiAdapter:
    """Gemini API adapter supporting structured read-only function calling."""

    BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
    FALLBACK_MODELS = (
        "gemini-3.1-flash-lite",
        "gemini-3.1-flash-lite-preview",
        "gemini-3-flash-preview",
        "gemini-flash-latest",
    )

    def _candidate_models(self) -> list[str]:
        raw = [settings.gemini_model.strip(), *self.FALLBACK_MODELS]
        ordered: list[str] = []
        for m in raw:
            if m and m not in ordered:
                ordered.append(m)
        return ordered

    def generate_with_tools(
        self,
        *,
        system_instruction: str,
        user_prompt: str,
        tool_declarations: list[dict],
        tool_executor: Callable[[str, dict], Any],
        max_turns: int = 6,
    ) -> tuple[str, list[str]]:
        if not settings.gemini_api_key:
            raise IntegrationNotConfiguredError(
                "GEMINI_API_KEY is not configured on the backend."
            )

        last_error: ExternalServiceError | None = None

        for model_name in self._candidate_models():
            url = f"{self.BASE_URL}/{model_name}:generateContent"
            contents: list[dict] = [
                {"role": "user", "parts": [{"text": user_prompt}]}
            ]
            tools_used: list[str] = []
            try_next_model = False

            for _ in range(max_turns):
                payload = {
                    "system_instruction": {"parts": [{"text": system_instruction}]},
                    "contents": contents,
                    "tools": [{"function_declarations": tool_declarations}],
                    "generationConfig": {"temperature": 0.2},
                }
                resp = httpx.post(
                    url,
                    params={"key": settings.gemini_api_key},
                    json=payload,
                    timeout=30.0,
                )
                if resp.status_code != 200:
                    last_error = ExternalServiceError(
                        f"Gemini API error {resp.status_code}: {resp.text}"
                    )
                    # Retired/unavailable model (404) or transient overload (503) -> try fallback model.
                    if resp.status_code in {404, 503}:
                        try_next_model = True
                        break
                    raise last_error

                data = resp.json()
                candidates = data.get("candidates", [])
                if not candidates:
                    raise ExternalServiceError("Gemini API returned no candidates.")

                model_content = candidates[0].get("content", {})
                parts = model_content.get("parts", [])
                contents.append({"role": "model", "parts": parts})

                function_calls = [p["functionCall"] for p in parts if "functionCall" in p]
                if not function_calls:
                    text_parts = [p["text"] for p in parts if "text" in p]
                    return "\n".join(text_parts).strip(), tools_used

                response_parts: list[dict] = []
                for call in function_calls:
                    fn_name = call["name"]
                    fn_args = call.get("args", {}) or {}
                    tools_used.append(fn_name)
                    result = tool_executor(fn_name, fn_args)
                    response_parts.append(
                        {
                            "functionResponse": {
                                "name": fn_name,
                                "response": {"result": result},
                            }
                        }
                    )
                contents.append({"role": "user", "parts": response_parts})

            if not try_next_model:
                break

        if last_error is not None:
            raise last_error
        raise ExternalServiceError("Gemini assistant exceeded maximum tool-call turns.")
