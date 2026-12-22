from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = BASE_DIR / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Paisa API"
    database_url: str = f"sqlite:///{DATA_DIR / 'paisa.db'}"
    jwt_secret: str = "paisa-local-development-secret-change-me"
    access_token_expire_minutes: int = 60 * 24 * 14
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000"
    frontend_dist: str = str(BASE_DIR.parent / "frontend" / "dist")
    uploads_dir: str = str(DATA_DIR / "uploads")
    max_upload_bytes: int = 10 * 1024 * 1024
    seed_demo: bool = True

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def uploads_path(self) -> Path:
        return Path(self.uploads_dir)

    @property
    def frontend_dist_path(self) -> Path:
        return Path(self.frontend_dist)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
