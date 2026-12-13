"""Try the engine on your own history before connecting anything. Stores nothing; no account needed."""
from collections import defaultdict
from datetime import timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import AwareDatetime, Field, model_validator

from ..engine.calculator import Outage, Planned, calculate
from ..engine.terms import SlaTerms
from ..errors import invalid
from .schemas import In, Out

router = APIRouter(prefix="/api", tags=["backtest"])
MAX_MONTHS = 36


class Window(In):
    start: AwareDatetime
    end: AwareDatetime

    @model_validator(mode="after")
    def ordered(self):
        if self.end <= self.start:
            raise ValueError("end must be after start")
        return self


class PlannedWindow(Window):
    announced_at: AwareDatetime


class Client(In):
    name: str = Field(min_length=1, max_length=200)
    monthly_fee_minor: int = Field(ge=0, le=10**12)


class BacktestIn(In):
    terms: SlaTerms
    clients: list[Client] = Field(min_length=1, max_length=50)
    outages: list[Window] = Field(max_length=500)
    maintenance: list[PlannedWindow] = Field([], max_length=200)


class Month(Out):
    year: int
    month: int
    amount_minor: int
    availability_percent: str
    eligible_downtime_seconds: str
    caps_applied: list[str]
    incidents_counted: int
    incidents_excluded: int


class ClientResult(Out):
    name: str
    monthly_fee_minor: int
    total_minor: int
    months: list[Month]


class BacktestOut(Out):
    currency: str
    total_minor: int
    clients: list[ClientResult]
    notes: list[str]


def _months(terms: SlaTerms, outages: list[Window]):
    tz, found = ZoneInfo(terms.timezone), set()
    for outage in outages:
        month, last = outage.start.astimezone(tz).date().replace(day=1), outage.end.astimezone(tz).date()
        while month <= last:
            found.add(month)
            if len(found) > MAX_MONTHS:
                raise invalid("too_many_months", f"outages may span at most {MAX_MONTHS} months")
            month = (month + timedelta(days=32)).replace(day=1)
    return sorted(found)


@router.post("/backtest", response_model=BacktestOut)
def backtest(body: BacktestIn):
    terms = body.terms
    outages = [Outage(f"o{i}", o.start, o.end) for i, o in enumerate(body.outages)]
    planned = [Planned(m.start, m.end, m.announced_at) for m in body.maintenance]
    months = _months(terms, body.outages)
    clients = []
    for client in body.clients:
        used, rows = defaultdict(int), []  # annual cap carries across months
        for month in months:
            result = calculate(terms, month.year, month.month, outages, planned, client.monthly_fee_minor,
                               annual_used_minor=used[month.year])
            used[month.year] += result.amount_minor
            breakdown, incidents = result.breakdown, result.breakdown["incidents"]
            rows.append(Month(
                year=month.year, month=month.month, amount_minor=result.amount_minor,
                availability_percent=breakdown["availability_percent"],
                eligible_downtime_seconds=breakdown["eligible_downtime_seconds"],
                caps_applied=breakdown["caps_applied"],
                incidents_counted=sum(1 for i in incidents if "excluded_reason" not in i),
                incidents_excluded=sum(1 for i in incidents if "excluded_reason" in i)))
        clients.append(ClientResult(name=client.name, monthly_fee_minor=client.monthly_fee_minor,
                                    total_minor=sum(r.amount_minor for r in rows), months=rows))
    notes = ["Nothing was stored.", "Months without outages earn nothing and are not listed."]
    if terms.claim_required:
        notes.append("Your terms require a claim; this assumes every credit was claimed.")
    return BacktestOut(currency=terms.currency, total_minor=sum(c.total_minor for c in clients),
                       clients=clients, notes=notes)
