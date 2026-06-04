import json, uuid, re, logging, os
from pathlib import Path
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from backend.database import get_db_connection
from backend.ai_client import get_ai_client, ConfigError, AIServiceError
from backend.ai_queue import get_ai_queue
from backend.diff_engine import compute_diff_spans, apply_suggestion
from backend.config import get_config, set_config

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/review", tags=["review"])

# ---------------------------------------------------------------------------
# In-memory lock dict: {chapter_id: bool}
# ---------------------------------------------------------------------------
_review_locks: dict[str, bool] = {}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _config_dir() -> Path:
    return Path(__file__).parent.parent.parent / "config"


def _load_dimensions_file() -> list[dict]:
    """Load all dimension definitions from the JSON config file."""
    path = _config_dir() / "review_dimensions.json"
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8"))


def _load_dimensions_with_enabled() -> list[dict]:
    """Load dimension definitions merged with saved enabled states from app_config."""
    dimensions = _load_dimensions_file()
    # Load saved toggle states
    saved_raw = get_config("review_dimensions_enabled")
    saved = {}
    if saved_raw:
        try:
            saved = json.loads(saved_raw)
        except Exception:
            saved = {}
    for d in dimensions:
        dim_id = d["id"]
        if dim_id in saved:
            d["enabled"] = bool(saved[dim_id])
    return dimensions


def _load_system_prompt() -> str:
    """Read the review system prompt from config/prompts/review_system.txt."""
    path = _config_dir() / "prompts" / "review_system.txt"
    if path.exists():
        return path.read_text(encoding="utf-8")
    return "You are a professional novel editor."


def _parse_ai_json(text: str) -> dict:
    """Robust JSON extraction from AI response (handles markdown code blocks)."""
    text = text.strip()
    # Try extracting from markdown code block
    m = re.search(r'```(?:json)?\s*([\s\S]*?)```', text)
    if m:
        text = m.group(1).strip()
    return json.loads(text)


def _get_chapter(chapter_id: str) -> dict:
    """Fetch a chapter by id. Raises HTTPException 404 if missing."""
    conn = get_db_connection()
    try:
        row = conn.execute("SELECT * FROM chapters WHERE id=?", (chapter_id,)).fetchone()
        if not row:
            raise HTTPException(404, f"Chapter {chapter_id} not found")
        return dict(row)
    finally:
        conn.close()


def _get_project_root() -> Path:
    from dotenv import load_dotenv
    load_dotenv()
    return Path(os.getenv("PROJECT_ROOT", "./data"))


def _sync_chapter_file(conn, chapter_id: str, content: str) -> None:
    row = conn.execute(
        """
        SELECT n.outline_id, n.order_index, n.title
        FROM chapters c
        JOIN outline_nodes n ON c.node_id = n.id
        WHERE c.id=?
        """,
        (chapter_id,),
    ).fetchone()
    if not row:
        return
    chapters_root = _get_project_root() / "chapters" / row["outline_id"]
    os.makedirs(chapters_root, exist_ok=True)
    safe_title = re.sub(r'[<>:"/\\|?*]', '_', row["title"])[:50]
    filepath = chapters_root / f"{row['order_index']}_{safe_title}.md"
    filepath.write_text(content, encoding="utf-8")


# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------

class AnalyzeRequest(BaseModel):
    chapter_id: str
    dimensions: list[str]


class DimensionToggleRequest(BaseModel):
    enabled: dict[str, bool]  # e.g. {"grammar": true, "pacing": false}


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.post("/analyze")
async def analyze(req: AnalyzeRequest):
    """Run AI-powered multi-dimension review on a chapter."""
    if not req.dimensions:
        raise HTTPException(400, "At least one dimension must be specified")

    # Load dimension definitions
    all_dimensions = _load_dimensions_file()
    dim_map = {d["id"]: d for d in all_dimensions}

    # Validate requested dimensions
    for dim_id in req.dimensions:
        if dim_id not in dim_map:
            raise HTTPException(400, f"Unknown dimension: {dim_id}")

    # Get chapter
    chapter = _get_chapter(req.chapter_id)
    chapter_content = chapter.get("content", "")
    if not chapter_content.strip():
        raise HTTPException(400, "Chapter has no content to review")

    # Build system prompt with dimension fragments
    system_prompt = _load_system_prompt()
    fragments = []
    for dim_id in req.dimensions:
        d = dim_map[dim_id]
        fragments.append(f"- {d['name']} ({dim_id}): {d['prompt_fragment']}")
    system_prompt += "\n\n本次需要重点审核的维度：\n" + "\n".join(fragments)
    system_prompt += "\n\n必须使用与原文相同的语言输出；如果原文是中文，所有 JSON 字段中的文本都必须是中文。"

    # Build messages
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": chapter_content},
    ]

    # Call AI
    try:
        client = get_ai_client()
        queue = get_ai_queue()
        ai_response = await queue.enqueue(client.chat_completion, messages, temperature=0.4, max_tokens=4096)
    except ConfigError as e:
        raise HTTPException(400, str(e))
    except AIServiceError as e:
        raise HTTPException(e.status_code, str(e))

    # Parse AI response
    try:
        parsed = _parse_ai_json(ai_response)
        raw_suggestions = parsed.get("suggestions", [])
    except (json.JSONDecodeError, KeyError) as e:
        raise HTTPException(502, f"Failed to parse AI review response: {e}")

    # Filter to requested dimensions only
    valid_dims = set(req.dimensions)
    raw_suggestions = [s for s in raw_suggestions if s.get("dimension", "") in valid_dims]

    if not raw_suggestions:
        raise HTTPException(502, "AI returned no valid suggestions")

    # Create session + suggestions in DB
    session_id = str(uuid.uuid4())
    conn = get_db_connection()
    try:
        conn.execute(
            "INSERT INTO review_sessions (id, chapter_id, dimensions, status) VALUES (?, ?, ?, 'completed')",
            (session_id, req.chapter_id, json.dumps(req.dimensions)),
        )

        suggestions_out = []
        for s in raw_suggestions:
            sug_id = str(uuid.uuid4())
            original = s.get("original_span", "")
            suggested = s.get("suggested_span", "")
            reasoning = s.get("reasoning", "")

            # Compute diff spans
            diff = compute_diff_spans(original, suggested)

            conn.execute(
                """INSERT INTO review_suggestions
                   (id, session_id, dimension, original_span, suggested_span, reasoning, diff_spans, status)
                   VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')""",
                (sug_id, session_id, s["dimension"], original, suggested, reasoning, json.dumps(diff)),
            )

            suggestions_out.append({
                "id": sug_id,
                "session_id": session_id,
                "dimension": s["dimension"],
                "original_span": original,
                "suggested_span": suggested,
                "reasoning": reasoning,
                "diff_spans": diff,
                "status": "pending",
            })

        conn.commit()
    finally:
        conn.close()

    return {
        "session_id": session_id,
        "chapter_id": req.chapter_id,
        "dimensions": req.dimensions,
        "suggestions_count": len(suggestions_out),
        "suggestions": suggestions_out,
    }


@router.get("/sessions/{chapter_id}")
def get_sessions(chapter_id: str):
    """Return all review sessions and their suggestions for a chapter."""
    conn = get_db_connection()
    try:
        sessions = conn.execute(
            "SELECT * FROM review_sessions WHERE chapter_id=? ORDER BY created_at DESC",
            (chapter_id,),
        ).fetchall()

        result = []
        for sess in sessions:
            sess_dict = dict(sess)
            suggestions = conn.execute(
                "SELECT * FROM review_suggestions WHERE session_id=? ORDER BY created_at",
                (sess["id"],),
            ).fetchall()
            sug_list = []
            for sug in suggestions:
                d = dict(sug)
                # Parse stored JSON
                try:
                    d["diff_spans"] = json.loads(d.get("diff_spans", "[]"))
                except Exception:
                    d["diff_spans"] = []
                sug_list.append(d)
            sess_dict["suggestions"] = sug_list
            result.append(sess_dict)

        return {"chapter_id": chapter_id, "sessions": result}
    finally:
        conn.close()


@router.post("/suggestions/{suggestion_id}/accept")
def accept_suggestion(suggestion_id: str):
    """Accept a suggestion — apply text change to the chapter content."""
    conn = get_db_connection()
    try:
        # Load suggestion
        sug_row = conn.execute(
            "SELECT * FROM review_suggestions WHERE id=?",
            (suggestion_id,),
        ).fetchone()
        if not sug_row:
            raise HTTPException(404, "Suggestion not found")

        sug = dict(sug_row)
        if sug["status"] not in ("pending", "outdated"):
            raise HTTPException(400, f"Suggestion already {sug['status']}")

        # Get the session to find chapter_id
        sess_row = conn.execute(
            "SELECT * FROM review_sessions WHERE id=?",
            (sug["session_id"],),
        ).fetchone()
        if not sess_row:
            raise HTTPException(404, "Review session not found")

        chapter_id = sess_row["chapter_id"]

        # Get chapter
        chapter_row = conn.execute(
            "SELECT * FROM chapters WHERE id=?",
            (chapter_id,),
        ).fetchone()
        if not chapter_row:
            raise HTTPException(404, "Chapter not found")

        chapter_content = chapter_row["content"]

        # Apply using text-based matching
        updated = apply_suggestion(
            chapter_content,
            sug["original_span"],
            sug["suggested_span"],
        )

        if updated is None:
            # Original span not found — mark as outdated
            conn.execute(
                "UPDATE review_suggestions SET status='outdated' WHERE id=?",
                (suggestion_id,),
            )
            conn.commit()
            return {"status": "outdated", "reason": "Original span no longer found in chapter content"}

        # Update chapter content
        conn.execute(
            "UPDATE chapters SET content=?, version=version+1, updated_at=datetime('now') WHERE id=?",
            (updated, chapter_id),
        )

        # Mark suggestion as accepted
        conn.execute(
            "UPDATE review_suggestions SET status='accepted' WHERE id=?",
            (suggestion_id,),
        )
        _sync_chapter_file(conn, chapter_id, updated)
        conn.commit()

        return {"status": "accepted", "chapter_id": chapter_id}
    finally:
        conn.close()


@router.post("/suggestions/{suggestion_id}/reject")
def reject_suggestion(suggestion_id: str):
    """Reject a suggestion — mark as rejected, no content change."""
    conn = get_db_connection()
    try:
        sug_row = conn.execute(
            "SELECT * FROM review_suggestions WHERE id=?",
            (suggestion_id,),
        ).fetchone()
        if not sug_row:
            raise HTTPException(404, "Suggestion not found")

        if sug_row["status"] not in ("pending", "outdated"):
            raise HTTPException(400, f"Suggestion already {sug_row['status']}")

        conn.execute(
            "UPDATE review_suggestions SET status='rejected' WHERE id=?",
            (suggestion_id,),
        )
        conn.commit()

        return {"status": "rejected"}
    finally:
        conn.close()


@router.post("/lock/{chapter_id}")
def lock_chapter(chapter_id: str):
    """Lock a chapter for review (prevents concurrent edits)."""
    _review_locks[chapter_id] = True
    return {"chapter_id": chapter_id, "locked": True}


@router.delete("/lock/{chapter_id}")
def unlock_chapter(chapter_id: str):
    """Release the review lock on a chapter."""
    _review_locks.pop(chapter_id, None)
    return {"chapter_id": chapter_id, "locked": False}


@router.get("/lock/{chapter_id}")
def get_lock_status(chapter_id: str):
    """Check whether a chapter is currently locked for review."""
    return {"chapter_id": chapter_id, "locked": _review_locks.get(chapter_id, False)}


@router.get("/dimensions")
def get_dimensions():
    """Return all dimension definitions with their current enabled status."""
    return {"dimensions": _load_dimensions_with_enabled()}


@router.post("/dimensions")
def save_dimensions(req: DimensionToggleRequest):
    """Save dimension enabled/disabled toggle states."""
    set_config("review_dimensions_enabled", json.dumps(req.enabled))
    return {"status": "ok"}
