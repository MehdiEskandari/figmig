from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any


COMPATIBILITY_CHECK_VERSION = 1
CURRENT_CONVERSION_CONTRACT_VERSION = 1
ALIAS_TYPES = frozenset({"ALIAS", "VARIABLE_ALIAS"})
CURRENT_CONVERSION_CAPABILITIES = (
    "variable-alias-asset-ref-v1",
)


def _positive_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    try:
        result = int(value)
    except (TypeError, ValueError):
        return None
    return result if result > 0 else None


def _non_empty_string(value: Any) -> str:
    return str(value).strip() if value is not None else ""


def _missing_alias_target_count(value: Any) -> int:
    if isinstance(value, list):
        return sum(_missing_alias_target_count(item) for item in value)
    if not isinstance(value, dict):
        return 0

    alias_type = _non_empty_string(value.get("type")).upper()
    missing_here = int(
        alias_type in ALIAS_TYPES
        and not _non_empty_string(value.get("aliasId"))
        and not _non_empty_string(value.get("id"))
    )
    return missing_here + sum(
        _missing_alias_target_count(item)
        for item in value.values()
    )


def _source_version(path: Path) -> str:
    digest = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    return f"sha256:{digest}"


def build_conversion_provenance(
    *,
    converter_path: Path,
    parser_path: Path,
) -> dict[str, Any]:
    return {
        "contractVersion": CURRENT_CONVERSION_CONTRACT_VERSION,
        "converterName": "apps.converter_app.pipeline",
        "converterVersion": _source_version(converter_path),
        "parserName": Path(parser_path).name,
        "parserVersion": _source_version(parser_path),
        "capabilities": list(CURRENT_CONVERSION_CAPABILITIES),
    }


def pending_manifest_compatibility() -> dict[str, Any]:
    return {
        "checkVersion": COMPATIBILITY_CHECK_VERSION,
        "status": "pending",
        "producerStatus": "unknown",
        "conversionContractVersion": None,
        "converterVersion": "",
        "parserVersion": "",
        "capabilities": [],
        "issues": [],
        "recommendedAction": "none",
        "summary": "Conversion compatibility will be checked after the manifest is ready.",
    }


def unavailable_manifest_compatibility(detail: str) -> dict[str, Any]:
    return {
        "checkVersion": COMPATIBILITY_CHECK_VERSION,
        "status": "blocked",
        "producerStatus": "unknown",
        "conversionContractVersion": None,
        "converterVersion": "",
        "parserVersion": "",
        "capabilities": [],
        "issues": [
            {
                "code": "manifest_unavailable",
                "count": 1,
                "detail": _non_empty_string(detail) or "Manifest is unavailable.",
            }
        ],
        "recommendedAction": "inspect_manifest",
        "summary": "The manifest could not be inspected safely.",
    }


def analyze_manifest_compatibility(
    manifest: dict[str, Any],
    *,
    source_retained: bool,
) -> dict[str, Any]:
    conversion = manifest.get("conversion")
    conversion = conversion if isinstance(conversion, dict) else {}
    contract_version = _positive_int(conversion.get("contractVersion"))
    converter_version = _non_empty_string(conversion.get("converterVersion"))
    parser_version = _non_empty_string(conversion.get("parserVersion"))
    capabilities = sorted(
        {
            _non_empty_string(capability)
            for capability in conversion.get("capabilities", [])
            if _non_empty_string(capability)
        }
    ) if isinstance(conversion.get("capabilities"), list) else []

    producer_status = (
        "versioned"
        if contract_version is not None and converter_version and parser_version
        else "unversioned"
    )
    missing_alias_targets = _missing_alias_target_count(manifest)
    issues: list[dict[str, Any]] = []
    if missing_alias_targets:
        issues.append(
            {
                "code": "variable_alias_target_missing",
                "count": missing_alias_targets,
                "detail": (
                    "Typed variable alias records are missing both aliasId and id, "
                    "so their target cannot be resolved from this manifest."
                ),
            }
        )

    if issues and source_retained:
        status = "reconversion_recommended"
        recommended_action = "reconvert_to_new_job"
        summary = (
            f"{missing_alias_targets} variable alias record"
            f"{'' if missing_alias_targets == 1 else 's'} lack target identity; "
            "the retained source can be reconverted into a new job."
        )
    elif issues:
        status = "blocked"
        recommended_action = "supply_original_source"
        summary = (
            f"{missing_alias_targets} variable alias record"
            f"{'' if missing_alias_targets == 1 else 's'} lack target identity, "
            "but the original .fig source is not retained."
        )
    elif (
        producer_status == "versioned"
        and contract_version is not None
        and contract_version >= CURRENT_CONVERSION_CONTRACT_VERSION
    ):
        status = "current"
        recommended_action = "none"
        summary = "The manifest declares the current conversion contract and has no known compatibility defects."
    else:
        status = "unversioned"
        recommended_action = "none"
        summary = (
            "No known compatibility defect was detected, but converter/parser provenance "
            "is absent so current decoder capability cannot be proven."
        )

    return {
        "checkVersion": COMPATIBILITY_CHECK_VERSION,
        "status": status,
        "producerStatus": producer_status,
        "conversionContractVersion": contract_version,
        "converterVersion": converter_version,
        "parserVersion": parser_version,
        "capabilities": capabilities,
        "issues": issues,
        "recommendedAction": recommended_action,
        "summary": summary,
    }
