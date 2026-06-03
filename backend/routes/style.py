import os, json, re, statistics, uuid
from pathlib import Path
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
import jieba
from backend.database import get_db_connection
from backend.ai_client import get_ai_client, ConfigError, AIServiceError
from backend.ai_queue import get_ai_queue

router = APIRouter(prefix="/api/style", tags=["style"])

# Load stopwords
def load_stopwords():
    stopwords_path = Path(__file__).parent.parent.parent / "config" / "stopwords.txt"
    if stopwords_path.exists():
        with open(stopwords_path, "r", encoding="utf-8") as f:
            return set(line.strip() for line in f if line.strip())
    return set()

STOPWORDS = load_stopwords()

class TextRequest(BaseModel):
    text: str

def analyze_text(text: str) -> dict:
    # Clean text
    text = text.strip()
    text = text.replace('\r\n', '\n')  # Normalize Windows line endings
    if len(text) < 100:
        raise HTTPException(status_code=400, detail="Text too short — minimum 100 characters required")

    # Character counts
    chinese_chars = len(re.findall(r'[\u4e00-\u9fff]', text))
    english_words = len(re.findall(r'[a-zA-Z]+', text))
    total_chars = len(text)

    # Word frequency (Chinese)
    words = [w for w in jieba.cut(text) if w.strip() and len(w.strip()) > 1]
    word_count = {}
    for w in words:
        if w in STOPWORDS:
            continue
        word_count[w] = word_count.get(w, 0) + 1
    word_frequency = sorted(word_count.items(), key=lambda x: x[1], reverse=True)[:100]
    word_frequency = [{"word": w, "count": c} for w, c in word_frequency]

    # Sentence analysis
    sentences = re.split(r'[。！？!?\.\n]+', text)
    sentences = [s.strip() for s in sentences if s.strip()]
    sentence_lengths = [len(s) for s in sentences]

    avg_sentence_len = round(statistics.mean(sentence_lengths), 1) if sentence_lengths else 0
    median_sentence_len = round(statistics.median(sentence_lengths), 1) if sentence_lengths else 0

    # Paragraph analysis
    paragraphs = re.split(r'\n\n+', text)
    paragraphs = [p.strip() for p in paragraphs if p.strip()]
    paragraph_lengths = [len(p) for p in paragraphs]

    avg_paragraph_len = round(statistics.mean(paragraph_lengths), 1) if paragraph_lengths else 0
    median_paragraph_len = round(statistics.median(paragraph_lengths), 1) if paragraph_lengths else 0

    return {
        "word_frequency": word_frequency,
        "total_words_analyzed": len(words),
        "avg_sentence_length": avg_sentence_len,
        "median_sentence_length": median_sentence_len,
        "sentence_count": len(sentences),
        "sentence_lengths": sentence_lengths,
        "avg_paragraph_length": avg_paragraph_len,
        "median_paragraph_length": median_paragraph_len,
        "paragraph_count": len(paragraphs),
        "total_chars": total_chars,
        "chinese_chars": chinese_chars,
        "english_chars": english_words
    }

@router.post("/analyze")
async def analyze(req: Request):
    content_type = req.headers.get("content-type", "")
    text = None

    if "application/json" in content_type:
        body = await req.json()
        body_text = body.get("text", "") if isinstance(body, dict) else ""
        if not body_text:
            raise HTTPException(status_code=400, detail="Missing 'text' field in JSON body")
        text = body_text
    elif "multipart/form-data" in content_type:
        form = await req.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "filename"):
            raise HTTPException(status_code=400, detail="No file provided in multipart upload — use field name 'file'")
        raw = await upload.read()
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            import chardet
            detected = chardet.detect(raw)
            encoding = detected.get("encoding", "utf-8")
            text = raw.decode(encoding)
    else:
        raise HTTPException(status_code=400, detail="Provide either JSON body with 'text' field or upload a file as multipart/form-data")

    return analyze_text(text)

@router.post("/learn")
async def learn_style(req: TextRequest):
    if not req.text or len(req.text.strip()) < 100:
        raise HTTPException(400, "Text too short — minimum 100 characters")
    
    # First do statistical analysis
    stats = analyze_text(req.text)
    
    # Then LLM analysis
    prompt_path = Path(__file__).parent.parent.parent / "config" / "prompts" / "style_analysis.txt"
    system_prompt = prompt_path.read_text(encoding="utf-8") if prompt_path.exists() else "Analyze the writing style."
    
    try:
        client = get_ai_client()
        queue = get_ai_queue()
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": f"Analyze the writing style of this text:\n\n{req.text[:3000]}"}
        ]
        raw = await queue.enqueue(client.chat_completion, messages, temperature=0.5, max_tokens=2048)
        
        # Parse JSON from response
        clean = raw.strip()
        if clean.startswith("```"):
            lines = clean.split("\n")
            clean = "\n".join(lines[1:])
            if clean.endswith("```"):
                clean = clean[:-3]
        
        try:
            llm_data = json.loads(clean.strip())
        except json.JSONDecodeError:
            llm_data = {"raw_analysis": raw, "parse_error": True}
    except ConfigError as e:
        raise HTTPException(400, str(e))
    except AIServiceError as e:
        raise HTTPException(e.status_code, str(e))
    
    # Save to DB
    conn = get_db_connection()
    try:
        profile_id = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO style_profiles (id, name, source_text, stats_json, llm_analysis_json) VALUES (?, ?, ?, ?, ?)",
            (profile_id, f"Style Analysis {profile_id[:8]}", req.text[:500], json.dumps(stats, ensure_ascii=False), json.dumps(llm_data, ensure_ascii=False))
        )
        conn.commit()
        return {"id": profile_id, "stats": stats, "llm_analysis": llm_data}
    finally:
        conn.close()

@router.get("/profile")
def get_profiles():
    conn = get_db_connection()
    try:
        rows = conn.execute("SELECT id, name, stats_json, llm_analysis_json, created_at FROM style_profiles ORDER BY created_at DESC").fetchall()
        results = []
        for row in rows:
            r = dict(row)
            r["stats"] = json.loads(r.pop("stats_json"))
            r["llm_analysis"] = json.loads(r.pop("llm_analysis_json"))
            results.append(r)
        return results
    finally:
        conn.close()

