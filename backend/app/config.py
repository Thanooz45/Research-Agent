from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=Path(__file__).resolve().parents[2]/".env", extra="ignore")
    app_env: str = "development"
    log_level: str = "INFO"
    api_host: str = "0.0.0.0"
    api_port: int = 8000
    cors_origins: str = "http://localhost:3000"
    database_url: str = "postgresql://verifylens:change_me@localhost:5432/verifylens"
    redis_url: str = "redis://localhost:6379/0"
    api_key_secret: str = "local-dev-secret-change-me-32-chars"
    api_keys_json: str = "{}"
    llm_provider: str = "gemini"
    gemini_model: str = "gemini-4-hydrogen"
    groq_model: str = "openai/gpt-oss-120b"
    gemini_api_key: str = ""
    groq_api_key: str = ""
    embedding_model: str = "gemini-embedding-001"
    mcp_servers_json: str = "[]"
    mcp_cache_ttl_seconds: int = 1800
    langgraph_strict_msgpack: bool = True
    max_graph_retries: int = 1
    max_upload_mb: int = 25
    max_document_chunks: int = 5000
    full_context_token_budget: int = 32000
    max_retrieval_chunks: int = 12
    request_timeout_seconds: int = 90
    provider_timeout_seconds: int = 20
    chat_rate_limit_per_minute: int = 30
    upload_rate_limit_per_minute: int = 10
    tavily_api_key: str = ""
    deep_research_max_searches: int = 6
    deep_research_max_seconds: int = 120
    deep_research_max_tokens: int = 40000

    @field_validator("max_graph_retries")
    @classmethod
    def retries_bounded(cls, value: int) -> int:
        if not 0 <= value <= 3:
            raise ValueError("MAX_GRAPH_RETRIES must be between 0 and 3")
        return value

    @field_validator(
        "max_upload_mb",
        "max_document_chunks",
        "request_timeout_seconds",
        "provider_timeout_seconds",
        "mcp_cache_ttl_seconds",
    )
    @classmethod
    def positive_limits(cls,value:int)->int:
        if value<1: raise ValueError("Resource limits must be positive")
        return value

    @field_validator("database_url")
    @classmethod
    def production_database_is_configured(cls,value:str,info):
        if info.data.get("app_env")=="production" and ("change_me" in value or "localhost" in value):
            raise ValueError("Production DATABASE_URL must use a configured database credential and host")
        return value

    @field_validator("api_key_secret")
    @classmethod
    def production_secret_is_real(cls, value: str, info):
        if info.data.get("app_env") == "production" and (len(value) < 32 or "change_me" in value or "local-dev" in value):
            raise ValueError("Production API_KEY_SECRET must be at least 32 non-placeholder characters")
        return value

    @field_validator("cors_origins")
    @classmethod
    def production_cors_is_explicit(cls, value: str, info):
        if info.data.get("app_env") == "production":
            origins=[origin.strip().lower() for origin in value.split(",") if origin.strip()]
            if not origins or any("*" in origin or "localhost" in origin or "127.0.0.1" in origin for origin in origins):
                raise ValueError("Production CORS_ORIGINS must list explicit non-local trusted origins")
        return value

settings = Settings()
