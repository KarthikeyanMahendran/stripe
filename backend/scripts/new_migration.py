"""Autogenerate a migration against a throwaway database."""
import sys

from alembic import command
from alembic.config import Config

from scripts.temp_pg import temp_postgres

with temp_postgres() as url:
    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", url)
    command.upgrade(config, "head")
    command.revision(config, message=sys.argv[1], autogenerate=True)
