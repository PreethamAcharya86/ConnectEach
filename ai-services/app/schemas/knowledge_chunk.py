from datetime import datetime, timezone
from enum import Enum
from typing import Annotated, Any
from bson import ObjectId
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _validate_object_id(value: Any) -> str:
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, str) and ObjectId.is_valid(value):
        return value
    raise ValueError("Invalid MongoDB ObjectId")


PyObjectId = Annotated[str, ...]


class SourceType(str, Enum):
    CHAT_MESSAGE = "chat_message"
    POST = "post"
    COMMENT = "comment"
    PROFILE = "profile"
    DOCUMENT = "document"


class AccessScope(str, Enum):
    TEAM = "team"
    PRIVATE = "private"
    PUBLIC = "public"


class ChunkStatus(str, Enum):
    PENDING = "pending"
    PROCESSING = "processing"
    READY = "ready"
    FAILED = "failed"


class KnowledgeChunkDocument(BaseModel):
    """Pydantic data contract for ConnectEach `knowledge_chunks` documents."""

    model_config = ConfigDict(
        populate_by_name=True,
        str_strip_whitespace=True,
        use_enum_values=True,
    )

    # A. Source reference
    sourceCollection: str = Field(..., min_length=1, max_length=120)
    sourceId: str = Field(..., description="ObjectId referencing the original MongoDB document")
    sourceType: SourceType
    sourceContentHash: str = Field(..., min_length=16, max_length=128)
    sourceUpdatedAt: datetime

    # B. Access-control metadata
    accessScope: AccessScope
    teamId: str | None = Field(default=None, description="Required when accessScope is 'team'")
    ownerUserId: str | None = Field(default=None, description="Required when accessScope is 'private'")
    authorUserId: str | None = Field(default=None, description="Optional creator/author attribution")

    # C. Chunk information
    text: str = Field(..., min_length=1)
    chunkIndex: int = Field(..., ge=0)
    chunkCount: int = Field(..., ge=1)
    tokenCount: int = Field(..., ge=0)

    # D. Embedding information (nullable until embedding job completes)
    embedding: list[float] | None = Field(default=None)
    embeddingModel: str = Field(default="none", min_length=1, max_length=160)
    embeddingDimensions: int | None = Field(default=None, ge=1)
    embeddedAt: datetime | None = Field(default=None)

    # E. Processing & lifecycle information
    chunkingVersion: str = Field(default="v1", min_length=1, max_length=32)
    status: ChunkStatus = Field(default=ChunkStatus.PENDING)
    errorMessage: str | None = Field(default=None, max_length=1000)
    isActive: bool = Field(default=True)
    createdAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updatedAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @field_validator("sourceId", "teamId", "ownerUserId", "authorUserId", mode="before")
    @classmethod
    def check_object_ids(cls, v: Any) -> str | None:
        if v is None:
            return None
        return _validate_object_id(v)

    @model_validator(mode="after")
    def validate_access_and_embedding_rules(self) -> "KnowledgeChunkDocument":
        if self.chunkIndex >= self.chunkCount:
            raise ValueError("chunkIndex must be strictly less than chunkCount")

        if self.accessScope == AccessScope.TEAM.value:
            if not self.teamId:
                raise ValueError("teamId is required when accessScope is 'team'")
        elif self.accessScope == AccessScope.PRIVATE.value:
            if not self.ownerUserId:
                raise ValueError("ownerUserId is required when accessScope is 'private'")
            if self.teamId is not None:
                raise ValueError("teamId must be null when accessScope is 'private'")
        elif self.accessScope == AccessScope.PUBLIC.value:
            if self.teamId is not None:
                raise ValueError("teamId must be null when accessScope is 'public'")

        if self.embedding is not None:
            if len(self.embedding) == 0:
                raise ValueError("embedding must be null or a non-empty float list")
            if self.embeddingDimensions is not None and len(self.embedding) != self.embeddingDimensions:
                raise ValueError("embedding length must match embeddingDimensions")

        return self

    def to_mongo_doc(self) -> dict[str, Any]:
        """Serializes the model to a PyMongo-ready dict with BSON ObjectIds."""
        data = self.model_dump()
        for oid_field in ("sourceId", "teamId", "ownerUserId", "authorUserId"):
            if data.get(oid_field) is not None:
                data[oid_field] = ObjectId(data[oid_field])
        return data
