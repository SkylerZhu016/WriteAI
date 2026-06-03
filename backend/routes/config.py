from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from backend.config import get_config, set_config, mask_api_key

router = APIRouter(prefix="/api/config", tags=["config"])

class ApiKeyRequest(BaseModel):
    key: str

class ModelConfigRequest(BaseModel):
    default: str
    fallback: str = ""
    style_model: str = ""
    outline_model: str = ""
    writing_model: str = ""
    review_model: str = ""
    base_url: str = ""

@router.post("/apikey", status_code=201)
def set_api_key(req: ApiKeyRequest):
    if not req.key or len(req.key.strip()) < 3:
        raise HTTPException(400, "API key too short")
    set_config("api_key", req.key.strip())
    from backend.ai_client import reset_ai_client
    reset_ai_client()
    return {"status": "ok"}

@router.get("/apikey")
def get_api_key():
    key = get_config("api_key")
    if not key:
        return {"key": None}
    return {"key": mask_api_key(key)}

@router.post("/model")
def set_model_config(req: ModelConfigRequest):
    import json
    payload = req.model_dump() if hasattr(req, "model_dump") else req.dict()
    set_config("model_config", json.dumps(payload))
    set_config("base_url", req.base_url.strip())
    from backend.ai_client import reset_ai_client
    reset_ai_client()
    return {"status": "ok"}

@router.get("/model")
def get_model_config():
    val = get_config("model_config")
    base_url = get_config("base_url") or ""
    if not val:
        return {"default": "", "fallback": "", "base_url": base_url}
    import json
    data = json.loads(val)
    data["base_url"] = base_url
    return data

@router.get("/models")
async def list_models():
    """Fetch available models from the configured OpenAI-compatible API."""
    api_key = get_config("api_key")
    if not api_key:
        raise HTTPException(400, "API key not configured")
    
    base_url = get_config("base_url") or "https://api.openai.com/v1"
    
    import httpx
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(
                f"{base_url}/models",
                headers={"Authorization": f"Bearer {api_key}"}
            )
            if resp.status_code != 200:
                raise HTTPException(502, f"Failed to fetch models: {resp.status_code}")
            data = resp.json()
            models = [m["id"] for m in data.get("data", [])]
            models.sort()
            return {"models": models}
    except httpx.TimeoutException:
        raise HTTPException(504, "Model list request timed out")
    except Exception as e:
        raise HTTPException(502, f"Failed to fetch models: {str(e)}")
