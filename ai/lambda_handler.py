import sentry_sdk
from mangum import Mangum

from app.logging import logger
from app.main import app

logger.debug("Initializing Mangum Lambda handler")
asgi_handler = Mangum(app, lifespan="off")
logger.success("Mangum Lambda handler initialized successfully")


def handler(event, context):
    # Lambda can freeze the container before buffered events are sent. Flushing every invocation would
    # block each response on a round trip to Sentry, so only errors are worth waiting for.
    try:
        response = asgi_handler(event, context)
    except Exception:
        sentry_sdk.flush(timeout=2)
        raise

    if response.get("statusCode", 0) >= 500:
        sentry_sdk.flush(timeout=2)
    return response
