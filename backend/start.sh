#!/bin/sh
# One image, three roles: api | worker | demo
set -e
PORT="${PORT:-8000}"
case "${1:-api}" in
  api)
    alembic upgrade head
    exec uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --proxy-headers --forwarded-allow-ips='*'
    ;;
  worker)
    exec python -m app.worker
    ;;
  demo)
    exec uvicorn scripts.demo_target:app --host 0.0.0.0 --port "${PORT:-9100}"
    ;;
  *)
    exec "$@"
    ;;
esac
