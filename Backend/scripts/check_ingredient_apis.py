"""
Ingredient API checks mapped to Frontend ingredient management screens.

Covers the same HTTP calls the React app uses:

  IngredientListPage
    - GET /ingredients/summary          — tab badge counts
    - GET /ingredients                  — Master Ingredients table
    - GET /ingredients/vendor-sources/all — multi-vendor +N badges
    - GET /ingredients/contract-extracted — Contract Extracted tab
    - GET /ingredients/unmapped         — Unmapped Ingredients tab

  IngredientDetailPage
    - GET /ingredients/{id}             — core row (fallback)
    - GET /ingredients/{id}/detail      — aggregates, tab counts, price trend
    - GET /ingredients/{id}/vendor-sources
    - GET /ingredients/{id}/product-usages
    - GET /ingredients/{id}/price-history (optional audit)

  IngredientFormPage
    - POST /ingredients                 — Add Ingredient
    - PATCH /ingredients/{id}           — Edit Ingredient

Database sample data (--seed)
  - If there are no ingredients: runs scripts.seed_data (full demo + ingredient UI fixtures).
  - If ingredients already exist: runs scripts.ingredient_demo_fixtures (idempotent):
    unmapped rows, contract-extracted (all statuses), third vendor on VAN-001, price history.

Prerequisites
  - PostgreSQL reachable per app .env (DATABASE_URL)
  - For HTTP checks: FastAPI server running (e.g. uvicorn app.main:app)

Ingredient routes are unauthenticated; no login required.

Usage
  cd Backend
  # Load sample data only, then exit:
  python -m scripts.check_ingredient_apis --seed-only

  # Load sample data (if needed) and run HTTP smoke tests:
  python -m scripts.check_ingredient_apis --seed

  # HTTP checks only (expects DB already populated):
  python -m scripts.check_ingredient_apis

Environment (optional)
  INGREDIENT_CHECK_BASE_URL   default http://127.0.0.1:8000/api

Flags
  --base-url URL
  --token JWT   optional Bearer token if you re-enable auth elsewhere
  --read-only   skip POST/PATCH/DELETE smoke test
  --seed        ensure DB has demo data, then run HTTP checks
  --seed-only   ensure DB has demo data, then exit (no HTTP)
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
import time
from typing import Any

import httpx

from scripts.ingredient_demo_fixtures import ensure_ingredient_demo_data


async def prepare_database_for_ingredient_checks() -> None:
    """Create tables, full seed if empty, then idempotent UI fixtures."""
    import app.models  # noqa: F401 — register all tables on Base before create_all

    from sqlalchemy import func, select

    from app.database import AsyncSessionLocal, engine, Base
    from app.models.ingredient import Ingredient

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        n_ing = await db.scalar(select(func.count()).select_from(Ingredient))

    if n_ing == 0:
        print("\n[Database] No ingredients found — running full seed (scripts.seed_data)…")
        try:
            from scripts.seed_data import seed

            await seed()
        except Exception as e:
            print(f"  FAIL Full seed failed: {e}", file=sys.stderr)
            print(
                "  Hint: use an empty database or drop conflicting rows; "
                "see scripts/seed_data.py docstring.",
                file=sys.stderr,
            )
            raise SystemExit(1) from e
        print("  OK  Full seed completed.")
    else:
        print(f"\n[Database] Found {n_ing} ingredient(s) — skipping full seed.")

    print("[Database] Ensuring ingredient demo fixtures (tabs, multi-vendor, price history)…")
    from app.database import AsyncSessionLocal

    async with AsyncSessionLocal() as db:
        await ensure_ingredient_demo_data(db)
        await db.commit()
    print("  OK  Ingredient demo fixtures ready.")


def _ok(msg: str) -> None:
    print(f"  OK  {msg}")


def _fail(msg: str) -> None:
    print(f"  FAIL {msg}", file=sys.stderr)


def _get_json(client: httpx.Client, path: str, headers: dict[str, str]) -> tuple[int, Any]:
    r = client.get(path, headers=headers)
    try:
        data = r.json() if r.content else None
    except Exception:
        data = None
    return r.status_code, data


def _post_json(
    client: httpx.Client, path: str, headers: dict[str, str], body: dict | None = None
) -> tuple[int, Any]:
    r = client.post(path, headers=headers, json=body or {})
    try:
        data = r.json() if r.content else None
    except Exception:
        data = None
    return r.status_code, data


def _patch_json(
    client: httpx.Client, path: str, headers: dict[str, str], body: dict
) -> tuple[int, Any]:
    r = client.patch(path, headers=headers, json=body)
    try:
        data = r.json() if r.content else None
    except Exception:
        data = None
    return r.status_code, data


def _delete(client: httpx.Client, path: str, headers: dict[str, str]) -> int:
    return client.delete(path, headers=headers).status_code


def run_http_checks(args: argparse.Namespace) -> int:
    base = args.base_url.rstrip("/")
    print(f"\nBase URL: {base}")

    errors = 0
    h: dict[str, str] = {"Content-Type": "application/json"}
    if args.token:
        h["Authorization"] = f"Bearer {args.token}"

    with httpx.Client(timeout=30.0) as client:
        print("\n[IngredientListPage]")

        code, summary = _get_json(client, f"{base}/ingredients/summary", h)
        if code == 200 and isinstance(summary, dict) and "master_ingredient_count" in summary:
            _ok(f"GET /ingredients/summary (master={summary.get('master_ingredient_count')})")
        else:
            _fail(f"GET /ingredients/summary -> {code} {summary}")
            errors += 1

        code, page = _get_json(client, f"{base}/ingredients?page=1&page_size=10", h)
        if code == 200 and isinstance(page, dict) and "items" in page:
            _ok(f"GET /ingredients (items={len(page.get('items') or [])})")
        else:
            _fail(f"GET /ingredients -> {code} {page}")
            errors += 1

        code, all_vs = _get_json(client, f"{base}/ingredients/vendor-sources/all", h)
        if code == 200 and isinstance(all_vs, list):
            _ok(f"GET /ingredients/vendor-sources/all (rows={len(all_vs)})")
        else:
            _fail(f"GET /ingredients/vendor-sources/all -> {code}")
            errors += 1

        code, ext = _get_json(client, f"{base}/ingredients/contract-extracted?page=1&page_size=20", h)
        if code == 200 and isinstance(ext, dict) and "items" in ext:
            _ok(f"GET /ingredients/contract-extracted (items={len(ext.get('items') or [])})")
        else:
            _fail(f"GET /ingredients/contract-extracted -> {code} {ext}")
            errors += 1

        code, unmapped = _get_json(client, f"{base}/ingredients/unmapped", h)
        if code == 200 and isinstance(unmapped, list):
            _ok(f"GET /ingredients/unmapped (rows={len(unmapped)})")
        else:
            _fail(f"GET /ingredients/unmapped -> {code}")
            errors += 1

        first_id: str | None = None
        if isinstance(page, dict) and page.get("items"):
            row = page["items"][0]
            if isinstance(row, dict) and row.get("id"):
                first_id = str(row["id"])

        print("\n[IngredientDetailPage]")
        if not first_id:
            print("  SKIP detail routes (no ingredients in list)")
        else:
            code, ing = _get_json(client, f"{base}/ingredients/{first_id}", h)
            if code == 200 and isinstance(ing, dict) and ing.get("id"):
                _ok(f"GET /ingredients/{{id}} id={first_id[:8]}…")
            else:
                _fail(f"GET /ingredients/{{id}} -> {code}")
                errors += 1

            code, detail = _get_json(client, f"{base}/ingredients/{first_id}/detail", h)
            if code == 200 and isinstance(detail, dict) and "ingredient" in detail and "tab_counts" in detail:
                _ok("GET /ingredients/{id}/detail (ingredient + tab_counts + sourcing + price_trend)")
            else:
                _fail(f"GET /ingredients/{{id}}/detail -> {code} {detail}")
                errors += 1

            code, vs = _get_json(client, f"{base}/ingredients/{first_id}/vendor-sources", h)
            if code == 200 and isinstance(vs, list):
                _ok(f"GET /ingredients/{{id}}/vendor-sources (rows={len(vs)})")
            else:
                _fail(f"GET /ingredients/{{id}}/vendor-sources -> {code}")
                errors += 1

            code, pu = _get_json(client, f"{base}/ingredients/{first_id}/product-usages", h)
            if code == 200 and isinstance(pu, list):
                _ok(f"GET /ingredients/{{id}}/product-usages (rows={len(pu)})")
            else:
                _fail(f"GET /ingredients/{{id}}/product-usages -> {code}")
                errors += 1

            code, ph = _get_json(client, f"{base}/ingredients/{first_id}/price-history", h)
            if code == 200 and isinstance(ph, list):
                _ok(f"GET /ingredients/{{id}}/price-history (rows={len(ph)})")
            else:
                _fail(f"GET /ingredients/{{id}}/price-history -> {code}")
                errors += 1

        print("\n[IngredientFormPage]")
        if args.read_only:
            print("  SKIP POST/PATCH/DELETE (--read-only)")
        else:
            suffix = str(int(time.time()))
            code, created = _post_json(
                client,
                f"{base}/ingredients",
                h,
                {
                    "code": f"API-CHECK-{suffix}",
                    "name": f"API Check Ingredient {suffix}",
                    "category": "Uncategorized",
                    "unit": "kg",
                    "current_price": 1.23,
                    "status": "Available",
                },
            )
            if code != 201 or not isinstance(created, dict) or not created.get("id"):
                _fail(f"POST /ingredients -> {code} {created}")
                errors += 1
            else:
                new_id = str(created["id"])
                _ok(f"POST /ingredients (id={new_id[:8]}…)")

                code, patched = _patch_json(
                    client,
                    f"{base}/ingredients/{new_id}",
                    h,
                    {"name": f"API Check Updated {suffix}", "current_price": 2.5},
                )
                if code == 200 and isinstance(patched, dict):
                    _ok("PATCH /ingredients/{id}")
                else:
                    _fail(f"PATCH /ingredients/{{id}} -> {code} {patched}")
                    errors += 1

                dc = _delete(client, f"{base}/ingredients/{new_id}", h)
                if dc == 200:
                    _ok("DELETE /ingredients/{id}")
                else:
                    _fail(f"DELETE /ingredients/{{id}} -> {dc}")
                    errors += 1

    print()
    if errors:
        print(f"Finished with {errors} error(s).")
        return 1
    print("All checks passed.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Load ingredient demo DB data and/or smoke-test ingredient APIs (Frontend parity)"
    )
    parser.add_argument(
        "--base-url",
        default=os.environ.get("INGREDIENT_CHECK_BASE_URL", "http://127.0.0.1:8000/api"),
        help="API root (must match API_V1_PREFIX), e.g. http://127.0.0.1:8000/api",
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("INGREDIENT_CHECK_TOKEN"),
        help="Optional Bearer JWT if your deployment still protects these routes",
    )
    parser.add_argument("--read-only", action="store_true", help="Do not create/patch/delete test ingredient")
    parser.add_argument(
        "--seed",
        action="store_true",
        help="Ensure DB tables + full seed (if empty) + UI fixtures, then run HTTP checks",
    )
    parser.add_argument(
        "--seed-only",
        action="store_true",
        help="Only prepare database (--seed logic); do not call HTTP API",
    )
    args = parser.parse_args()

    if args.seed_only:
        args.seed = True

    if args.seed:
        asyncio.run(prepare_database_for_ingredient_checks())
        if args.seed_only:
            print("\nDone (--seed-only). Start the API and open the Frontend ingredients screens.")
            return 0

    return run_http_checks(args)


if __name__ == "__main__":
    raise SystemExit(main())
