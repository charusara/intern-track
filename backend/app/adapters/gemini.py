from collections.abc import Callable
from typing import Any

import httpx

from app.adapters.exceptions import ExternalServiceError, IntegrationNotConfiguredError
from app.config import settings


class GeminiAdapter:
    """Gemini API adapter supporting structured read-only function calling."""

    BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"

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

        url = f"{self.BASE_URL}/{settings.gemini_model}:generateContent"
        contents: list[dict] = [
            {"role": "user", "parts": [{"text": user_prompt}]}
        ]
        tools_used: list[str] = []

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
                raise ExternalServiceError(
                    f"Gemini API error {resp.status_code}: {resp.text}"
                )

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

        raise ExternalServiceError("Gemini assistant exceeded maximum tool-call turns.")
