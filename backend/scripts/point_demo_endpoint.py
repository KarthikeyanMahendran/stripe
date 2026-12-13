"""Points the Demo API probe at a public URL. Run: python -m scripts.point_demo_endpoint https://<demo-target>/health"""
import sys

from sqlalchemy import select

from app.db import session_factory
from app.models import Endpoint, Provider, Service

with session_factory()() as db:
    endpoint = db.scalar(select(Endpoint).join(Service, Service.id == Endpoint.service_id)
                         .join(Provider, Provider.id == Endpoint.provider_id)
                         .where(Provider.name == "Demo Provider", Service.name == "Demo API"))
    before, endpoint.url = endpoint.url, sys.argv[1]
    endpoint.health, endpoint.consecutive_failures, endpoint.consecutive_successes = "unknown", 0, 0
    db.commit()
    print(f"{before} -> {endpoint.url}")
