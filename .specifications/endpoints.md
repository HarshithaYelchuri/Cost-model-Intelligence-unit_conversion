# API Endpoints & Routes
*Version: 2026-05-05 | Initial Generation*

## 1. Backend APIs (FastAPI)
All routes prefixed with `/api/v1` (assumed based on standard patterns). (Confidence: High)

* **Auth**: `/auth/login`, `/auth/register` (Confidence: High)
* **Users**: `/users/*` (CRUD operations for users) (Confidence: High)
* **Vendors**: `/vendors/*` (CRUD operations for vendors) (Confidence: High)
* **Contracts**: `/contracts/*` (Upload, list, retrieve, PDF generation, HITL review) (Confidence: High)
* **Contracts (Azure)**: `/contracts-azure/*` (Azure Doc Intel specific extraction endpoints) (Confidence: High)
* **Products**: `/products/*` (CRUD) (Confidence: High)
* **Ingredients**: `/ingredients/*` (CRUD) (Confidence: High)
* **Cost Models**: `/cost-models/*` (Upload, parse, validate) (Confidence: High)
* **Validation**: `/validation/*`, `/cost-model-validation/*` (Execute business logic checks) (Confidence: High)
* **Manufacturing/Ingredient Lines**: `/manufacturing-lines/*`, `/ingredient-lines/*` (Sub-resource management) (Confidence: High)
* **Analytics & Dashboard**: `/analytics/*`, `/dashboard/*` (Aggregate metrics and charts) (Confidence: High)
* **System & Search**: `/system/health`, `/search/*` (Global search, system monitoring) (Confidence: High)
* **Connectors**: `/connectors/*` (External integrations) (Confidence: High)

## 2. Frontend Routes (React Router)
(Confidence: High)

* `/login`, `/register` (Public)
* `/` (Dashboard)
* `/vendors`, `/vendors/new`, `/vendors/:id`, `/vendors/:id/edit`
* `/contracts`, `/contracts/upload`, `/contracts/:id`, `/contracts/:id/pdf`, `/contracts/:id/review`, `/contracts/:id/clauses`
* `/ingredients`, `/ingredients/new`, `/ingredients/:id`
* `/products`, `/products/new`, `/products/:id`
* `/cost-models`, `/cost-models/upload`, `/cost-models/:id`
* `/validation`, `/validation/:id`
* `/analytics`, `/agents`, `/connectors`, `/system`, `/settings`

## 3. External Integrations
* **Azure Document Intelligence**: API integration for contract parsing. (Confidence: High)
* **Azure Blob Storage**: Cloud storage for uploaded contracts and cost model files. (Confidence: High)
* **OpenAI API**: Integration via Langchain/Langgraph for LLM-based text extraction and analysis. (Confidence: High)
