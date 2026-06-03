from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from backend.ai_client import get_ai_client, ConfigError, AIServiceError
from backend.ai_queue import get_ai_queue
from pathlib import Path
from backend.routes.writing import load_all_settings, load_reference_texts

router = APIRouter(prefix="/api/ai", tags=["ai"])

class OptimizeRequest(BaseModel):
    text: str
    context: str = ""

class GenerateRequest(BaseModel):
    prompt: str
    context: str = ""

def load_prompt(name: str) -> str:
    path = Path(__file__).parent.parent.parent / "config" / "prompts" / f"{name}.txt"
    if path.exists():
        return path.read_text(encoding="utf-8")
    return ""


def build_project_context(extra_context: str = "") -> str:
    parts = []
    settings_text = load_all_settings()
    if settings_text:
        parts.append(f"项目设定资料（必须优先遵循）：\n{settings_text[:5000]}")
    reference_text = load_reference_texts(max_chars=5000)
    if reference_text:
        parts.append(f"导入正文参考（用于语气、连续性和事实；不要照抄）：\n{reference_text}")
    if extra_context:
        parts.append(f"当前编辑器上下文：\n{extra_context}")
    return "\n\n".join(parts)

@router.post("/optimize")
async def optimize_text(req: OptimizeRequest):
    if not req.text.strip():
        raise HTTPException(400, "No text to optimize")
    try:
        client = get_ai_client()
        queue = get_ai_queue()
        project_context = build_project_context(req.context)
        messages = [
            {"role": "system", "content": "你是中文小说编辑助手。必须使用中文。在保留原意、人物、设定和语气的前提下润色文本。只返回润色后的中文文本，不要解释。"},
            {"role": "user", "content": f"项目/上下文：\n{project_context}\n\n需要润色的文本：\n{req.text}"}
        ]
        result = await queue.enqueue(client.chat_completion, messages, temperature=0.7)
        return {"original": req.text, "optimized": result.strip()}
    except ConfigError as e:
        raise HTTPException(400, str(e))
    except AIServiceError as e:
        raise HTTPException(e.status_code, str(e))

@router.post("/generate")
async def generate_text(req: GenerateRequest):
    if not req.prompt.strip():
        raise HTTPException(400, "No prompt provided")
    try:
        client = get_ai_client()
        queue = get_ai_queue()
        project_context = build_project_context(req.context)
        messages = [
            {"role": "system", "content": "你是中文小说创作助手。必须使用中文，必须优先遵循项目设定、已有正文和当前上下文。不要输出英文，不要脱离设定另起炉灶。只返回生成的中文正文或设定内容，不要解释。"},
            {"role": "user", "content": f"项目/上下文：\n{project_context}\n\n用户指令：\n{req.prompt}"}
        ]
        result = await queue.enqueue(client.chat_completion, messages, temperature=0.8)
        return {"generated": result.strip()}
    except ConfigError as e:
        raise HTTPException(400, str(e))
    except AIServiceError as e:
        raise HTTPException(e.status_code, str(e))
