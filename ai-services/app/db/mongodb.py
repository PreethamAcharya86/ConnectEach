import logging
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase
from app.core.config import get_settings

logger = logging.getLogger(__name__)

_mongo_client: AsyncMongoClient | None = None


async def connect_to_mongo() -> None:
    """Initializes PyMongo's native AsyncMongoClient using the configured Atlas URI."""
    global _mongo_client
    settings = get_settings()
    mongo_url = settings.resolved_mongo_url

    if not mongo_url:
        logger.warning("MONGODB_URL / ATLASDB_URL is not configured; MongoDB connection skipped.")
        return

    try:
        _mongo_client = AsyncMongoClient(
            mongo_url,
            serverSelectionTimeoutMS=5000,
        )
        await _mongo_client.admin.command("ping")
        db = get_database()
        logger.info("Connected to MongoDB database: %s", db.name if db is not None else "unknown")
    except Exception as exc:
        logger.error("Failed to connect to MongoDB: %s", exc)


async def close_mongo_connection() -> None:
    """Closes the AsyncMongoClient on shutdown."""
    global _mongo_client
    if _mongo_client is not None:
        await _mongo_client.close()
        _mongo_client = None
        logger.info("MongoDB connection closed")


def get_database() -> AsyncDatabase | None:
    """Returns the primary MongoDB database handle (matching Express/Mongoose), or None."""
    if _mongo_client is None:
        return None
    settings = get_settings()
    if settings.MONGODB_DB_NAME:
        return _mongo_client[settings.MONGODB_DB_NAME]
    return _mongo_client.get_default_database()


async def ping_mongo() -> bool:
    """Checks live MongoDB connectivity."""
    if _mongo_client is None:
        return False
    try:
        await _mongo_client.admin.command("ping")
        return True
    except Exception:
        return False
