import json, os, uuid, re
from pathlib import Path
from datetime import datetime
from fastapi import APIRouter, HTTPException, UploadFile, File
from pydantic import BaseModel
from backend.database import get_db_connection
from backend.ai_client import get_ai_client, ConfigError, AIServiceError
from backend.ai_queue import get_ai_queue
import jieba

router = APIRouter(prefix="/api/writing", tags=["writing"])

class GenerateRequest(BaseModel):
    outline_node_id: str

class UpdateRequest(BaseModel):
    content: str


def _safe_filename(name: str) -> str:
    stem = Path(name).stem or "reference"
    suffix = Path(name).suffix.lower()
    if suffix not in (".txt", ".md"):
        suffix = ".txt"
    safe_stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', stem).strip().strip('.')[:80]
    return f"{safe_stem or 'reference'}{suffix}"


def get_references_root() -> Path:
    root = get_project_root() / "references" / "body"
    os.makedirs(root, exist_ok=True)
    return root


def _decode_uploaded_text(raw: bytes) -> str:
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        import chardet
        detected = chardet.detect(raw)
        encoding = detected.get("encoding") or "utf-8"
        return raw.decode(encoding, errors="replace")


def _reference_file_info(path: Path) -> dict:
    text = path.read_text(encoding="utf-8", errors="replace")
    return {
        "filename": path.name,
        "size": path.stat().st_size,
        "modified": path.stat().st_mtime,
        "word_count": count_words(text),
        "preview": text[:240],
    }

def get_project_root():
    from dotenv import load_dotenv
    load_dotenv()
    return Path(os.getenv("PROJECT_ROOT", "./data"))

def count_words(text: str) -> int:
    chinese_chars = len(re.findall(r'[\u4e00-\u9fff]', text))
    english_words = len(re.findall(r'[a-zA-Z]+', text))
    return chinese_chars + english_words

def load_writing_prompt():
    path = Path(__file__).parent.parent.parent / "config" / "prompts" / "writing_system.txt"
    if path.exists():
        return path.read_text(encoding="utf-8")
    return "你是中文小说正文写作助手。必须根据项目设定写中文正文。"

def load_all_settings():
    """Load all settings files content for context."""
    settings_root = get_project_root() / "settings"
    if not settings_root.exists():
        return ""
    contents = []
    for cat_dir in sorted(settings_root.iterdir()):
        if cat_dir.is_dir():
            for f in sorted(cat_dir.iterdir()):
                if f.is_file() and f.suffix == ".md":
                    contents.append(f"[{cat_dir.name}/{f.name}]\n{f.read_text(encoding='utf-8')}")
    return "\n\n".join(contents)


def load_reference_texts(max_chars: int = 6000) -> str:
    """Load imported reference prose copied into the current project."""
    ref_root = get_references_root()
    if not ref_root.exists():
        return ""
    parts = []
    used = 0
    for f in sorted(ref_root.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if not f.is_file() or f.suffix.lower() not in (".txt", ".md"):
            continue
        text = f.read_text(encoding="utf-8", errors="replace").strip()
        if not text:
            continue
        remaining = max_chars - used
        if remaining <= 0:
            break
        excerpt = text[: min(remaining, 1800)]
        used += len(excerpt)
        parts.append(f"[导入参考正文/{f.name}]\n{excerpt}")
    return "\n\n".join(parts)

def get_style_profile():
    """Get latest style profile if exists."""
    conn = get_db_connection()
    try:
        row = conn.execute("SELECT llm_analysis_json FROM style_profiles ORDER BY created_at DESC LIMIT 1").fetchone()
        if row:
            return row[0]
        return ""
    finally:
        conn.close()

def save_chapter_file(outline_id, node_order, node_title, content):
    """Sync-write chapter to filesystem."""
    chapters_root = get_project_root() / "chapters" / outline_id
    os.makedirs(chapters_root, exist_ok=True)
    safe_title = re.sub(r'[<>:"/\\|?*]', '_', node_title)[:50]
    filename = f"{node_order}_{safe_title}.md"
    filepath = chapters_root / filename
    filepath.write_text(content, encoding="utf-8")

@router.post("/references", status_code=201)
async def import_reference(file: UploadFile = File(...)):
    filename = _safe_filename(file.filename or "reference.txt")
    if Path(filename).suffix.lower() not in (".txt", ".md"):
        raise HTTPException(400, "Only .txt and .md reference files are supported")
    raw = await file.read()
    if not raw:
        raise HTTPException(400, "Reference file is empty")
    if len(raw) > 5 * 1024 * 1024:
        raise HTTPException(400, "Reference file is too large; maximum size is 5MB")
    content = _decode_uploaded_text(raw).replace("\r\n", "\n")
    root = get_references_root()
    target = root / filename
    if target.exists():
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        target = root / f"{target.stem}_{stamp}{target.suffix}"
    target.write_text(content, encoding="utf-8")
    return _reference_file_info(target)


@router.get("/references")
def list_references():
    root = get_references_root()
    files = []
    for path in sorted(root.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if path.is_file() and path.suffix.lower() in (".txt", ".md"):
            files.append(_reference_file_info(path))
    return {"references": files}


@router.delete("/references/{filename}")
def delete_reference(filename: str):
    if not filename or ".." in filename or "/" in filename or "\\" in filename:
        raise HTTPException(400, "Invalid reference filename")
    root = get_references_root().resolve()
    path = (root / filename).resolve()
    try:
        common = os.path.commonpath([str(root), str(path)])
    except ValueError:
        raise HTTPException(400, "Invalid reference filename")
    if common != str(root) or not path.exists() or not path.is_file():
        raise HTTPException(404, "Reference file not found")
    path.unlink()
    return {"status": "deleted", "filename": filename}


@router.post("/generate")
async def generate_chapter(req: GenerateRequest):
    conn = get_db_connection()
    try:
        # Get the outline node
        node = conn.execute("SELECT * FROM outline_nodes WHERE id=?", (req.outline_node_id,)).fetchone()
        if not node:
            raise HTTPException(404, "Outline node not found")
        
        outline = conn.execute("SELECT * FROM outlines WHERE id=?", (node["outline_id"],)).fetchone()
        if not outline:
            raise HTTPException(404, "Outline not found")
        
        # Get all nodes for this outline (ordered)
        all_nodes = conn.execute(
            "SELECT * FROM outline_nodes WHERE outline_id=? ORDER BY order_index",
            (node["outline_id"],)
        ).fetchall()
        
        # Set status to writing
        conn.execute("UPDATE outline_nodes SET status='writing' WHERE id=?", (req.outline_node_id,))
        conn.commit()
        
        # Get existing chapters for context
        chapters = []
        for n in all_nodes:
            if n["order_index"] < node["order_index"]:
                ch = conn.execute("SELECT * FROM chapters WHERE node_id=?", (n["id"],)).fetchone()
                if ch:
                    chapters.append({"node": dict(n), "chapter": dict(ch)})
        
        # Build context
        # Last 5 chapters: full text
        recent_chapters = chapters[-5:] if len(chapters) > 5 else chapters
        # Earlier chapters: summary (first 200 chars)
        earlier_chapters = chapters[:-5] if len(chapters) > 5 else []
        
        context_parts = []
        
        # Earlier summaries
        if earlier_chapters:
            summaries = []
            for c in earlier_chapters:
                summary = c["chapter"]["content"][:200] + "..." if len(c["chapter"]["content"]) > 200 else c["chapter"]["content"]
                summaries.append(f"第{c['node']['order_index']+1}章 {c['node']['title']}: {summary}")
            context_parts.append("前文摘要：\n" + "\n".join(summaries))
        
        # Recent full chapters
        if recent_chapters:
            recent_texts = []
            for c in recent_chapters:
                recent_texts.append(f"--- 第{c['node']['order_index']+1}章 {c['node']['title']} ---\n{c['chapter']['content']}")
            context_parts.append("最近章节：\n" + "\n\n".join(recent_texts))
        
        # Current chapter outline
        context_parts.append(f"当前章节大纲：\n标题：{node['title']}\n摘要：{node['summary']}")
        
        # Settings
        settings_text = load_all_settings()
        if settings_text:
            context_parts.append(f"设定资料：\n{settings_text[:2000]}")

        # Imported reference prose
        reference_text = load_reference_texts()
        if reference_text:
            context_parts.append(
                "导入参考正文（用于理解既有正文的语气、连续性、人物关系和事实；不要照抄原文）：\n"
                + reference_text
            )
        
        # Style profile
        style = get_style_profile()
        
        # Build messages
        system_prompt = load_writing_prompt()
        if style:
            system_prompt += f"\n\n参考文风：{style[:500]}"
        
        user_message = "\n\n".join(context_parts) + "\n\n请根据以上项目设定、导入参考正文、前文和当前章节大纲撰写本章正文。必须使用中文；必须贴合已有设定和人物关系；不要输出英文、标题、编号、提纲或解释；不要照抄导入正文。"
        
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message}
        ]
    finally:
        conn.close()
    
    # Call AI
    try:
        client = get_ai_client()
        queue = get_ai_queue()
        content = await queue.enqueue(client.chat_completion, messages, temperature=0.8, max_tokens=4096)
    except ConfigError as e:
        raise HTTPException(400, str(e))
    except AIServiceError as e:
        raise HTTPException(e.status_code, str(e))
    
    # Save chapter
    word_count = count_words(content)
    conn = get_db_connection()
    try:
        # Check if chapter already exists for this node
        existing = conn.execute("SELECT id FROM chapters WHERE node_id=?", (req.outline_node_id,)).fetchone()
        if existing:
            conn.execute(
                "UPDATE chapters SET content=?, word_count=?, version=version+1, updated_at=datetime('now') WHERE node_id=?",
                (content, word_count, req.outline_node_id)
            )
            chapter_id = existing["id"]
        else:
            chapter_id = str(uuid.uuid4())
            conn.execute(
                "INSERT INTO chapters (id, node_id, content, word_count) VALUES (?, ?, ?, ?)",
                (chapter_id, req.outline_node_id, content, word_count)
            )
        
        # Update node status to done
        conn.execute("UPDATE outline_nodes SET status='done', chapter_id=? WHERE id=?", (chapter_id, req.outline_node_id))
        conn.commit()
        
        # Sync-write to file
        save_chapter_file(node["outline_id"], node["order_index"], node["title"], content)
        
        return {"chapter_id": chapter_id, "content": content, "word_count": word_count}
    finally:
        conn.close()

@router.get("/chapters/{node_id}")
def get_chapter(node_id: str):
    conn = get_db_connection()
    try:
        chapter = conn.execute("SELECT * FROM chapters WHERE node_id=?", (node_id,)).fetchone()
        if not chapter:
            raise HTTPException(404, "Chapter not found")
        return dict(chapter)
    finally:
        conn.close()

@router.put("/chapters/{node_id}")
def update_chapter(node_id: str, req: UpdateRequest):
    conn = get_db_connection()
    try:
        existing = conn.execute("SELECT * FROM chapters WHERE node_id=?", (node_id,)).fetchone()
        word_count = count_words(req.content)
        node = conn.execute("SELECT * FROM outline_nodes WHERE id=?", (node_id,)).fetchone()
        if not node:
            raise HTTPException(404, "Outline node not found")
        if not existing:
            chapter_id = str(uuid.uuid4())
            conn.execute(
                "INSERT INTO chapters (id, node_id, content, word_count) VALUES (?, ?, ?, ?)",
                (chapter_id, node_id, req.content, word_count)
            )
            conn.execute(
                "UPDATE outline_nodes SET status='done', chapter_id=? WHERE id=?",
                (chapter_id, node_id)
            )
        else:
            conn.execute(
                "UPDATE chapters SET content=?, word_count=?, version=version+1, updated_at=datetime('now') WHERE node_id=?",
                (req.content, word_count, node_id)
            )
            chapter_id = existing["id"]
        conn.commit()
        
        # Sync-write to file
        save_chapter_file(node["outline_id"], node["order_index"], node["title"], req.content)
        
        return {"status": "updated", "chapter_id": chapter_id, "word_count": word_count}
    finally:
        conn.close()

@router.get("/chapters")
def list_chapters():
    conn = get_db_connection()
    try:
        rows = conn.execute("""
            SELECT c.*, n.title as node_title, n.order_index, n.outline_id
            FROM chapters c
            JOIN outline_nodes n ON c.node_id = n.id
            ORDER BY n.outline_id, n.order_index
        """).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()
