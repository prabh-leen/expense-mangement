from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy import text

from app.core.config import settings
from app.db import Base, SessionLocal, engine
from app.routers import accounts, auth, categories, dashboard, imports, splits, transactions
from app.services.demo import seed_demo

# Importing models registers all tables on Base.metadata.
from app import models  # noqa: F401


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    settings.uploads_path.mkdir(parents=True, exist_ok=True)
    if settings.seed_demo:
        with SessionLocal() as db:
            seed_demo(db)
    yield


app = FastAPI(
    title=settings.app_name,
    description="Expense management API: statement imports, categorisation, analytics and bill splitting.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(categories.router)
app.include_router(accounts.router)
app.include_router(transactions.router)
app.include_router(imports.router)
app.include_router(splits.router)
app.include_router(dashboard.router)


@app.get("/api/health", tags=["system"])
def health() -> dict:
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return {"status": "ok", "app": settings.app_name}


@app.get("/{full_path:path}", include_in_schema=False)
def serve_frontend(full_path: str):
    if full_path == "api" or full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not found")

    dist = settings.frontend_dist_path.resolve()
    index = dist / "index.html"
    if not index.is_file():
        raise HTTPException(
            status_code=503,
            detail="The frontend has not been built yet. Run `npm run build` in the frontend folder.",
        )

    candidate = (dist / full_path).resolve()
    if candidate != dist and dist in candidate.parents and candidate.is_file():
        return FileResponse(candidate)
    return FileResponse(index)
