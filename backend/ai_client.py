import logging
import os
import httpx
from openai import AsyncOpenAI
from backend.config import get_config

logger = logging.getLogger(__name__)

class ConfigError(Exception):
    pass

class AIServiceError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code

def _first_non_empty(*values: str | None) -> str:
    for value in values:
        if value and value.strip():
            return value.strip()
    return ""


def _normalize_base_url(base_url: str) -> str:
    return base_url.rstrip("/")


def _extract_error_message(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        if isinstance(data, dict):
            error = data.get("error")
            if isinstance(error, dict):
                return str(error.get("message") or error.get("code") or data)[:1000]
            if error:
                return str(error)[:1000]
            return str(data)[:1000]
    except Exception:
        pass
    return resp.text[:1000] or resp.reason_phrase


def _is_model_unavailable_error(message: str) -> bool:
    text = message.lower()
    markers = (
        "no available channel",
        "model not found",
        "model_not_found",
        "invalid model",
        "does not exist",
        "under group",
    )
    return any(marker in text for marker in markers)


class AIClient:
    def __init__(self):
        api_key = _first_non_empty(get_config("api_key"), os.getenv("OPENAI_API_KEY"))
        if not api_key:
            raise ConfigError("API key not configured. Please set API key in settings or OPENAI_API_KEY in .env.")
        base_url = _first_non_empty(get_config("base_url"), os.getenv("OPENAI_BASE_URL"), "https://api.openai.com/v1")
        self.base_url = _normalize_base_url(base_url)
        self.api_key = api_key
        self.client = AsyncOpenAI(base_url=self.base_url, api_key=api_key)
        model_config = get_config("model_config")
        self.default_model = ""
        self.fallback_model = ""
        if model_config:
            import json
            try:
                mc = json.loads(model_config)
                self.default_model = _first_non_empty(mc.get("default"))
                self.fallback_model = _first_non_empty(mc.get("fallback"))
            except Exception:
                pass
        if not self.default_model:
            self.default_model = _first_non_empty(os.getenv("OPENAI_MODEL"), "gpt-4o")
    
    async def chat_completion(self, messages: list, model: str = None, temperature: float = 0.7, max_tokens: int = 4096) -> str:
        import asyncio
        models = [model] if model else [self.default_model]
        if not model and self.fallback_model and self.fallback_model not in models:
            models.append(self.fallback_model)

        last_error = None
        for candidate_model in models:
            try:
                return await self._chat_completion_once(candidate_model, messages, temperature, max_tokens)
            except AIServiceError as e:
                last_error = e
                if not _is_model_unavailable_error(str(e)):
                    raise
        if last_error:
            raise last_error
        raise AIServiceError("No model configured", 400)

    async def _chat_completion_once(self, model: str, messages: list, temperature: float, max_tokens: int) -> str:
        import time, asyncio
        payload = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
        }
        endpoint = f"{self.base_url}/chat/completions"
        
        for attempt in range(2):  # 1 retry
            try:
                start = time.time()
                async with httpx.AsyncClient(timeout=120) as client:
                    resp = await client.post(endpoint, headers=headers, json=payload)
                elapsed = time.time() - start
                if resp.status_code >= 400:
                    detail = _extract_error_message(resp)
                    if resp.status_code in (401, 403):
                        raise AIServiceError(f"API authentication or access error ({resp.status_code}): {detail}", resp.status_code)
                    if resp.status_code == 429:
                        raise AIServiceError("Rate limit exceeded. Please try again later.", 429)
                    if 500 <= resp.status_code < 600:
                        raise AIServiceError(f"AI service temporarily unavailable ({resp.status_code}): {detail}", 502)
                    raise AIServiceError(f"AI service rejected request ({resp.status_code}): {detail}", resp.status_code)
                data = resp.json()
                usage = data.get("usage") or {}
                logger.info(
                    "AI call: model=%s, tokens_in=%s, tokens_out=%s, duration=%.1fs",
                    model,
                    usage.get("prompt_tokens", "unknown"),
                    usage.get("completion_tokens", "unknown"),
                    elapsed,
                )
                choices = data.get("choices") or []
                if not choices:
                    raise AIServiceError("AI service returned no choices")
                message = choices[0].get("message") or {}
                content = message.get("content")
                if content is None:
                    raise AIServiceError("AI service returned empty content")
                return content
            except asyncio.TimeoutError:
                if attempt == 1:
                    raise AIServiceError("AI service timeout after 120s", 504)
            except AIServiceError:
                raise
            except (httpx.TimeoutException, httpx.ConnectError, httpx.NetworkError) as e:
                if attempt == 1:
                    raise AIServiceError(f"AI service network error: {e}", 502)
            except Exception as e:
                if attempt == 1:
                    raise AIServiceError(f"AI service error: {e}")
            await asyncio.sleep(1)  # brief wait before retry

# Singleton with config-change detection
_client = None
_client_config_hash = None

def _config_hash():
    """Hash of current config to detect changes."""
    import hashlib
    key = _first_non_empty(get_config("api_key"), os.getenv("OPENAI_API_KEY"))
    url = _first_non_empty(get_config("base_url"), os.getenv("OPENAI_BASE_URL"))
    model = get_config("model_config") or os.getenv("OPENAI_MODEL") or ""
    return hashlib.md5(f"{key}:{url}:{model}".encode()).hexdigest()

def get_ai_client() -> AIClient:
    global _client, _client_config_hash
    current_hash = _config_hash()
    if _client is None or _client_config_hash != current_hash:
        _client = AIClient()
        _client_config_hash = current_hash
    return _client

def reset_ai_client():
    global _client, _client_config_hash
    _client = None
    _client_config_hash = None
