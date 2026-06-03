import os
import shutil
from pathlib import Path
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/api/settings", tags=["settings"])

# ---------------------------------------------------------------------------
# Settings root discovery + auto-create defaults
# ---------------------------------------------------------------------------

def _get_settings_root() -> Path:
    """Resolve the settings directory: PROJECT_ROOT/data/settings."""
    from dotenv import load_dotenv
    load_dotenv()
    root = os.getenv("PROJECT_ROOT", "./data")
    return Path(root).resolve() / "settings"


_settings_root: Path | None = None


def get_root() -> Path:
    """Return the resolved settings root, auto-creating default structure once."""
    global _settings_root
    if _settings_root is None:
        _settings_root = _get_settings_root()
        # Ensure default category folders exist
        os.makedirs(_settings_root / "Characters", exist_ok=True)
        os.makedirs(_settings_root / "Worldview", exist_ok=True)
        # Create the default file if missing
        default_file = _settings_root / "Characters" / "_人物关系.md"
        if not default_file.exists():
            default_file.write_text(
                "# 人物关系\n\n> 在此文件中记录小说人物之间的关系。\n",
                encoding="utf-8",
            )
    return _settings_root


# ---------------------------------------------------------------------------
# Security helpers
# ---------------------------------------------------------------------------

def _validate_component(name: str, label: str = "name") -> None:
    """Reject names that contain path traversal or directory separators."""
    if not name or not name.strip():
        raise HTTPException(400, f"Invalid {label}: must not be empty")
    if ".." in name or "/" in name or "\\" in name:
        raise HTTPException(400, f"Invalid {label}: path traversal not allowed")


def _safe_resolve(base: Path, *segments: str) -> Path:
    """Resolve *segments under base and enforce it stays inside base (CWE-22)."""
    resolved = (base.joinpath(*segments)).resolve()
    base_resolved = base.resolve()
    # Use os.path.commonpath for reliable prefix check across platforms
    try:
        common = os.path.commonpath([str(resolved), str(base_resolved)])
    except ValueError:
        raise HTTPException(400, "Invalid path")
    if common != str(base_resolved):
        raise HTTPException(400, "Invalid path: traversal detected")
    return resolved


# ---------------------------------------------------------------------------
# Pydantic schemas
# ---------------------------------------------------------------------------

class CategoryRequest(BaseModel):
    name: str


class FileCreateRequest(BaseModel):
    filename: str
    content: str = ""


class FileUpdateRequest(BaseModel):
    content: str


# ---------------------------------------------------------------------------
# Category endpoints
# ---------------------------------------------------------------------------

@router.post("/categories", status_code=201)
def create_category(req: CategoryRequest):
    root = get_root()
    _validate_component(req.name, "category name")
    cat_path = root / req.name
    if cat_path.exists():
        raise HTTPException(409, f"Category '{req.name}' already exists")
    os.makedirs(cat_path, exist_ok=True)
    return {"name": req.name, "status": "created"}


@router.get("/categories")
def list_categories():
    root = get_root()
    if not root.exists():
        return []
    categories = sorted(
        item.name for item in root.iterdir() if item.is_dir()
    )
    return categories


@router.delete("/categories/{name}")
def delete_category(name: str):
    root = get_root()
    cat_path = _safe_resolve(root, name)
    if not cat_path.exists() or not cat_path.is_dir():
        raise HTTPException(404, f"Category '{name}' not found")
    shutil.rmtree(cat_path)
    return {"name": name, "status": "deleted"}


# ---------------------------------------------------------------------------
# File endpoints (within a category)
# ---------------------------------------------------------------------------

@router.get("/categories/{name}/files")
def list_files(name: str):
    root = get_root()
    cat_path = _safe_resolve(root, name)
    if not cat_path.exists() or not cat_path.is_dir():
        raise HTTPException(404, f"Category '{name}' not found")
    files = []
    for item in sorted(cat_path.iterdir()):
        if item.is_file() and item.suffix == ".md":
            files.append({
                "filename": item.name,
                "size": item.stat().st_size,
                "modified": item.stat().st_mtime,
            })
    return files


@router.post("/categories/{name}/files", status_code=201)
def create_file(name: str, req: FileCreateRequest):
    root = get_root()
    cat_path = _safe_resolve(root, name)
    if not cat_path.exists():
        raise HTTPException(404, f"Category '{name}' not found")
    _validate_component(req.filename, "filename")
    if not req.filename.endswith(".md"):
        raise HTTPException(400, "Filename must end with .md")
    file_path = _safe_resolve(cat_path, req.filename)
    if file_path.exists():
        raise HTTPException(409, f"File '{req.filename}' already exists")
    file_path.write_text(req.content, encoding="utf-8")
    return {"filename": req.filename, "status": "created", "modified": file_path.stat().st_mtime}


@router.get("/categories/{name}/files/{filename}")
def read_file(name: str, filename: str):
    root = get_root()
    cat_path = _safe_resolve(root, name)
    file_path = _safe_resolve(cat_path, filename)
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(404, f"File '{filename}' not found")
    content = file_path.read_text(encoding="utf-8")
    return {"filename": filename, "content": content, "modified": file_path.stat().st_mtime}


@router.put("/categories/{name}/files/{filename}")
def update_file(name: str, filename: str, req: FileUpdateRequest):
    root = get_root()
    cat_path = _safe_resolve(root, name)
    file_path = _safe_resolve(cat_path, filename)
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(404, f"File '{filename}' not found")
    file_path.write_text(req.content, encoding="utf-8")
    return {"filename": filename, "status": "updated", "modified": file_path.stat().st_mtime}


@router.delete("/categories/{name}/files/{filename}")
def delete_file(name: str, filename: str):
    root = get_root()
    cat_path = _safe_resolve(root, name)
    file_path = _safe_resolve(cat_path, filename)
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(404, f"File '{filename}' not found")
    os.remove(file_path)
    return {"filename": filename, "status": "deleted"}
