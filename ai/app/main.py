import sentry_sdk
from fastapi import FastAPI, Request

from app.config import settings
from app.logging import logger
from app.routers import ai

app = FastAPI(
    title="LMS AI Service",
    description="AI microservice for content extraction, auto-tagging, and question generation",
    version="2.0.0",
)

if settings.sentry_dsn:

    @app.middleware("http")
    async def flush_sentry(request: Request, call_next):
        """Send buffered Sentry data before Lambda freezes the container.

        Sentry ships events from a background worker. Lambda suspends the whole
        execution environment the moment a response is returned, so anything
        still buffered is not delivered until the next invocation thaws it — or
        is lost outright when the container is reaped. Flushing here trades a
        little latency for reliable delivery; the timeout caps that trade so a
        slow Sentry cannot become a slow API.
        """
        response = await call_next(request)
        sentry_sdk.flush(timeout=2)
        return response

logger.debug("Including AI router with prefix /api/v1")
app.include_router(ai.router, prefix="/api/v1")
logger.success("FastAPI application initialized successfully")


@app.get("/health")
async def health():
    logger.debug("Health check endpoint called")
    logger.success("Health check passed")
    return {"status": "ok"}
