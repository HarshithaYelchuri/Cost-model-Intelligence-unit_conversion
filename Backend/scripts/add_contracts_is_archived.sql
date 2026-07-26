-- Run against your app database after deploying the Contract model change.
-- PostgreSQL: adds is_archived with default false and index.

ALTER TABLE contracts
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS ix_contracts_is_archived ON contracts (is_archived);
