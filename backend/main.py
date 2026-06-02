from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager

from backend.database import init_db
from backend.router import router as main_router
from backend.health import router as health_router
from backend.error_handler import register_error_handlers

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: Initialize the database setup (creates folder/verifies connection)
    init_db()
    yield
    # Shutdown: Add any cleanup tasks here if needed

app = FastAPI(
    title="WriteAI",
    lifespan=lifespan
)

# Enable CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register error handlers
register_error_handlers(app)

# Include routers
app.include_router(health_router)
app.include_router(main_router)

# Serve frontend static files
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pathlib import Path

frontend_dist = Path(__file__).parent.parent / "frontend" / "dist"

@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    favicon_path = frontend_dist / "favicon.svg"
    if favicon_path.exists():
        return FileResponse(favicon_path, media_type="image/svg+xml")
    return FileResponse(Path(__file__).parent.parent / "frontend" / "public" / "favicon.svg", media_type="image/svg+xml")

if frontend_dist.exists():
    def serve_spa_index():
        return FileResponse(frontend_dist / "index.html")

    for route_path in ("settings", "style", "outline", "writing", "review"):
        app.add_api_route(f"/{route_path}", serve_spa_index, methods=["GET"], include_in_schema=False)
        app.add_api_route(f"/{route_path}/{{rest:path}}", serve_spa_index, methods=["GET"], include_in_schema=False)

    app.mount("/", StaticFiles(directory=str(frontend_dist), html=True), name="static")
