from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    environment: str
    mongodb: str


class IngestRequest(BaseModel):
    source_id: str = Field(..., description="Unique identifier of the user, post, or team document")
    source_type: str = Field(..., description="Document type: profile | post | team")
    text: str = Field(..., min_length=1, description="Raw text to chunk and embed")
    metadata: dict = Field(default_factory=dict)


class QueryRequest(BaseModel):
    query: str = Field(..., min_length=1, description="User question for the RAG pipeline")
    top_k: int = Field(default=5, ge=1, le=20)
    filters: dict = Field(default_factory=dict)

