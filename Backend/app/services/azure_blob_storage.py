"""
Azure Blob Storage for contract documents.

Clients are created lazily on first use so the API starts without Azure credentials.
"""
from __future__ import annotations

import re
import threading
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import BinaryIO
from urllib.parse import unquote, urlparse
from uuid import UUID

from azure.core.exceptions import ResourceNotFoundError
from azure.storage.blob import BlobSasPermissions, BlobServiceClient, ContentSettings, generate_blob_sas

from app.config import settings


def parse_azure_blob_https_url(url: str) -> tuple[str, str, str]:
    """
    Parse a blob URL into (storage_account_name, container_name, blob_name).

    ``blob_name`` is the full path inside the container (may contain '/').
    """
    p = urlparse((url or "").strip())
    if p.scheme.lower() != "https":
        raise ValueError("Blob URL must use https")
    host = (p.netloc or "").lower()
    if ".blob.core.windows.net" not in host:
        raise ValueError("Not an Azure Blob Storage URL")
    account = host.split(".")[0]
    path = unquote((p.path or "").lstrip("/"))
    if "/" not in path:
        raise ValueError("Blob URL path must be container/blob")
    container_name, blob_name = path.split("/", 1)
    if not container_name or not blob_name:
        raise ValueError("Invalid blob URL path")
    return account, container_name, blob_name


class AzureBlobNotConfiguredError(RuntimeError):
    def __init__(self) -> None:
        super().__init__(
            "Azure Blob Storage is not configured. Set AZURE_STORAGE_CONNECTION_STRING in the environment."
        )


class AzureBlobStorageService:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._blob_service_client: BlobServiceClient | None = None

    @property
    def connection_string(self) -> str | None:
        cs = settings.AZURE_STORAGE_CONNECTION_STRING
        return cs.strip() if cs else None

    @property
    def container_name(self) -> str:
        return settings.azure_storage_container or "contracts"

    def is_configured(self) -> bool:
        return bool(self.connection_string)

    def _get_client(self) -> BlobServiceClient:
        cs = self.connection_string
        if not cs:
            raise AzureBlobNotConfiguredError()
        with self._lock:
            if self._blob_service_client is None:
                self._blob_service_client = BlobServiceClient.from_connection_string(cs)
                self._ensure_container_exists()
            return self._blob_service_client

    def _ensure_container_exists(self) -> None:
        assert self._blob_service_client is not None
        try:
            container_client = self._blob_service_client.get_container_client(self.container_name)
            container_client.get_container_properties()
        except ResourceNotFoundError:
            self._blob_service_client.create_container(self.container_name)

    def upload_contract(
        self,
        contract_id: UUID,
        file_content: BinaryIO,
        filename: str,
        content_type: str = "application/pdf",
    ) -> str:
        client = self._get_client()
        blob_name = f"contracts/{contract_id}/{filename}"
        blob_client = client.get_blob_client(container=self.container_name, blob=blob_name)
        raw = file_content.read() if hasattr(file_content, "read") else file_content
        body = raw if isinstance(raw, (bytes, bytearray)) else bytes(raw or b"")
        blob_client.upload_blob(
            BytesIO(body),
            overwrite=True,
            content_settings=ContentSettings(content_type=content_type),
        )
        return blob_client.url

    def get_contract_url(self, contract_id: UUID, filename: str) -> str:
        client = self._get_client()
        blob_name = f"contracts/{contract_id}/{filename}"
        blob_client = client.get_blob_client(container=self.container_name, blob=blob_name)
        return blob_client.url

    def get_contract_sas_url(
        self,
        contract_id: UUID,
        filename: str,
        expiry_hours: int = 24,
    ) -> str:
        client = self._get_client()
        blob_name = f"contracts/{contract_id}/{filename}"
        cred = client.credential
        if cred is None or not hasattr(cred, "account_key") or cred.account_key is None:
            raise RuntimeError("SAS URL generation requires account key in connection string")
        sas_token = generate_blob_sas(
            account_name=client.account_name,
            container_name=self.container_name,
            blob_name=blob_name,
            account_key=cred.account_key,
            permission=BlobSasPermissions(read=True),
            expiry=datetime.now(timezone.utc) + timedelta(hours=expiry_hours),
        )
        blob_client = client.get_blob_client(container=self.container_name, blob=blob_name)
        return f"{blob_client.url}?{sas_token}"

    def get_read_sas_url_for_stored_blob_url(
        self,
        blob_https_url: str,
        expiry_hours: int = 24,
    ) -> str:
        """
        Build a read-only SAS URL using the container and blob path from the stored blob URL.

        This avoids BlobNotFound when ``AZURE_STORAGE_CONTAINER_NAME`` was changed after upload
        or when the filename was parsed incorrectly from an encoded URL.
        """
        client = self._get_client()
        url_account, container, blob_name = parse_azure_blob_https_url(blob_https_url)
        conn_account = (client.account_name or "").lower()
        if url_account.lower() != conn_account:
            raise RuntimeError(
                f"Blob URL storage account '{url_account}' does not match the connection string "
                f"account '{client.account_name}'. Use the same storage account that uploaded the file."
            )
        cred = client.credential
        if cred is None or not hasattr(cred, "account_key") or cred.account_key is None:
            raise RuntimeError("SAS URL generation requires account key in connection string")
        sas_token = generate_blob_sas(
            account_name=client.account_name,
            container_name=container,
            blob_name=blob_name,
            account_key=cred.account_key,
            permission=BlobSasPermissions(read=True),
            expiry=datetime.now(timezone.utc) + timedelta(hours=expiry_hours),
        )
        blob_client = client.get_blob_client(container=container, blob=blob_name)
        return f"{blob_client.url}?{sas_token}"

    def download_contract(self, contract_id: UUID, filename: str) -> bytes:
        client = self._get_client()
        blob_name = f"contracts/{contract_id}/{filename}"
        blob_client = client.get_blob_client(container=self.container_name, blob=blob_name)
        return blob_client.download_blob().readall()

    def download_blob_from_stored_url(self, blob_https_url: str) -> bytes:
        """Download bytes using the exact container/blob path from a stored HTTPS blob URL."""
        client = self._get_client()
        url_account, container, blob_name = parse_azure_blob_https_url(blob_https_url)
        if url_account.lower() != (client.account_name or "").lower():
            raise RuntimeError(
                f"Blob URL account '{url_account}' does not match connection string account "
                f"'{client.account_name}'"
            )
        blob_client = client.get_blob_client(container=container, blob=blob_name)
        return blob_client.download_blob().readall()

    def delete_contract(self, contract_id: UUID, filename: str) -> bool:
        try:
            client = self._get_client()
        except AzureBlobNotConfiguredError:
            return False
        blob_name = f"contracts/{contract_id}/{filename}"
        blob_client = client.get_blob_client(container=self.container_name, blob=blob_name)
        try:
            blob_client.delete_blob()
            return True
        except ResourceNotFoundError:
            return False

    def list_contract_documents(self, contract_id: UUID) -> list[str]:
        client = self._get_client()
        prefix = f"contracts/{contract_id}/"
        container_client = client.get_container_client(self.container_name)
        blobs = container_client.list_blobs(name_starts_with=prefix)
        return [blob.name.split("/")[-1] for blob in blobs]

    @staticmethod
    def _safe_filename(filename: str) -> str:
        base = (filename or "upload").replace("\\", "/").split("/")[-1]
        base = re.sub(r"[^a-zA-Z0-9._-]+", "_", base).strip("._") or "upload"
        return base[:180]

    def upload_cost_model(
        self,
        cost_model_id: UUID,
        file_content: bytes,
        filename: str,
        content_type: str | None = None,
    ) -> tuple[str, str]:
        """
        Upload a cost model workbook. Returns (blob_name, blob_https_url without SAS).
        """
        client = self._get_client()
        safe = self._safe_filename(filename)
        blob_name = f"cost-models/{cost_model_id}/{safe}"
        blob_client = client.get_blob_client(container=self.container_name, blob=blob_name)
        ct = content_type or "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        if safe.lower().endswith(".csv"):
            ct = content_type or "text/csv"
        blob_client.upload_blob(
            BytesIO(file_content),
            overwrite=True,
            content_settings=ContentSettings(content_type=ct),
        )
        return blob_name, blob_client.url

    def download_blob_by_name(self, blob_name: str) -> bytes:
        client = self._get_client()
        blob_client = client.get_blob_client(container=self.container_name, blob=blob_name)
        return blob_client.download_blob().readall()


azure_blob_service = AzureBlobStorageService()
