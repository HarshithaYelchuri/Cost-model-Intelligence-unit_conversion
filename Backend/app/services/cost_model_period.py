"""Derive cost model ``period`` from contract dates or parent model period (+1 month)."""

from __future__ import annotations

import re
from datetime import date
from datetime import datetime

from typing import Optional

_MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]


def period_label_from_date(date):
    return date.strftime("%b-%Y")


def add_one_month_to_period(period: str):
    try:
        dt = datetime.strptime(period, "%b-%Y")
        month = dt.month + 1
        year = dt.year

        if month > 12:
            month = 1
            year += 1

        return datetime(year, month, 1).strftime("%b-%Y")
    except:
        return None


def period_sort_key(period: Optional[str]) -> tuple[int, int]:
    """Sort key matching frontend ``year * 100 + month`` ordering (ascending timeline)."""
    if not period or not str(period).strip():
        return (0, 0)
    try:
        dt = datetime.strptime(str(period).strip(), "%b-%Y")
        return (dt.year, dt.month)
    except ValueError:
        return (0, 0)

def resolve_period_no_parent(*, contract_start_date: date, explicit_period: Optional[str]) -> str:
    """First cost model in a chain: optional override, else month-year from contract ``start_date``."""
    if explicit_period and str(explicit_period).strip():
        return str(explicit_period).strip()
    return period_label_from_date(contract_start_date)


def canonical_period_mon_yyyy(period: Optional[str]) -> Optional[str]:
    """Normalize any UI / extract / manual label to ``Mon-YYYY`` (e.g. ``Mar-2026``).

    Aligns BOM / IVS / ``previous_prices_by_period`` keys so ``March 2026``, ``Mar-2026``, ``2026-03``
    do not create duplicate buckets.
    """
    if not period or not str(period).strip():
        return None
    raw = str(period).strip().replace("–", "-")
    iso = re.fullmatch(r"(\d{4})\s*-\s*(\d{1,2})", raw.replace(" ", ""))
    if iso:
        y, mo = int(iso.group(1)), int(iso.group(2))
        if 1 <= mo <= 12:
            try:
                return date(y, mo, 1).strftime("%b-%Y")
            except ValueError:
                pass
    low = raw.lower()
    for i, full in enumerate(_MONTHS, start=1):
        if low.startswith(full.lower()):
            tail = raw[len(full) :].strip().lstrip("-").strip()
            ym = re.search(r"(19\d{2}|20\d{2})", tail)
            if ym:
                try:
                    return date(int(ym.group(1)), i, 1).strftime("%b-%Y")
                except ValueError:
                    pass
            break
    hyphen = re.sub(r"\s+", "-", raw)
    try:
        return datetime.strptime(hyphen, "%b-%Y").strftime("%b-%Y")
    except ValueError:
        return raw


def rekey_previous_prices_by_period(raw: Optional[dict]) -> dict[str, float]:
    """Return a copy of period→price with keys normalized to ``canonical_period_mon_yyyy``."""
    out: dict[str, float] = {}
    if not raw:
        return out
    for k, v in raw.items():
        ck = canonical_period_mon_yyyy(str(k)) or str(k).strip()
        try:
            out[ck] = round(float(v), 4)
        except (TypeError, ValueError):
            continue
    return out


def prior_month_mon_yyyy(mon_yyyy: str) -> Optional[str]:
    """Calendar month before ``mon_yyyy`` (``%b-%Y``), e.g. ``Feb-2026`` → ``Jan-2026``."""
    try:
        dt = datetime.strptime(str(mon_yyyy).strip(), "%b-%Y")
    except ValueError:
        return None
    y, m = dt.year, dt.month
    if m == 1:
        return datetime(y - 1, 12, 1).strftime("%b-%Y")
    return datetime(y, m - 1, 1).strftime("%b-%Y")
