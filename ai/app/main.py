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
        """Flush buffered Sentry data, but only when it actually matters.

        Sentry ships events from a background worker, and Lambda suspends the
        whole execution environment the moment a response is returned, so
        anything still buffered waits for the next invocation to thaw the
        container (or is lost if it is reaped while idle).

        Flushing blocks the response on a network round trip to Sentry, so doing
        it unconditionally taxes EVERY request. Traces and info logs can afford
        to wait for the next thaw; a failure cannot, because an alert that never
        arrives is worse than a slow response. So only failures flush.
        """
        try:
            response = await call_next(request)
        except Exception:
            # The FastAPI integration has already captured this; make sure it
            # leaves the container before the freeze, then let it propagate.
            sentry_sdk.flush(timeout=1)
            raise

        if response.status_code >= 500:
            sentry_sdk.flush(timeout=1)
        return response

logger.debug("Including AI router with prefix /api/v1")
app.include_router(ai.router, prefix="/api/v1")
logger.success("FastAPI application initialized successfully")


@app.get("/health")
async def health():
    logger.debug("Health check endpoint called")
    logger.success("Health check passed")
    return {"status": "ok"}
