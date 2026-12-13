import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError

from .api import accounts, backtest, credits, integrations, monitoring, policies, portal, settings as provider_settings, sla
from .config import settings
from .errors import DomainError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("breachback")

app = FastAPI(title="BreachBack API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings().cors_origins.split(",")],
                   allow_methods=["*"], allow_headers=["authorization", "content-type"])
for module in (accounts, monitoring, sla, credits, integrations, portal, backtest, provider_settings, policies):
    app.include_router(module.router)


def _error(status: int, code: str, message, details=None):
    body = {"code": code, "message": message}
    if details:
        body["details"] = details
    return JSONResponse({"error": body}, status_code=status)


@app.exception_handler(DomainError)
def domain_error(_: Request, error: DomainError):
    return _error(error.status, error.code, error.message)


@app.exception_handler(RequestValidationError)
def validation_error(_: Request, error: RequestValidationError):
    details = [{"field": ".".join(map(str, e["loc"])), "message": e["msg"]} for e in error.errors()]
    return _error(422, "validation_failed", "request is invalid", details)


@app.exception_handler(IntegrityError)
def integrity_error(_: Request, error: IntegrityError):
    log.warning("integrity error: %s", type(error.orig).__name__)
    return _error(409, "conflict", "the change conflicts with existing data")


@app.get("/health", tags=["system"])
def health() -> dict:
    return {"status": "ok"}
