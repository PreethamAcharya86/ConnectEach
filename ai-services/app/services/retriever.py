"""Knowledge chunk retrieval service (to be implemented in RAG retrieval stage)."""


async def retrieve_relevant_chunks(query: str, top_k: int = 5, filters: dict | None = None) -> list[dict]:
    """Retrieves top-k relevant knowledge chunks from MongoDB."""
    raise NotImplementedError("Chunk retrieval will be implemented in the RAG stage.")

