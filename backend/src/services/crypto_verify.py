"""Ed25519 signature verification for patient authorization payloads."""

from __future__ import annotations

import base64
import json
from typing import Any

from nacl.exceptions import BadSignatureError
from nacl.signing import VerifyKey


def _canonical_json(value: Any) -> str:
    if value is None or not isinstance(value, (dict, list)):
        return json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    if isinstance(value, list):
        return "[" + ",".join(_canonical_json(v) for v in value) + "]"
    obj = value
    keys = sorted(obj.keys())
    parts = [f"{json.dumps(k)}:{_canonical_json(obj[k])}" for k in keys]
    return "{" + ",".join(parts) + "}"


def verify_patient_signature(
    payload: dict[str, Any],
    signature_b64: str,
    public_key_b64: str,
) -> bool:
    """Verify an Ed25519 patient signature over a canonical JSON payload."""
    try:
        message = _canonical_json(payload).encode("utf-8")
        verify_key = VerifyKey(base64.b64decode(public_key_b64))
        signature = base64.b64decode(signature_b64)
        verify_key.verify(message, signature)
        return True
    except (BadSignatureError, ValueError, TypeError):
        return False
