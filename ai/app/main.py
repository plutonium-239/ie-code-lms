import sentry_sdk
from fastapi import FastAPI
from sentry_sdk.integrations.loguru import LoggingLevels, LoguruIntegration

from app.config import settings
from app.logging import logger
from app.routers import ai

sentry_sdk.init(
    dsn=settings.sentry_dsn,
    environment=settings.sentry_environment,
    traces_sample_rate=settings.sentry_traces_sample_rate,
    enable_logs=True,
    integrations=[LoguruIntegration(capture_sentry_logs=True, sentry_logs_level=LoggingLevels.WARNING, event_level=LoggingLevels.CRITICAL)],
)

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
