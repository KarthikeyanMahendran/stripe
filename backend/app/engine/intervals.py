"""Half-open UTC intervals."""
from datetime import datetime, timedelta
from decimal import Decimal

Interval = tuple[datetime, datetime]


def union(items: list[Interval]) -> list[Interval]:
    out: list[Interval] = []
    for start, end in sorted(i for i in items if i[1] > i[0]):
        if out and start <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], end))
        else:
            out.append((start, end))
    return out


def intersect(a: list[Interval], b: list[Interval]) -> list[Interval]:
    return union([(max(s1, s2), min(e1, e2)) for s1, e1 in a for s2, e2 in b])


def subtract(a: list[Interval], b: list[Interval]) -> list[Interval]:
    out = union(a)
    for bs, be in union(b):
        out = [p for s, e in out for p in ((s, min(e, bs)), (max(s, be), e)) if p[1] > p[0]]
    return out


def seconds(items: list[Interval]) -> Decimal:
    total = sum((e - s for s, e in items), timedelta())
    return Decimal(total // timedelta(microseconds=1)) / Decimal(1_000_000)


def drop_first(items: list[Interval], amount: timedelta) -> list[Interval]:
    out = []
    for start, end in union(items):
        used = min(amount, end - start)
        amount -= used
        if start + used < end:
            out.append((start + used, end))
    return out
