"""Approved SLA terms. Nothing is defaulted that changes the money owed unless stated here."""
from datetime import date, time
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, model_validator

Weekday = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Window(Strict):
    start: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(pattern=r"^(([01]\d|2[0-3]):[0-5]\d|24:00)$")

    @model_validator(mode="after")
    def ordered(self):
        if self.end <= self.start:
            raise ValueError("window end must be after start; split overnight windows")
        return self


class Coverage(Strict):
    mode: Literal["24x7", "schedule"] = "24x7"
    weekly: dict[Weekday, list[Window]] = {}
    holidays: list[date] = []

    @model_validator(mode="after")
    def has_schedule(self):
        if self.mode == "schedule" and not any(self.weekly.values()):
            raise ValueError("schedule coverage needs weekly windows")
        return self


class Maintenance(Strict):
    excluded: bool = False
    min_notice_hours: int = Field(0, ge=0)
    reduces_denominator: bool = False


class Tier(Strict):
    below: Decimal = Field(gt=0, le=100)
    percent: Decimal | None = Field(None, gt=0, le=100)
    amount_minor: int | None = Field(None, gt=0)

    @model_validator(mode="after")
    def one_value(self):
        if (self.percent is None) == (self.amount_minor is None):
            raise ValueError("tier needs exactly one of percent or amount_minor")
        return self


class Threshold(Strict):
    tiers: list[Tier] = Field(min_length=1)


class PerMinute(Strict):
    rate_minor: Decimal | None = Field(None, gt=0)
    fee_multiplier: Decimal | None = Field(None, gt=0)
    minute_rounding: Literal["exact", "up", "down"] = "exact"

    @model_validator(mode="after")
    def one_basis(self):
        if (self.rate_minor is None) == (self.fee_multiplier is None):
            raise ValueError("per_minute needs exactly one of rate_minor or fee_multiplier")
        return self


class Caps(Strict):
    per_incident_minor: int | None = Field(None, ge=0)
    monthly_minor: int | None = Field(None, ge=0)
    monthly_fee_percent: Decimal | None = Field(None, ge=0, le=100)
    annual_minor: int | None = Field(None, ge=0)  # calendar year


class SlaTerms(Strict):
    currency: str = Field(pattern=r"^[a-z]{3}$")
    timezone: str
    measurement_period: Literal["monthly"] = "monthly"
    coverage: Coverage = Coverage()
    maintenance: Maintenance = Maintenance()
    components: list[str] = []  # empty = whole service
    min_duration_seconds: int = Field(0, ge=0)
    grace_seconds: int = Field(0, ge=0)
    merge_gap_seconds: int = Field(0, ge=0)
    uptime_commitment: Decimal | None = Field(None, gt=0, le=100)
    threshold: Threshold | None = None
    per_minute: PerMinute | None = None
    combination: Literal["greater_of", "additive"] | None = None
    caps: Caps = Caps()
    floor_minor: int | None = Field(None, ge=0)
    rounding: Literal["half_up", "half_even", "down"] = "half_up"
    expiry_days: int | None = Field(None, gt=0)
    claim_required: bool = False
    claim_deadline_days: int | None = Field(None, gt=0)
    remedy: Literal["invoice_credit", "refund", "other"] = "invoice_credit"

    @model_validator(mode="after")
    def consistent(self):
        ZoneInfo(self.timezone)
        if not (self.threshold or self.per_minute):
            raise ValueError("terms need a threshold or per_minute rule")
        if bool(self.threshold and self.per_minute) != bool(self.combination):
            raise ValueError("combination is required when, and only when, both rule types are set")
        return self


def parse_clock(value: str) -> time | None:
    return None if value == "24:00" else time.fromisoformat(value)
