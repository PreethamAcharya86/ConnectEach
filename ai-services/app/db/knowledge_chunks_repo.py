from datetime import datetime, timezone
from typing import Any
from bson import ObjectId
from pymongo.collection import Collection
from app.db.knowledge_chunks_schema import KNOWLEDGE_CHUNKS_COLLECTION
from app.schemas.knowledge_chunk import KnowledgeChunkDocument


class KnowledgeChunksRepository:
    """PyMongo repository for reading, upserting, deactivating, and deleting `knowledge_chunks`."""

    def __init__(self, database: Any):
        self.collection: Collection = database[KNOWLEDGE_CHUNKS_COLLECTION]

    def upsert_chunk(self, chunk: KnowledgeChunkDocument) -> str:
        """Idempotently inserts or updates a chunk using the compound uniqueness key."""
        doc = chunk.to_mongo_doc()
        now = datetime.now(timezone.utc)
        doc["updatedAt"] = now

        identity_filter = {
            "sourceCollection": doc["sourceCollection"],
            "sourceId": doc["sourceId"],
            "sourceContentHash": doc["sourceContentHash"],
            "chunkIndex": doc["chunkIndex"],
            "embeddingModel": doc["embeddingModel"],
            "chunkingVersion": doc["chunkingVersion"],
        }

        created_at = doc.pop("createdAt", now)
        result = self.collection.update_one(
            identity_filter,
            {"$set": doc, "$setOnInsert": {"createdAt": created_at}},
            upsert=True,
        )
        return str(result.upserted_id) if result.upserted_id else "updated"

    def deactivate_stale_chunks(
        self,
        source_collection: str,
        source_id: str | ObjectId,
        current_content_hash: str,
    ) -> int:
        """Marks previous-version chunks inactive when a source document is edited."""
        oid = ObjectId(source_id) if not isinstance(source_id, ObjectId) else source_id
        res = self.collection.update_many(
            {
                "sourceCollection": source_collection,
                "sourceId": oid,
                "sourceContentHash": {"$ne": current_content_hash},
                "isActive": True,
            },
            {"$set": {"isActive": False, "updatedAt": datetime.now(timezone.utc)}},
        )
        return res.modified_count

    def delete_by_source(self, source_collection: str, source_id: str | ObjectId) -> int:
        """Deletes all chunks associated with a deleted source document."""
        oid = ObjectId(source_id) if not isinstance(source_id, ObjectId) else source_id
        res = self.collection.delete_many(
            {"sourceCollection": source_collection, "sourceId": oid}
        )
        return res.deleted_count

    def find_active_team_chunks(self, team_id: str | ObjectId, limit: int = 50) -> list[dict]:
        oid = ObjectId(team_id) if not isinstance(team_id, ObjectId) else team_id
        return list(
            self.collection.find(
                {
                    "accessScope": "team",
                    "teamId": oid,
                    "isActive": True,
                    "status": "ready",
                }
            ).limit(limit)
        )

    def find_active_private_chunks(self, owner_user_id: str | ObjectId, limit: int = 50) -> list[dict]:
        oid = ObjectId(owner_user_id) if not isinstance(owner_user_id, ObjectId) else owner_user_id
        return list(
            self.collection.find(
                {
                    "accessScope": "private",
                    "ownerUserId": oid,
                    "isActive": True,
                    "status": "ready",
                }
            ).limit(limit)
        )
