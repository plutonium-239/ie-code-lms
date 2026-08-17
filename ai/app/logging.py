import sys

import sentry_sdk
from loguru import logger
from sentry_sdk.integrations.loguru import LoguruIntegration, LoggingLevels

from app.config import settings

logger.remove()

# Create a loguru logger config which outputs to stderr and does not save to a file
# Also show the file name and function name in the log output for better debugging

logger.add(
    sys.stderr,
    format="<level>{level: <8}</level> | "
    "<cyan>{name}</cyan>:<cyan>{function}</cyan>:<cyan>{line}</cyan> - "
    "<level>{message}</level>",
)

# Sentry is initialised HERE, in the logging module, because this is the first
# app module every entry point imports (lambda_handler.py and main.py both), so
# the SDK is live before any other code can fail. It also keeps the two halves
# of "where do logs go" in one file.
#
# No DSN = disabled entirely: local runs and any environment where the variable
# was never set. Every sentry_sdk call then becomes a no-op.
if settings.sentry_dsn:
    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.sentry_environment,
        traces_sample_rate=settings.sentry_traces_sample_rate,
        # Structured logs, searchable in Sentry and attached to the trace that
        # produced them.
        enable_logs=True,
        integrations=[
            # This wiring is what makes every existing loguru call reach Sentry
            # without editing a single one of them:
            #   INFO and above  -> a Sentry LOG (searchable, cheap)
            #   ERROR and above -> a Sentry ISSUE (grouped, alertable, emailed)
            # So logger.error(...) anywhere in the service raises an alert, and
            # logger.info(...) stays as context.
            LoguruIntegration(
                sentry_logs_level=LoggingLevels.INFO.value,
                event_level=LoggingLevels.ERROR.value,
            )
        ],
    )
    logger.debug("Sentry initialised for the AI service")
