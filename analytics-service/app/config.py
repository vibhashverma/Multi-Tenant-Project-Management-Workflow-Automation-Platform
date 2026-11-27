"""Service configuration (independent of the Node API's configuration)."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: Literal["development", "test", "staging", "production"] = Field(default="development", alias="ENVIRONMENT")
    service_token: SecretStr = Field(alias="ANALYTICS_SERVICE_TOKEN", min_length=32)
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")
    max_body_bytes: int = Field(default=25 * 1024 * 1024, alias="MAX_BODY_BYTES", gt=0)
    default_capacity_hours_per_week: float = Field(default=40.0, alias="DEFAULT_CAPACITY_HOURS", gt=0)
    default_estimate_hours: float = Field(default=4.0, alias="DEFAULT_ESTIMATE_HOURS", gt=0)
    max_tasks_per_request: int = Field(default=50_000, alias="MAX_TASKS_PER_REQUEST", gt=0)
    docs_enabled: bool = Field(default=True, alias="DOCS_ENABLED")


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
