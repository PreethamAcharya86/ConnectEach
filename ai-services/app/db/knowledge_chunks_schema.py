from pymongo import ASCENDING, IndexModel

KNOWLEDGE_CHUNKS_COLLECTION = "knowledge_chunks"

KNOWLEDGE_CHUNKS_JSON_SCHEMA = {
    "$jsonSchema": {
        "bsonType": "object",
        "required": [
            "sourceCollection",
            "sourceId",
            "sourceType",
            "sourceContentHash",
            "sourceUpdatedAt",
            "accessScope",
            "text",
            "chunkIndex",
            "chunkCount",
            "tokenCount",
            "embeddingModel",
            "chunkingVersion",
            "status",
            "isActive",
            "createdAt",
            "updatedAt",
        ],
        "properties": {
            "sourceCollection": {"bsonType": "string", "minLength": 1},
            "sourceId": {"bsonType": "objectId"},
            "sourceType": {
                "enum": ["chat_message", "post", "comment", "profile", "document"]
            },
            "sourceContentHash": {"bsonType": "string", "minLength": 16},
            "sourceUpdatedAt": {"bsonType": "date"},
            "accessScope": {"enum": ["team", "private", "public"]},
            "teamId": {"bsonType": ["objectId", "null"]},
            "ownerUserId": {"bsonType": ["objectId", "null"]},
            "authorUserId": {"bsonType": ["objectId", "null"]},
            "text": {"bsonType": "string", "minLength": 1},
            "chunkIndex": {"bsonType": ["int", "long"], "minimum": 0},
            "chunkCount": {"bsonType": ["int", "long"], "minimum": 1},
            "tokenCount": {"bsonType": ["int", "long"], "minimum": 0},
            "embedding": {
                "bsonType": ["array", "null"],
                "items": {"bsonType": ["double", "decimal", "int", "long"]},
            },
            "embeddingModel": {"bsonType": "string", "minLength": 1},
            "embeddingDimensions": {"bsonType": ["int", "long", "null"], "minimum": 1},
            "embeddedAt": {"bsonType": ["date", "null"]},
            "chunkingVersion": {"bsonType": "string", "minLength": 1},
            "status": {"enum": ["pending", "processing", "ready", "failed"]},
            "errorMessage": {"bsonType": ["string", "null"]},
            "isActive": {"bsonType": "bool"},
            "createdAt": {"bsonType": "date"},
            "updatedAt": {"bsonType": "date"},
        },
    }
}


def get_knowledge_chunks_indexes() -> list[IndexModel]:
    """Returns the 5 normal MongoDB indexes for `knowledge_chunks`."""
    return [
        # 1 & 2. Lookup and cleanup by original source collection + sourceId (+ active state)
        IndexModel(
            [
                ("sourceCollection", ASCENDING),
                ("sourceId", ASCENDING),
                ("isActive", ASCENDING),
            ],
            name="idx_source_lookup",
        ),
        # 2b. Fast lookup/removal for specific source version
        IndexModel(
            [
                ("sourceCollection", ASCENDING),
                ("sourceId", ASCENDING),
                ("sourceContentHash", ASCENDING),
            ],
            name="idx_source_version",
        ),
        # 3. Filter team-specific chunks
        IndexModel(
            [
                ("accessScope", ASCENDING),
                ("teamId", ASCENDING),
                ("isActive", ASCENDING),
                ("status", ASCENDING),
            ],
            name="idx_team_scope",
        ),
        # 4. Filter private user-specific chunks
        IndexModel(
            [
                ("accessScope", ASCENDING),
                ("ownerUserId", ASCENDING),
                ("isActive", ASCENDING),
                ("status", ASCENDING),
            ],
            name="idx_private_scope",
        ),
        # 5. Prevent duplicate chunks when an ingestion job is retried
        IndexModel(
            [
                ("sourceCollection", ASCENDING),
                ("sourceId", ASCENDING),
                ("sourceContentHash", ASCENDING),
                ("chunkIndex", ASCENDING),
                ("embeddingModel", ASCENDING),
                ("chunkingVersion", ASCENDING),
            ],
            unique=True,
            name="uq_chunk_identity",
        ),
    ]
