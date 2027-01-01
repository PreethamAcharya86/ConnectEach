from fastapi import APIRouter, HTTPException, status
from app.schemas.rag import IngestRequest, QueryRequest

router = APIRouter(prefix="/rag", tags=["RAG"])


@router.post("/ingest", status_code=status.HTTP_501_NOT_IMPLEMENTED)
async def ingest_document(payload: IngestRequest) -> dict:
    """Placeholder endpoint for future document chunking & embedding ingestion."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="RAG ingestion pipeline is not implemented yet.",
    )


@router.post("/query", status_code=status.HTTP_501_NOT_IMPLEMENTED)
async def query_rag(payload: QueryRequest) -> dict:
    """Placeholder endpoint for future semantic retrieval & LLM response."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="RAG query pipeline is not implemented yet.",
    )
