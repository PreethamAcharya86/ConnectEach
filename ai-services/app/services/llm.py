"""LLM orchestration service (to be implemented in RAG generation stage)."""


async def generate_rag_answer(query: str, context_chunks: list[dict]) -> str:
    """Generates a grounded response using retrieved context chunks and the configured LLM."""
    raise NotImplementedError("LLM orchestration will be implemented in the RAG stage.")

