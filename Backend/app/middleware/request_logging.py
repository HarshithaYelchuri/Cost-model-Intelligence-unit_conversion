"""HTTP request/response logging middleware."""

import logging
import time

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

log = logging.getLogger("app.http")


class RequestLoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        start = time.perf_counter()
        path = request.url.path
        method = request.method
        try:
            response = await call_next(request)
        except Exception:
            elapsed_ms = (time.perf_counter() - start) * 1000
            log.exception("%s %s failed after %.1fms", method, path, elapsed_ms)
            raise
        elapsed_ms = (time.perf_counter() - start) * 1000
        log.info("%s %s -> %s (%.1fms)", method, path, response.status_code, elapsed_ms)
        return response
