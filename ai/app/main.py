from fastapi import FastAPI

from app.logging import logger
from app.routers import ai

app = FastAPI(
    title="LMS AI Service",
    description="AI microservice for content extraction, auto-tagging, and question generation",
    version="2.0.0",
)

logger.debug("Including AI router with prefix /api/v1")
app.include_router(ai.router, prefix="/api/v1")
logger.success("FastAPI application initialized successfully")


@app.get("/health")
async def health():
    logger.debug("Health check endpoint called")
    logger.success("Health check passed")
    return {"status": "ok"}
