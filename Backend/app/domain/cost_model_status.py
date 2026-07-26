"""Cost model lifecycle status: dual-read mapping between legacy DB strings and canonical values."""

from __future__ import annotations

# Canonical statuses (new pipeline)
CM_UPLOADED = "UPLOADED"
CM_EXTRACTED = "EXTRACTED"
CM_VALIDATED = "VALIDATED"
# After validation with any flagged/unmatched lines (awaiting line review / fix)
CM_PENDING = "PENDING"
# Legacy stored value — normalize reads to CM_PENDING
CM_PENDING_REVIEW = "PENDING_REVIEW"
CM_APPROVED = "APPROVED"

# Legacy (still valid in DB during transition)
CM_LEGACY_DRAFT = "Draft"
CM_LEGACY_PENDING_VALIDATION = "Pending Validation"
CM_LEGACY_VALIDATED = "Validated"
CM_LEGACY_REJECTED = "Rejected"
CM_LEGACY_APPROVED = "Approved"

_ALL_CANONICAL = frozenset(
    {
        CM_UPLOADED,
        CM_EXTRACTED,
        CM_VALIDATED,
        CM_PENDING,
        CM_APPROVED,
        CM_LEGACY_REJECTED,
    }
)

_LEGACY_TO_CANONICAL = {
    CM_LEGACY_DRAFT: CM_EXTRACTED,
    CM_LEGACY_PENDING_VALIDATION: CM_PENDING,
    CM_LEGACY_VALIDATED: CM_VALIDATED,
    CM_LEGACY_APPROVED: CM_APPROVED,
    CM_LEGACY_REJECTED: CM_LEGACY_REJECTED,
}


def normalize_cost_model_status(raw: str | None) -> str:
    """Map legacy status strings to canonical values for business logic."""
    if raw is None or not str(raw).strip():
        return CM_UPLOADED
    s = str(raw).strip()
    if s == CM_PENDING_REVIEW:
        return CM_PENDING
    if s in _ALL_CANONICAL:
        return s
    return _LEGACY_TO_CANONICAL.get(s, s)


def expand_status_filter(status: str) -> list[str]:
    """ORM filter: match canonical filter against both new and legacy DB values."""
    s = str(status).strip()
    pairs = [
        (CM_VALIDATED, [CM_VALIDATED, CM_LEGACY_VALIDATED]),
        (CM_APPROVED, [CM_APPROVED, CM_LEGACY_APPROVED]),
        (
            CM_PENDING,
            [CM_PENDING, CM_PENDING_REVIEW, CM_LEGACY_PENDING_VALIDATION],
        ),
        (CM_EXTRACTED, [CM_EXTRACTED, CM_LEGACY_DRAFT]),
        (CM_UPLOADED, [CM_UPLOADED]),
    ]
    for canon, variants in pairs:
        if s == canon or s in variants:
            return variants
    if s == CM_LEGACY_DRAFT:
        return [CM_LEGACY_DRAFT, CM_EXTRACTED, CM_UPLOADED]
    return [s]


def coalesce_write_status(status: str | None) -> str | None:
    """Accept legacy input on PATCH/create and store canonical where we control writes."""
    if status is None:
        return None
    s = str(status).strip()
    reverse = {
        CM_LEGACY_VALIDATED: CM_VALIDATED,
        CM_LEGACY_APPROVED: CM_APPROVED,
        CM_LEGACY_PENDING_VALIDATION: CM_PENDING,
        CM_LEGACY_DRAFT: CM_EXTRACTED,
        CM_PENDING_REVIEW: CM_PENDING,
        "Validated": CM_VALIDATED,
        "Approved": CM_APPROVED,
        "Pending Validation": CM_PENDING,
        "Draft": CM_EXTRACTED,
    }
    return reverse.get(s, s)
