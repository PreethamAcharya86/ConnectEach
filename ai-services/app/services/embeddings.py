"""Embedding generation service (to be implemented in RAG ingestion stage)."""


async def generate_embeddings(texts: list[str]) -> list[list[float]]:
    """Generates vector embeddings for input text chunks."""
    raise NotImplementedError("Embedding generation will be implemented in the RAG stage.")

