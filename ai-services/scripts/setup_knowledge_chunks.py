"""
Idempotent setup/migration script for the `knowledge_chunks` collection in MongoDB Atlas.

Usage:
  python scripts/setup_knowledge_chunks.py [--db-name <name>]

Reads MONGODB_URL or ATLASDB_URL from environment / .env without printing credentials.
"""

import argparse
import os
import sys
from pathlib import Path
from dotenv import load_dotenv
from pymongo import MongoClient
from pymongo.errors import OperationFailure

# Ensure ai-services root is on sys.path
ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.db.knowledge_chunks_schema import (  # noqa: E402
    KNOWLEDGE_CHUNKS_COLLECTION,
    KNOWLEDGE_CHUNKS_JSON_SCHEMA,
    get_knowledge_chunks_indexes,
)


def resolve_mongo_uri() -> str:
    load_dotenv(ROOT_DIR / ".env")
    load_dotenv(ROOT_DIR.parent / "backend" / ".env")
    uri = os.getenv("MONGODB_URL") or os.getenv("ATLASDB_URL") or ""
    if not uri:
        raise RuntimeError("Neither MONGODB_URL nor ATLASDB_URL is configured.")
    return uri


def setup_knowledge_chunks(db_name: str | None = None) -> dict:
    uri = resolve_mongo_uri()
    client = MongoClient(uri, serverSelectionTimeoutMS=8000)

    try:
        client.admin.command("ping")
        target_db = client[db_name] if db_name else client.get_default_database()
        resolved_db_name = target_db.name

        existing_collections = target_db.list_collection_names()
        created_new = KNOWLEDGE_CHUNKS_COLLECTION not in existing_collections

        if created_new:
            target_db.create_collection(
                KNOWLEDGE_CHUNKS_COLLECTION,
                validator=KNOWLEDGE_CHUNKS_JSON_SCHEMA,
                validationLevel="strict",
                validationAction="error",
            )
        else:
            target_db.command(
                {
                    "collMod": KNOWLEDGE_CHUNKS_COLLECTION,
                    "validator": KNOWLEDGE_CHUNKS_JSON_SCHEMA,
                    "validationLevel": "strict",
                    "validationAction": "error",
                }
            )

        collection = target_db[KNOWLEDGE_CHUNKS_COLLECTION]
        collection.create_indexes(get_knowledge_chunks_indexes())

        indexes = list(collection.list_indexes())
        coll_info = target_db.list_collections(
            filter={"name": KNOWLEDGE_CHUNKS_COLLECTION}
        ).next()
        validator_active = bool(coll_info.get("options", {}).get("validator"))

        return {
            "database": resolved_db_name,
            "collection": KNOWLEDGE_CHUNKS_COLLECTION,
            "created_new": created_new,
            "validator_active": validator_active,
            "indexes": [idx["name"] for idx in indexes],
        }
    except OperationFailure as exc:
        print(f"MongoDB permission/operation error: {exc.details or exc}", file=sys.stderr)
        raise
    finally:
        client.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Setup knowledge_chunks collection on MongoDB Atlas.")
    parser.add_argument("--db-name", default=None, help="Override target database name")
    args = parser.parse_args()

    result = setup_knowledge_chunks(db_name=args.db_name)
    print("Setup completed successfully:")
    print(f"  Database         : {result['database']}")
    print(f"  Collection       : {result['collection']}")
    print(f"  Newly Created    : {result['created_new']}")
    print(f"  Schema Validator : {'active' if result['validator_active'] else 'inactive'}")
    print(f"  Indexes          : {', '.join(result['indexes'])}")
