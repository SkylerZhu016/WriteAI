import json, os, shutil, uuid
from datetime import datetime
from pathlib import Path
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from backend.database import get_db_connection
from backend.ai_client import get_ai_client, ConfigError, AIServiceError
from backend.ai_queue import get_ai_queue
from backend.routes.writing import load_all_settings, load_reference_texts

router = APIRouter(prefix="/api/outline", tags=["outline"])


class GenerateRequest(BaseModel):
    idea: str
    style_profile_id: str = None


class UpdateRequest(BaseModel):
    title: str = None
    idea: str = None


# ── helpers ──────────────────────────────────────────────────────────────────

def get_outline_prompt():
    prompt_path = Path(__file__).parent.parent.parent / "config" / "prompts" / "outline_system.txt"
    if prompt_path.exists():
        with open(prompt_path, "r", encoding="utf-8") as f:
            return f.read()
    return "你是中文小说大纲规划助手。只输出中文 JSON。"


def get_chapters_root():
    from dotenv import load_dotenv
    load_dotenv()
    root = os.getenv("PROJECT_ROOT", "./data")
    return Path(root) / "chapters"


async def generate_outline_impl(idea: str, style_profile_id: str = None) -> dict:
    """Core outline generation — shared by /generate and /regenerate.
    Returns the parsed JSON dict from the LLM with 'title' and 'nodes' keys.
    """
    system_prompt = get_outline_prompt()
    context_parts = []
    settings_text = load_all_settings()
    if settings_text:
        context_parts.append(f"项目设定资料（必须优先遵循）：\n{settings_text[:5000]}")
    reference_text = load_reference_texts(max_chars=5000)
    if reference_text:
        context_parts.append(f"已导入正文参考（用于保持语气、事实和连续性；不要照抄）：\n{reference_text}")
    context_parts.append(f"用户这次想生成的一章：\n{idea}")
    user_content = "\n\n".join(context_parts) + "\n\n请只生成一个章节节点的大纲。必须中文输出，nodes 数组长度必须为 1。"
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_content}
    ]

    client = get_ai_client()
    queue = get_ai_queue()
    raw = await queue.enqueue(client.chat_completion, messages, temperature=0.55, max_tokens=1536)

    # Strip markdown code fences if present
    clean = raw.strip()
    if clean.startswith("```"):
        lines = clean.split("\n")
        clean = "\n".join(lines[1:]) if len(lines) > 1 else clean
        if clean.endswith("```"):
            clean = clean[:-3]

    try:
        data = json.loads(clean.strip())
    except json.JSONDecodeError:
        raise HTTPException(502, "AI returned invalid outline format")

    if "nodes" not in data or not isinstance(data["nodes"], list):
        raise HTTPException(502, "AI outline missing 'nodes' array")
    if len(data["nodes"]) != 1:
        raise HTTPException(502, f"Outline has {len(data['nodes'])} nodes — expected exactly 1")

    return data


# ── endpoints ────────────────────────────────────────────────────────────────

@router.post("/generate")
async def generate_outline(req: GenerateRequest):
    if not req.idea or not req.idea.strip():
        raise HTTPException(400, "Story idea cannot be empty")

    try:
        data = await generate_outline_impl(req.idea, req.style_profile_id)
    except ConfigError as e:
        raise HTTPException(400, str(e))
    except AIServiceError as e:
        raise HTTPException(e.status_code, str(e))

    # Save to DB
    conn = get_db_connection()
    try:
        outline_id = str(uuid.uuid4())
        title = data.get("title", "Untitled Outline")

        conn.execute(
            "INSERT INTO outlines (id, title, idea) VALUES (?, ?, ?)",
            (outline_id, title, req.idea)
        )

        for i, node in enumerate(data["nodes"]):
            node_id = str(uuid.uuid4())
            conn.execute(
                "INSERT INTO outline_nodes (id, outline_id, order_index, title, summary) "
                "VALUES (?, ?, ?, ?, ?)",
                (node_id, outline_id, i, node["title"], node.get("summary", ""))
            )

        conn.commit()
        return {"id": outline_id, "title": title, "nodes": data["nodes"]}
    finally:
        conn.close()


@router.get("/outlines")
def list_outlines():
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT id, title, idea, created_at, updated_at FROM outlines ORDER BY updated_at DESC"
        ).fetchall()
        return [dict(row) for row in rows]
    finally:
        conn.close()


@router.get("/outlines/{id}")
def get_outline(id: str):
    conn = get_db_connection()
    try:
        outline = conn.execute("SELECT * FROM outlines WHERE id=?", (id,)).fetchone()
        if not outline:
            raise HTTPException(404, "Outline not found")
        nodes = conn.execute(
            "SELECT * FROM outline_nodes WHERE outline_id=? ORDER BY order_index", (id,)
        ).fetchall()
        result = dict(outline)
        result["nodes"] = [dict(n) for n in nodes]
        return result
    finally:
        conn.close()


@router.put("/outlines/{id}")
def update_outline(id: str, req: UpdateRequest):
    conn = get_db_connection()
    try:
        exists = conn.execute("SELECT id FROM outlines WHERE id=?", (id,)).fetchone()
        if not exists:
            raise HTTPException(404, "Outline not found")
        updates = {}
        if req.title:
            updates["title"] = req.title
        if req.idea:
            updates["idea"] = req.idea
        if updates:
            set_clause = ", ".join(f"{k}=?" for k in updates)
            values = list(updates.values()) + [id]
            conn.execute(
                f"UPDATE outlines SET {set_clause}, updated_at=datetime('now') WHERE id=?", values
            )
            conn.commit()
        return {"status": "updated"}
    finally:
        conn.close()


@router.delete("/outlines/{id}")
def delete_outline(id: str):
    conn = get_db_connection()
    try:
        exists = conn.execute("SELECT id FROM outlines WHERE id=?", (id,)).fetchone()
        if not exists:
            raise HTTPException(404, "Outline not found")
        # CASCADE will delete associated nodes; chapters remain untouched
        conn.execute("DELETE FROM outlines WHERE id=?", (id,))
        conn.commit()
        return {"status": "deleted"}
    finally:
        conn.close()


@router.post("/outlines/{id}/regenerate")
async def regenerate_outline(id: str):
    conn = get_db_connection()
    try:
        outline = conn.execute("SELECT * FROM outlines WHERE id=?", (id,)).fetchone()
        if not outline:
            raise HTTPException(404, "Outline not found")

        # Archive existing chapter files on disk
        chapters_root = get_chapters_root()
        archive_dir = chapters_root / "_archived"
        os.makedirs(archive_dir, exist_ok=True)

        outline_dir = chapters_root / id
        if outline_dir.exists():
            archive_subdir = archive_dir / f"{id}_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
            shutil.move(str(outline_dir), str(archive_subdir))

        # Regenerate — creates a brand-new outline (the old one is preserved)
        data = await generate_outline_impl(outline["idea"])

        new_id = str(uuid.uuid4())
        new_title = data.get("title", "Untitled Outline")

        conn.execute(
            "INSERT INTO outlines (id, title, idea) VALUES (?, ?, ?)",
            (new_id, new_title, outline["idea"])
        )

        for i, node in enumerate(data["nodes"]):
            node_id = str(uuid.uuid4())
            conn.execute(
                "INSERT INTO outline_nodes (id, outline_id, order_index, title, summary) "
                "VALUES (?, ?, ?, ?, ?)",
                (node_id, new_id, i, node["title"], node.get("summary", ""))
            )

        conn.commit()
        return {"status": "regenerated", "new_outline": {"id": new_id, "title": new_title, "nodes": data["nodes"]}}
    finally:
        conn.close()
