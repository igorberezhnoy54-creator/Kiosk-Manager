"""Настройки приложения (pydantic-settings; значения из env / .env)."""
from typing import List

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        # Не декодировать env-значения как JSON: CORS_ORIGINS — строка
        # через запятую (см. валидатор ниже). Иначе pydantic-settings
        # падает на непарящем JSON значении из .env.
        enable_decoding=False,
    )

    DATABASE_URL: str = "sqlite:///./dev.db"
    JWT_SECRET: str = "dev-only-change-me"
    JWT_ALG: str = "HS256"
    ACCESS_TTL_MIN: int = 60
    REFRESH_TTL_DAYS: int = 7
    MEDIA_ROOT: str = "/var/lib/kiosk-manager/media"
    MAX_UPLOAD_BYTES: int = 200 * 1024 * 1024  # 200 MB
    # Строка через запятую -> список (см. валидатор ниже).
    CORS_ORIGINS: List[str] = ["*"]

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def _split_cors_origins(cls, value):
        if isinstance(value, str):
            items = [item.strip() for item in value.split(",") if item.strip()]
            return items or ["*"]
        return value


settings = Settings()
