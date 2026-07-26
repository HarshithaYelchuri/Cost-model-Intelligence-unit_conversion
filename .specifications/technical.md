# Technical Architecture
*Version: 2026-05-05 | Initial Generation*

## 1. Tech Stack
| Component | Technology | Confidence |
| :--- | :--- | :--- |
| **Frontend** | React 18, Vite, Tailwind CSS 4, Radix UI, Framer Motion, Recharts | High |
| **Backend** | FastAPI (Python 3.11+), Pydantic | High |
| **Database** | PostgreSQL (asyncpg), SQLAlchemy 2.0, Alembic | High |
| **AI/ML Layer** | Azure Document Intelligence, OpenAI, Langchain, Langgraph | High |
| **File Storage** | Azure Blob Storage | High |
| **Testing** | Pytest, coverage | High |

## 2. Architecture Pattern
* **Client-Server REST API**: React SPA communicating with a FastAPI backend. (Confidence: High)
* **Agentic Workflow**: Backend utilizes Langgraph for complex, stateful document ingestion pipelines. (Confidence: High)

## 3. Data Layer
* **ORM**: SQLAlchemy declarative base models (`app/models`). (Confidence: High)
* **Migrations**: Managed via Alembic (`alembic/`). (Confidence: High)
* **Core Entities**: Users, Vendors, Contracts, Products, Ingredients, CostModels, ActivityLogs. (Confidence: High)

## 4. Common Utilities & Shared Patterns
* **Frontend**: Custom hooks, context providers, and shared UI components (`src/components`, `src/hooks`). (Confidence: Medium)
* **Backend**: Pagination wrappers, exception handlers, centralized logging (`loguru`), and dependency injection (db sessions, current user). (Confidence: High)

## 5. Security & Auth
* **Authentication**: JWT-based authentication using `python-jose` and password hashing with `passlib[bcrypt]`. (Confidence: High)
* **Authorization**: Role-based access validation enforced at the endpoint/router level. (Confidence: High)
* **CORS**: Configured in FastAPI middleware. (Confidence: High)

## 6. Infrastructure (CI/CD, Docker, Cloud)
* **CI/CD**: GitHub Actions (`.github/workflows/ci-dev.yml`) running secret scans (TruffleHog), Ruff linting, Mypy type-checking, and Pytest coverage. (Confidence: High)
* **Docker**: Assuming containerized deployment for production, though Dockerfile is not immediately present in root. [TODO: Human Input] Confirm Docker/Kubernetes usage. (Confidence: Low)
* **Cloud**: Deep integration with Azure (Blob Storage, Document Intelligence, potentially Identity). (Confidence: High)
