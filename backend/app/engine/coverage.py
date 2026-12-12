from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from .intervals import Interval, intersect, union
from .terms import SlaTerms, Window, parse_clock

DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def local_to_utc(day: date, clock: str, tz: ZoneInfo) -> datetime:
    at = parse_clock(clock)
    if at is None:
        day, at = day + timedelta(days=1), parse_clock("00:00")
    return datetime.combine(day, at, tzinfo=tz).astimezone(UTC)


def month_bounds(year: int, month: int, timezone: str) -> Interval:
    tz = ZoneInfo(timezone)
    first = date(year, month, 1)
    after = date(year + month // 12, month % 12 + 1, 1)
    return local_to_utc(first, "00:00", tz), local_to_utc(after, "00:00", tz)


def coverage_intervals(terms: SlaTerms, window: Interval) -> list[Interval]:
    tz = ZoneInfo(terms.timezone)
    day = window[0].astimezone(tz).date()
    last = window[1].astimezone(tz).date()
    holidays = set(terms.coverage.holidays)
    all_day = [Window(start="00:00", end="24:00")]
    out: list[Interval] = []
    while day <= last:
        if day not in holidays:
            windows = all_day if terms.coverage.mode == "24x7" else terms.coverage.weekly.get(DAYS[day.weekday()], [])
            out += [(local_to_utc(day, w.start, tz), local_to_utc(day, w.end, tz)) for w in windows]
        day += timedelta(days=1)
    return intersect(union(out), [window])
