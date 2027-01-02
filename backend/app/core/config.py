"""Application configuration loaded from environment variables and `backend/.env`."""

from __future__ import annotations

from typing import Literal
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime settings for FastAPI, PostgreSQL metadata, and Control Plane LLMs."""
    app_env: str = "development"
    cors_origins: str = "http://localhost:5173"
    metadata_db_url: str = (
        "postgresql+psycopg://postgres:postgres@100.89.18.35:5432/nexus_metadata"
    )

    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model_name: str = "nexus-c2-3b"
    ollama_num_ctx: int = 4096

    # Feature flags: switch to "real" once each teammate's component service is ready
    c1_mode: Literal["agent_bootstrap", "real"] = "agent_bootstrap"
    c3_mode: Literal["bootstrap", "real"] = "bootstrap"
    c4_mode: Literal["bootstrap", "real"] = "bootstrap"

    # Per-component Ollama overrides (empty falls back to ollama_base_url / ollama_model_name)
    c1_ollama_base_url: str = ""
    c1_ollama_model_name: str = ""
    c2_ollama_base_url: str = ""
    c2_ollama_model_name: str = ""
    c3_ollama_base_url: str = ""
    c3_ollama_model_name: str = ""
    c4_ollama_base_url: str = ""
    c4_ollama_model_name: str = ""

    c2_strict_llm: bool = True
    ff1_master_key: str = ""
    ff1_tweak: str = ""

    cloud_llm_provider: Literal["gemini", "openai"] = "gemini"
    gemini_api_key: str = ""
    gemini_model_name: str = "gemini-2.5-flash"
    openai_api_key: str = ""
    openai_model_name: str = "gpt-4o-mini"
    azure_vm_host: str = "100.89.18.35"
    azure_vm_user: str = "azureuser"
    azure_vm_password: str = ""
    azure_subscription_id: str = ""
    azure_resource_group: str = ""
    azure_vm_name: str = "nexus-db-server"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        # Ignore unrelated shell/system variables when loading from .env.
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated `CORS_ORIGINS` into a normalized list of origins."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()