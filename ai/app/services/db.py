import asyncpg

from app.config import settings
from app.logging import logger

_pool: asyncpg.Pool | None = None


async def get_pool() -> asyncpg.Pool:
    """Lazy singleton asyncpg connection pool."""
    global _pool
    if _pool is None:
        logger.debug("Creating asyncpg connection pool")
        _pool = await asyncpg.create_pool(
            settings.database_url,
            min_size=1,
            max_size=10,
        )
        logger.success("asyncpg connection pool created")
    return _pool
