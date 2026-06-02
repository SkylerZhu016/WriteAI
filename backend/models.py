from pydantic import BaseModel
from typing import Optional

class Outline(BaseModel):
    id: Optional[str] = None
    project_id: str = "default"
    title: str
    idea: str
    created_at: Optional[str] = None
    updated_at: Optional[str] = None

class OutlineNode(BaseModel):
    id: Optional[str] = None
    outline_id: str
    project_id: str = "default"
    order_index: int
    title: str
    summary: str = ""
    status: str = "pending"  # pending, writing, done
    chapter_id: Optional[str] = None

class Chapter(BaseModel):
    id: Optional[str] = None
    node_id: str
    project_id: str = "default"
    content: str = ""
    word_count: int = 0
    version: int = 1
    created_at: Optional[str] = None
    updated_at: Optional[str] = None

class StyleProfile(BaseModel):
    id: Optional[str] = None
    project_id: str = "default"
    name: str
    source_text: str = ""
    stats_json: str = "{}"    # JSON string of statistical results
    llm_analysis_json: str = "{}"  # JSON string of LLM analysis
    created_at: Optional[str] = None

class ReviewSession(BaseModel):
    id: Optional[str] = None
    chapter_id: str
    project_id: str = "default"
    dimensions: str  # JSON array string
    status: str = "pending"
    created_at: Optional[str] = None

class ReviewSuggestion(BaseModel):
    id: Optional[str] = None
    session_id: str
    dimension: str
    original_span: str
    suggested_span: str
    reasoning: str = ""
    diff_spans: str = "[]"  # JSON array of diff spans
    status: str = "pending"  # pending, accepted, rejected
    created_at: Optional[str] = None

class AppConfig(BaseModel):
    key: str
    value: str
    updated_at: Optional[str] = None
