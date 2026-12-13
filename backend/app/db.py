from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from .config import settings


def sqlalchemy_url(raw: str):
    url = make_url(raw).set(drivername="postgresql+psycopg")
    if url.host and url.host.endswith("supabase.com") and "sslmode" not in url.query:
        url = url.update_query_dict({"sslmode": "require"})
    return url


@lru_cache
def engine():
    # Supabase session pooler has a small client limit.
    return create_engine(sqlalchemy_url(settings().database_url), pool_size=settings().db_pool_size,
                         max_overflow=settings().db_max_overflow, pool_pre_ping=True)


@lru_cache
def session_factory():
    return sessionmaker(engine(), expire_on_commit=False)


def get_db():
    with session_factory()() as session:
        yield session


__all__ = ["Session", "engine", "get_db", "session_factory", "sqlalchemy_url"]
