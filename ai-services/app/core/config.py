from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env."""

    APP_NAME: str = "ConnectEach AI Services"
    APP_ENV: str = "development"
    APP_VERSION: str = "0.1.0"
    PORT: int = 8000
    LOG_LEVEL: str = "INFO"

    AI_SERVICE_API_KEY: str = ""

    MONGODB_URL: str = ""
    ATLASDB_URL: str = ""
    MONGODB_DB_NAME: str = ""

    GROQ_API_KEY: str = ""
    LLM_MODEL: str = "openai/gpt-oss-120b"
    EMBEDDING_PROVIDER: str = "huggingface"
    EMBEDDING_MODEL: str = "sentence-transformers/all-MiniLM-L6-v2"
    HUGGINGFACE_API_KEY: str = ""

    CORS_ORIGINS: str = "http://localhost:5000,http://backend:5000"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def resolved_mongo_url(self) -> str:
        return self.MONGODB_URL or self.ATLASDB_URL

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    """Returns a cached singleton Settings instance."""
    return Settings()
