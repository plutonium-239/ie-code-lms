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
        """Push buffered Sentry data out before Lambda freezes the container.

        Sentry ships events — TRANSACTIONS INCLUDED — from a background worker,
        and Lambda suspends the whole execution environment the moment a response
        is returned. Buffered data does not dependably resume on the next thaw:
        the connection is normally dead by then, and a container reaped while
        idle takes the buffer with it. On a low-traffic function that loses
        essentially every trace, so the flush cannot be conditional — flushing
        only failures is what produces "errors arrive but traces never do".

        It costs a round trip to Sentry per request. Where that matters, turn
        SENTRY_TRACES_SAMPLE_RATE down: an unsampled request has nothing
        buffered and returns from flush immediately. Failures get the longer
        budget, because an alert that never arrives is worse than a slow
        response.
        """
        try:
            response = await call_next(request)
        except Exception:
            # The FastAPI integration has already captured this; make sure it
            # leaves the container before the freeze, then let it propagate.
            sentry_sdk.flush(timeout=2)
            raise

        sentry_sdk.flush(timeout=2 if response.status_code >= 500 else 1)
        return response

logger.debug("Including AI router with prefix /api/v1")
app.include_router(ai.router, prefix="/api/v1")
logger.success("FastAPI application initialized successfully")


@app.get("/health")
async def health():
    logger.debug("Health check endpoint called")
    logger.success("Health check passed")
    return {"status": "ok"}
