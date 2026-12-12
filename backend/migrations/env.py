from alembic import context
from sqlalchemy import create_engine, pool, text

from app.db import sqlalchemy_url
from app.models import SCHEMA, Base

url = context.config.get_main_option("sqlalchemy.url")
if not url:
    from app.config import settings

    url = settings().database_url

connectable = create_engine(sqlalchemy_url(url), poolclass=pool.NullPool)
with connectable.connect() as connection:
    connection.execute(text(f"create schema if not exists {SCHEMA}"))
    connection.commit()
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        version_table_schema=SCHEMA,
        include_schemas=True,
        include_name=lambda name, kind, parent: kind != "schema" or name == SCHEMA,
    )
    with context.begin_transaction():
        context.run_migrations()
