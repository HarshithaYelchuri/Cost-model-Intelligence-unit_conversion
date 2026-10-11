import app.langchain_compat  # noqa: F401 — before LangGraph / langchain_core callback paths load

from app.config import settings
from app.core.logging_config import setup_logging, get_logger

setup_logging(settings)

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import engine, Base
import app.models  # noqa: F401 — register all models on Base before create_all
from app.api.routes.router import api_router
from app.middleware.request_logging import RequestLoggingMiddleware

log = get_logger(__name__)


@asynccontextmanager
#defines what happens when the application starts and shuts down
async def lifespan(app: FastAPI):
    log.info("Application startup: creating tables (dev); APP=%s DEBUG=%s", settings.APP_NAME, settings.DEBUG)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all, checkfirst=True)
    log.info("Application startup complete")
    yield
    log.info("Application shutdown: disposing engine")
    await engine.dispose()


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Contract Validation & Cost Model Automation Platform API",
    lifespan=lifespan,
)

app.add_middleware(RequestLoggingMiddleware)

# In DEBUG, allow any localhost / 127.0.0.1 origin (any port) so preflight never 400s
# when the UI is opened as http://127.0.0.1:5173 vs http://localhost:5173.
_cors = {
    "allow_origins": settings.CORS_ORIGINS,
    "allow_credentials": True,
    "allow_methods": ["*"],
    "allow_headers": ["*"],
}
if settings.DEBUG:
    _cors["allow_origin_regex"] = r"https?://(localhost|127\.0\.0\.1)(:\d+)?"
app.add_middleware(CORSMiddleware, **_cors)

app.include_router(api_router, prefix=settings.API_V1_PREFIX)


@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "healthy", "version": settings.APP_VERSION}
