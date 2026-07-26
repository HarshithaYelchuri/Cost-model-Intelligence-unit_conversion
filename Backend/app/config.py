import json
from typing import Any, List

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Loads from environment and Backend/.env; variable names match Backend/.env.example."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Cost Model Platform"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = True
    # Must match frontend VITE_API_BASE_URL (e.g. http://localhost:8000/api/v1)
    API_V1_PREFIX: str = "/api/v1"

    # Logging: LOG_LEVEL=DEBUG|INFO|WARNING|ERROR; LOG_SQL=true to echo SQL
    LOG_LEVEL: str = "INFO"
    LOG_SQL: bool = False

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/cost_model_db"

    # JWT
    SECRET_KEY: str = "your-secret-key-change-in-production"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720

    # CORS — include 127.0.0.1; browsers treat it as a different origin than "localhost"
    CORS_ORIGINS: List[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

    # File Storage
    UPLOAD_DIR: str = "./uploads"
    MAX_FILE_SIZE_MB: int = 50

    # Azure Document Intelligence (.env.example: API_KEY or KEY)
    AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT: str | None = None
    AZURE_DOCUMENT_INTELLIGENCE_API_KEY: str | None = Field(
        default=None,
        validation_alias=AliasChoices(
            "AZURE_DOCUMENT_INTELLIGENCE_API_KEY",
            "AZURE_DOCUMENT_INTELLIGENCE_KEY",
        ),
    )

    # Azure Blob Storage
    AZURE_STORAGE_CONNECTION_STRING: str | None = None
    AZURE_STORAGE_CONTAINER_NAME: str = "contracts"
    AZURE_STORAGE_CONTAINER: str | None = None  # Alias for AZURE_STORAGE_CONTAINER_NAME
    BLOB_CONTAINER_RAW: str | None = None
    BLOB_CONTAINER_PROCESSED: str | None = None
    BLOB_CONTAINER_FAILED: str | None = None

    # Azure OpenAI (.env.example)
    AZURE_OPENAI_ENDPOINT: str | None = None
    AZURE_OPENAI_API_KEY: str | None = None
    AZURE_OPENAI_API_VERSION: str = "2024-02-15-preview"
    AZURE_OPENAI_DEPLOYMENT_NAME: str | None = None
    # Alternate names used in code / older docs
    AZURE_OPENAI_API_BASE: str | None = None
    AZURE_OPENAI_DEPLOYMENT: str | None = None
    AZURE_EMBEDDING_DEPLOYMENT: str | None = None
    AZURE_OPENAI_EMBEDDING_DEPLOYMENT: str | None = None
    # Max completion tokens for full contract JSON (terms + ingredients); increase if extraction truncates mid-JSON.
    AZURE_OPENAI_CONTRACT_PARSE_MAX_OUTPUT_TOKENS: int = 16384

    # LangGraph contract agent: when True, pause after header cross-check if vendor/dates look inconsistent (HITL).
    CONTRACT_AGENT_PAUSE_ON_CROSS_CHECK_HITL: bool = False
    # When True, pause before full extraction if the LLM policy node recommends human review.
    CONTRACT_AGENT_PAUSE_ON_LLM_SUGGEST_HITL: bool = False

    # Future (.env.example)
    MARKET_PRICE_API_KEY: str | None = None

    @property
    def azure_openai_chat_deployment(self) -> str:
        return (
            self.AZURE_OPENAI_DEPLOYMENT_NAME
            or self.AZURE_OPENAI_DEPLOYMENT
            or "gpt-4"
        )

    @property
    def azure_openai_effective_endpoint(self) -> str | None:
        return (self.AZURE_OPENAI_ENDPOINT or self.AZURE_OPENAI_API_BASE or "").strip() or None

    @property
    def azure_storage_container(self) -> str:
        """Get the Azure storage container name, supporting both env variable names."""
        return self.AZURE_STORAGE_CONTAINER or self.AZURE_STORAGE_CONTAINER_NAME


settings = Settings()
