"""DB column ``ingredients.price_change`` is NUMERIC(5, 2) → |value| ≤ 999.99."""

PRICE_CHANGE_PCT_MAX = 999.99


def clamp_ingredient_price_change_pct(pct: float | None) -> float | None:
    """Clamp percent change so ORM flush never raises numeric overflow on ``price_change``."""
    if pct is None:
        return None
    try:
        x = float(pct)
    except (TypeError, ValueError):
        return None
    if x != x:  # NaN
        return None
    return max(-PRICE_CHANGE_PCT_MAX, min(PRICE_CHANGE_PCT_MAX, round(x, 2)))
