from fastapi import APIRouter
from app.core.config import get_settings
from app.db.mongodb import ping_mongo
from app.schemas.rag import HealthResponse

router = APIRouter(tags=["Health"])


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Reports FastAPI service and MongoDB connectivity status."""
    settings = get_settings()
    mongo_ok = await ping_mongo()
    return HealthResponse(
        status="ok",
        service=settings.APP_NAME,
        version=settings.APP_VERSION,
        environment=settings.APP_ENV,
        mongodb="connected" if mongo_ok else "disconnected",
    )
