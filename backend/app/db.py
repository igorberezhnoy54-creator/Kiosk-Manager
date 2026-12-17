"""Движок, сессии и базовый класс моделей (SQLAlchemy 2.0)."""
from datetime import datetime, timezone
from typing import Iterator

from sqlalchemy import JSON, DateTime, create_engine, event
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.types import TypeDecorator

from app.config import settings

# JSON-колонки: JSONB на PostgreSQL, обычный JSON на SQLite и других.
JSONType = JSON().with_variant(JSONB, "postgresql")


class UTCDateTime(TypeDecorator):
    """TIMESTAMP WITH TIME ZONE, всегда возвращающий aware-значения в UTC.

    SQLite не хранит смещение часового пояса: значения читаются как
    naive-датеваймы. Все datetime проекта хранятся в UTC, поэтому
    к naive-значениям, прочитанным из SQLite, присоединяется UTC
    (на PostgreSQL драйвер сам возвращает aware-значения). Без этого
    API отдаёт время без смещения, и клиент (например, admin UI)
    трактует UTC-время как локальное.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def result_processor(self, dialect, coltype):
        base = super().result_processor(dialect, coltype)
        if dialect.name != "sqlite":
            return base

        def process(value):
            parsed = base(value)
            if parsed is not None and parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=timezone.utc)
            return parsed

        return process


def utcnow() -> datetime:
    """Текущее время в UTC (осознанное)."""
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    """Базовый класс для всех моделей проекта."""


_connect_args = (
    {"check_same_thread": False}
    if settings.DATABASE_URL.startswith("sqlite")
    else {}
)

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=_connect_args,
    pool_pre_ping=True,
)

# На SQLite foreign keys по умолчанию ВЫКЛЮЧНЫ: без этого
# ON DELETE CASCADE не работает (kiosk_events после удаления киоска,
# slots после удаления пресета) и поведение расходится с PostgreSQL.
if settings.DATABASE_URL.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionLocal = sessionmaker(
    bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
)


def get_db() -> Iterator[Session]:
    """FastAPI dependency: сессия БД на один запрос."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
