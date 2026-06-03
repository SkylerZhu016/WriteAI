from fastapi import APIRouter

router = APIRouter()

@router.get("/api/health")
def health_check():
    """Health check endpoint to verify that the backend is up and running."""
    return {"status": "ok", "name": "WriteAI", "version": "1.0.0"}
