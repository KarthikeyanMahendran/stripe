from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    database_url: str
    jwt_secret: str
    encryption_key: str
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    openrouter_api_key: str = ""
    extraction_model: str = "anthropic/claude-opus-5.5"
    cors_origins: str = "http://localhost:5173"
    high_value_minor: int = 100_000  # above this only an admin can approve
    monitor_control_url: str = "https://www.gstatic.com/generate_204"
    allow_private_probe_targets: bool = False
    token_minutes: int = 480
    db_pool_size: int = 5
    db_max_overflow: int = 5


@lru_cache
def settings() -> Settings:
    return Settings()
