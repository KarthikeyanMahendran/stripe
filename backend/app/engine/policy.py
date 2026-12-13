"""Marketplace policy engine: who bears the cost of an event.

Pure and deterministic. Every leg moves money from one party to another, so adjustments always balance.
A missing fact never falls through to another rule: the event goes to review instead.
"""
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Party = Literal["rider", "driver", "merchant", "platform"]
Fact = int | bool | str


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Condition(Strict):
    fact: str = Field(min_length=1, max_length=64)
    op: Literal["eq", "ne", "lt", "lte", "gt", "gte"]
    value: int | bool | str


class Amount(Strict):
    type: Literal["fixed", "percent", "difference"]
    minor: int | None = Field(None, ge=0)  # fixed
    percent: Decimal | None = Field(None, gt=0, le=100)  # percent of `of`
    of: str | None = None  # fact holding minor units
    minus: str | None = None  # difference: of - minus, never below zero
    cap_minor: int | None = Field(None, ge=0)
    floor_minor: int | None = Field(None, ge=0)

    @model_validator(mode="after")
    def complete(self):
        needs = {"fixed": ("minor",), "percent": ("percent", "of"), "difference": ("of", "minus")}[self.type]
        if any(getattr(self, name) is None for name in needs):
            raise ValueError(f"{self.type} amount needs {', '.join(needs)}")
        return self


class Leg(Strict):
    payer: Party
    payee: Party
    amount: Amount
    label: str = Field(min_length=1, max_length=120)

    @model_validator(mode="after")
    def distinct(self):
        if self.payer == self.payee:
            raise ValueError("payer and payee must differ")
        return self


class Rule(Strict):
    id: str = Field(pattern=r"^[a-z0-9_]{1,64}$")
    event: str = Field(pattern=r"^[a-z0-9_]{1,64}$")
    description: str = Field(min_length=1, max_length=300)
    when: list[Condition] = []
    legs: list[Leg] = []  # empty: no one pays


class PolicyTerms(Strict):
    currency: str = Field(pattern=r"^[a-z]{3}$")
    rules: list[Rule] = Field(min_length=1, max_length=200)
    auto_approve_max_minor: int = Field(0, ge=0)  # 0: every adjustment needs a person

    @model_validator(mode="after")
    def unique_ids(self):
        ids = [r.id for r in self.rules]
        if len(ids) != len(set(ids)):
            raise ValueError("rule ids must be unique")
        return self


@dataclass
class Decision:
    status: Literal["adjust", "no_charge", "no_rule", "needs_review"]
    rule_id: str | None = None
    legs: list[dict] = field(default_factory=list)
    net: dict[str, int] = field(default_factory=dict)  # received minus paid; sums to zero
    explanation: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)

    @property
    def total_minor(self) -> int:
        return sum(leg["amount_minor"] for leg in self.legs)


class Missing(Exception):
    def __init__(self, fact: str):
        self.fact = fact


def _get(facts: dict, name: str) -> Fact:
    if name not in facts or facts[name] is None:
        raise Missing(name)
    return facts[name]


def _minor(facts: dict, name: str) -> int:
    value = _get(facts, name)
    if isinstance(value, bool) or not isinstance(value, int):
        raise Missing(name)  # wrong type is as unusable as absent
    return value


def _holds(condition: Condition, facts: dict) -> bool:
    actual, expected = _get(facts, condition.fact), condition.value
    if condition.op in ("eq", "ne"):
        return (actual == expected and type(actual) is type(expected)) == (condition.op == "eq")
    if isinstance(actual, bool) or not isinstance(actual, int) or isinstance(expected, bool) or not isinstance(expected, int):
        raise Missing(condition.fact)
    return {"lt": actual < expected, "lte": actual <= expected,
            "gt": actual > expected, "gte": actual >= expected}[condition.op]


def _amount(amount: Amount, facts: dict) -> int:
    if amount.type == "fixed":
        value = Decimal(amount.minor)
    elif amount.type == "percent":
        value = Decimal(_minor(facts, amount.of)) * amount.percent / 100
    else:
        value = Decimal(max(0, _minor(facts, amount.of) - _minor(facts, amount.minus)))
    if amount.cap_minor is not None:
        value = min(value, Decimal(amount.cap_minor))
    if amount.floor_minor is not None and value > 0:
        value = max(value, Decimal(amount.floor_minor))
    return int(value.quantize(Decimal(1), ROUND_HALF_UP))


def evaluate(terms: PolicyTerms, event: str, facts: dict, parties: set[str]) -> Decision:
    """First matching rule for the event wins. `parties` are the roles present in the event."""
    for rule in (r for r in terms.rules if r.event == event):
        try:
            if not all(_holds(c, facts) for c in rule.when):
                continue
            legs = []
            for leg in rule.legs:
                for role in (leg.payer, leg.payee):
                    if role != "platform" and role not in parties:
                        raise Missing(f"party:{role}")
                value = _amount(leg.amount, facts)
                if value:
                    legs.append({"payer": leg.payer, "payee": leg.payee, "amount_minor": value, "label": leg.label})
        except Missing as gap:
            return Decision("needs_review", rule.id, missing=[gap.fact],
                            explanation=[f"Rule {rule.id} needs {gap.fact}, which the event did not supply."])
        net: dict[str, int] = {}
        for leg in legs:
            net[leg["payer"]] = net.get(leg["payer"], 0) - leg["amount_minor"]
            net[leg["payee"]] = net.get(leg["payee"], 0) + leg["amount_minor"]
        reasons = [f"{c.fact} = {facts[c.fact]!r} ({c.op} {c.value!r})" for c in rule.when]
        explanation = [f"Rule {rule.id}: {rule.description}", *reasons]
        explanation += [f"{leg['payer']} pays {leg['payee']} {leg['amount_minor']} ({leg['label']})" for leg in legs]
        return Decision("adjust" if legs else "no_charge", rule.id, legs, net, explanation)
    return Decision("no_rule", explanation=[f"No approved rule covers {event} with these facts."])
