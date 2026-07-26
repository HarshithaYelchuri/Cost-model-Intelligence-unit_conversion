# Cost Model Platform — Backend

FastAPI backend for the Contract Validation & Cost Model Automation Platform.

## Setup

```bash
cd Backend
python -m venv venv
venv\Scripts\activate        # Windows
pip install -r requirements.txt
```

## Environment

Copy `.env.example` to `.env` and update values:
```bash
cp .env.example .env
```

## Database

```bash
# Create PostgreSQL database
createdb cost_model_db

# Run migrations
alembic upgrade head
```

### If you see `column contracts.is_archived does not exist`

The ORM expects `contracts.is_archived` (Alembic revision `20260324_arch`). Apply migrations:

```bash
cd Backend
alembic upgrade head
```

If you already added the column manually, mark the revision so Alembic does not fail:

```bash
alembic stamp 20260324_arch
```

Fallback (no Alembic): `python scripts/migrate_add_is_archived.py` or `scripts/add_contracts_is_archived.sql`.

## Run

```bash
uvicorn app.main:app --reload --port 8000
```

API docs at: `http://localhost:8000/docs`

## Project Structure

```
Backend/
├── app/
│   ├── main.py              # App entry point
│   ├── config.py            # Settings
│   ├── database.py          # DB session
│   ├── models/              # SQLAlchemy ORM models
│   ├── schemas/             # Pydantic request/response DTOs
│   ├── api/v1/              # API route handlers
│   ├── services/            # Business logic layer
│   └── core/                # Security, exceptions, pagination
├── alembic/                 # DB migrations
├── uploads/                 # File uploads (gitignored)
├── tests/                   # Test suite
├── requirements.txt
└── .env
```
