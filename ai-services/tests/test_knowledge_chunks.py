from datetime import datetime, timezone
import pytest
from bson import ObjectId
from pydantic import ValidationError
from app.schemas.knowledge_chunk import KnowledgeChunkDocument


def test_valid_team_shared_chunk():
    team_id = str(ObjectId())
    source_id = str(ObjectId())
    author_id = str(ObjectId())

    chunk = KnowledgeChunkDocument(
        sourceCollection="teams",
        sourceId=source_id,
        sourceType="chat_message",
        sourceContentHash="a" * 64,
        sourceUpdatedAt=datetime.now(timezone.utc),
        accessScope="team",
        teamId=team_id,
        ownerUserId=None,
        authorUserId=author_id,
        text="Let's finalize the FastAPI RAG pipeline architecture today.",
        chunkIndex=0,
        chunkCount=1,
        tokenCount=10,
    )

    mongo_doc = chunk.to_mongo_doc()
    assert isinstance(mongo_doc["teamId"], ObjectId)
    assert mongo_doc["ownerUserId"] is None
    assert mongo_doc["accessScope"] == "team"
    assert mongo_doc["status"] == "pending"


def test_valid_private_user_chunk():
    owner_id = str(ObjectId())
    source_id = str(ObjectId())

    chunk = KnowledgeChunkDocument(
        sourceCollection="documents",
        sourceId=source_id,
        sourceType="document",
        sourceContentHash="b" * 64,
        sourceUpdatedAt=datetime.now(timezone.utc),
        accessScope="private",
        teamId=None,
        ownerUserId=owner_id,
        authorUserId=owner_id,
        text="Personal project roadmap and interview prep notes.",
        chunkIndex=0,
        chunkCount=2,
        tokenCount=8,
    )

    mongo_doc = chunk.to_mongo_doc()
    assert isinstance(mongo_doc["ownerUserId"], ObjectId)
    assert mongo_doc["teamId"] is None
    assert mongo_doc["accessScope"] == "private"


def test_team_scope_requires_team_id():
    with pytest.raises(ValidationError, match="teamId is required"):
        KnowledgeChunkDocument(
            sourceCollection="teams",
            sourceId=str(ObjectId()),
            sourceType="chat_message",
            sourceContentHash="c" * 64,
            sourceUpdatedAt=datetime.now(timezone.utc),
            accessScope="team",
            teamId=None,
            text="Team message without teamId must fail.",
            chunkIndex=0,
            chunkCount=1,
            tokenCount=6,
        )


def test_private_scope_requires_owner_and_forbids_team_id():
    with pytest.raises(ValidationError, match="ownerUserId is required"):
        KnowledgeChunkDocument(
            sourceCollection="documents",
            sourceId=str(ObjectId()),
            sourceType="document",
            sourceContentHash="d" * 64,
            sourceUpdatedAt=datetime.now(timezone.utc),
            accessScope="private",
            ownerUserId=None,
            text="Private chunk without ownerUserId must fail.",
            chunkIndex=0,
            chunkCount=1,
            tokenCount=6,
        )

    with pytest.raises(ValidationError, match="teamId must be null"):
        KnowledgeChunkDocument(
            sourceCollection="documents",
            sourceId=str(ObjectId()),
            sourceType="document",
            sourceContentHash="e" * 64,
            sourceUpdatedAt=datetime.now(timezone.utc),
            accessScope="private",
            teamId=str(ObjectId()),
            ownerUserId=str(ObjectId()),
            text="Private chunk with teamId must fail.",
            chunkIndex=0,
            chunkCount=1,
            tokenCount=6,
        )
