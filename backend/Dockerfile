FROM python:3.13-slim

COPY --from=ghcr.io/astral-sh/uv:0.11.29 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1 PATH="/app/.venv/bin:$PATH"
RUN useradd --create-home --uid 10001 app && mkdir /app && chown app /app
WORKDIR /app
USER app

# Dependencies first, so code changes don't reinstall them.
COPY --chown=app pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY --chown=app app ./app
COPY --chown=app migrations ./migrations
COPY --chown=app scripts ./scripts
COPY --chown=app alembic.ini start.sh ./

EXPOSE 8000
ENTRYPOINT ["./start.sh"]
CMD ["api"]
