from fastapi import APIRouter
from backend.routes.config import router as config_router
from backend.routes.settings import router as settings_router
from backend.routes.style import router as style_router
from backend.routes.outline import router as outline_router
from backend.routes.ai import router as ai_router
from backend.routes.writing import router as writing_router
from backend.routes.review import router as review_router

router = APIRouter()
router.include_router(config_router)
router.include_router(settings_router)
router.include_router(style_router)
router.include_router(outline_router)
router.include_router(ai_router)
router.include_router(writing_router)
router.include_router(review_router)
