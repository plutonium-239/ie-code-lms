import sys

from loguru import logger

logger.remove()

# Create a loguru logger config which outputs to stderr and does not save to a file
# Also show the file name and function name in the log output for better debugging

logger.add(
    sys.stderr,
    format="<level>{level: <8}</level> | "
    "<cyan>{name}</cyan>:<cyan>{function}</cyan>:<cyan>{line}</cyan> - "
    "<level>{message}</level>",
)
