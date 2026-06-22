"""
HealthNode — Smart Document Ingestion Pipeline
==============================================

Two-stage automated medical document intelligence:

  Stage 1  classify_incoming_document()  → DocumentTypeEnum via LLM structured output
  Stage 2  process_and_route_document()  → category-specific 5-tier graph payload
  Stage 3  ingest_graph_to_supabase()    → graph_nodes + graph_edges (+ vault_records)

Tables (Supabase): ``graph_nodes``, ``graph_edges``, ``vault_records``, ``vault_categories``.
The user brief references ``health_nodes`` / ``health_edges`` — those map 1:1 to the
``graph_*`` tables defined in ``supabase/migrations/0001_init.sql``.

Mock / rule-based fallbacks run automatically when the local LLM is unreachable
or ``OPENAI_DISABLE_LLM=1``. By default the pipeline targets a **local** OpenAI-
compatible server (Ollama / LM Studio) at ``OPENAI_API_BASE``.
"""

from __future__ import annotations

import json
import logging
import os
import re
import uuid
from enum import Enum
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator

try:
    from openai import OpenAI
except ImportError:  # pragma: no cover
    OpenAI = None  # type: ignore[misc, assignment]

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# 1. TYPE DEFINITIONS & ENUMS (PYDANTIC SCHEMAS)
# ---------------------------------------------------------------------------

GroupType = Literal["Root", "Hub", "SubHub", "LeafData", "Alert"]


class DocumentTypeEnum(str, Enum):
    PRESCRIPTION = "PRESCRIPTION"
    LAB_REPORT = "LAB_REPORT"
    INSURANCE = "INSURANCE"
    ALLERGY_RECORD = "ALLERGY_RECORD"
    COMPOSITE = "COMPOSITE"


class ClassificationResult(BaseModel):
    document_type: DocumentTypeEnum
    confidence_reasoning: str = Field(
        ...,
        description="Brief explanation of semantic signals that drove the classification.",
    )


class GraphNode(BaseModel):
    """Logical node in the operational knowledge graph (pre-UUID)."""

    id: str = Field(..., description="Stable logical id used to wire edges before DB insert.")
    label: str
    tier: int = Field(..., ge=0, le=6, description="0=Root … 3=Leaf/Alert")
    group_type: GroupType
    is_alert: bool = False
    parent_id: Optional[str] = Field(
        None,
        description="Logical id of parent node (adjacency-list edge). Omit for Root.",
    )
    node_type: Optional[str] = Field(
        None,
        description="Semantic type: Medication, Provider, Biomarker, Policy, Allergy, …",
    )
    anchor_label: Optional[str] = Field(
        None,
        description=(
            "When parent_id is omitted, attach under the existing skeleton node "
            "with this label (e.g. 'Medications', 'Medical profile')."
        ),
    )

    @field_validator("group_type", mode="before")
    @classmethod
    def normalize_group(cls, v: str) -> str:
        mapping = {
            "root": "Root",
            "hub": "Hub",
            "subhub": "SubHub",
            "sub_hub": "SubHub",
            "leafdata": "LeafData",
            "leaf_data": "LeafData",
            "leaf": "LeafData",
            "alert": "Alert",
        }
        if isinstance(v, str):
            return mapping.get(v.lower(), v)
        return v


class GraphEdge(BaseModel):
    source: str = Field(..., description="Logical id of source node.")
    target: str = Field(..., description="Logical id of target node.")
    is_cross_link: bool = Field(
        True,
        description="True → dotted inter-silo link stored in graph_edges.",
    )


class GraphPayload(BaseModel):
    nodes: list[GraphNode] = Field(default_factory=list)
    edges: list[GraphEdge] = Field(default_factory=list)


class VaultRecordDraft(BaseModel):
    """Companion vault row for the mobile app vault tab."""

    category_slug: str
    title: str
    subtitle: str = ""
    provider: str = ""
    summary: str = ""
    tags: list[str] = Field(default_factory=list)
    status: Literal["verified", "pending", "expired"] = "verified"


class ExtractionPayload(BaseModel):
    """Structured fields extracted by the category-specific LLM pass."""

    title: str = ""
    subtitle: str = ""
    provider: str = ""
    summary: str = ""
    tags: list[str] = Field(default_factory=list)
    metrics: list[dict[str, Any]] = Field(default_factory=list)
    policy_number: str = ""
    carrier: str = ""
    medication: str = ""
    dosage: str = ""
    prescriber: str = ""
    allergen: str = ""
    severity: str = ""
    is_critical: bool = False


class IngestionResult(BaseModel):
    """Full pipeline output returned to FastAPI callers."""

    patient_id: str
    document_type: DocumentTypeEnum
    classification: ClassificationResult
    graph: GraphPayload
    vault_record: VaultRecordDraft
    vault_records: list[VaultRecordDraft] = Field(default_factory=list)
    is_composite: bool = False
    section_labels: list[str] = Field(default_factory=list)
    used_mock: bool = False
    supabase_summary: Optional[dict[str, Any]] = None


class SupabaseNodeRow(BaseModel):
    user_id: str
    parent_id: Optional[str] = None
    label: str
    node_group: GroupType
    level: int
    is_alert: bool = False
    node_type: Optional[str] = None
    logical_id: str


class SupabaseEdgeRow(BaseModel):
    user_id: str
    source_id: str
    target_id: str
    is_cross_link: bool = True


class PreparedSupabaseIngestion(BaseModel):
    nodes: list[SupabaseNodeRow]
    edges: list[SupabaseEdgeRow]
    vault_record: VaultRecordDraft
    logical_to_db_id: dict[str, str] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Configuration — local-first OpenAI-compatible LLM (Ollama / LM Studio)
# ---------------------------------------------------------------------------

OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "local-dummy-key")
OPENAI_API_BASE: str = os.getenv("OPENAI_API_BASE", "http://localhost:11434/v1")
# Ollama: ``ollama pull mistral`` then use model name ``mistral``
OPENAI_MODEL: str = os.getenv("OPENAI_MODEL", "mistral")
OPENAI_DISABLE_LLM: bool = os.getenv("OPENAI_DISABLE_LLM", "").lower() in (
    "1",
    "true",
    "yes",
)
LLM_ENABLED: bool = not OPENAI_DISABLE_LLM

# Lazy singleton — routes all inference to the local compatible base URL.
_openai_client: Optional["OpenAI"] = None


def get_openai_client() -> Optional["OpenAI"]:
    """
    Return a module-level OpenAI SDK client pointed at the local inference engine.

    Defaults:
      OPENAI_API_BASE → http://localhost:11434/v1  (Ollama)
      OPENAI_API_KEY  → local-dummy-key            (ignored by most local servers)
      OPENAI_MODEL    → mistral                      (Open Mistral via Ollama)
    """
    global _openai_client
    if not LLM_ENABLED or OpenAI is None:
        return None
    if _openai_client is None:
        _openai_client = OpenAI(
            api_key=OPENAI_API_KEY,
            base_url=OPENAI_API_BASE,
        )
        logger.info(
            "LLM client initialized → base=%s model=%s",
            OPENAI_API_BASE,
            OPENAI_MODEL,
        )
    return _openai_client


def reset_openai_client() -> None:
    """Force client re-creation (useful in tests when env vars change)."""
    global _openai_client
    _openai_client = None


def get_llm_runtime_info() -> dict[str, Any]:
    """Expose runtime LLM routing for health checks / ops dashboards."""
    return {
        "llm_enabled": LLM_ENABLED,
        "llm_base_url": OPENAI_API_BASE,
        "llm_model": OPENAI_MODEL,
        "llm_provider": "local-openai-compatible",
    }

# Skeleton anchor labels created by seed_demo_data() migration 0002
ANCHOR_MEDICATIONS = "Medications"
ANCHOR_PROVIDERS = "Providers"
ANCHOR_MEDICAL_PROFILE = "Medical profile"
ANCHOR_MEDICAL_HISTORY = "Medical history"
ANCHOR_MEDICAL_TIMELINE = "Medical Timeline"
ANCHOR_BIOMARKERS = "Biomarkers"
ANCHOR_SECURITY = "Security"
ANCHOR_ADMISSIONS = "Admissions"

DOC_TYPE_TO_VAULT_SLUG: dict[DocumentTypeEnum, str] = {
    DocumentTypeEnum.PRESCRIPTION: "rx",
    DocumentTypeEnum.LAB_REPORT: "lab",
    DocumentTypeEnum.INSURANCE: "insurance",
    DocumentTypeEnum.ALLERGY_RECORD: "allergy",
}

CLASSIFIER_SYSTEM_PROMPT = """You are a medical data triage expert for HealthNode.
Classify unstructured clinical document text into exactly ONE category.

Rules (semantic indicators):
- PRESCRIPTION: Rx symbols, refills, sig lines, mg/mcg/IU dosages, pharmacy, dispense
- LAB_REPORT: reference ranges, biomarkers (HbA1c, LDL, WBC, Vitamin D ng/mL, panels)
- INSURANCE: policy/member IDs, co-pay, premium, deductible, carrier, provider network
- ALLERGY_RECORD: hypersensitivity, anaphylaxis, adverse reaction, contraindication

Respond ONLY with JSON matching the schema: document_type, confidence_reasoning."""

EXTRACTION_SYSTEM_PROMPT = """You are a clinical NLP extractor for HealthNode's 5-tier knowledge graph.
Extract structured entities from the document. Be concise and faithful to the source text."""


# ---------------------------------------------------------------------------
# LLM orchestration — local OpenAI-compatible wrapper
# ---------------------------------------------------------------------------


def _strip_json_fence(raw: str) -> str:
    """Remove ```json fences some local models wrap around payloads."""
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.I)
        text = re.sub(r"\s*```$", "", text)
    return text.strip()


def _prepare_strict_schema(schema_model: type[BaseModel]) -> dict[str, Any]:
    schema = schema_model.model_json_schema()
    schema["additionalProperties"] = False
    return schema


def _try_json_schema(
    client: "OpenAI",
    messages: list[dict[str, str]],
    schema_model: type[BaseModel],
) -> Optional[BaseModel]:
    """Strategy 1: OpenAI strict json_schema (LM Studio / cloud when supported)."""
    try:
        response = client.chat.completions.create(
            model=OPENAI_MODEL,
            messages=messages,
            response_format={
                "type": "json_schema",
                "json_schema": {
                    "name": schema_model.__name__,
                    "strict": True,
                    "schema": _prepare_strict_schema(schema_model),
                },
            },
            temperature=0.1,
        )
        raw = response.choices[0].message.content
        if raw:
            return schema_model.model_validate(json.loads(_strip_json_fence(raw)))
    except Exception as exc:
        logger.debug("json_schema path unavailable: %s", exc)
    return None


def _try_json_object(
    client: "OpenAI",
    messages: list[dict[str, str]],
    schema_model: type[BaseModel],
) -> Optional[BaseModel]:
    """Strategy 2: json_object mode (some Ollama builds)."""
    try:
        response = client.chat.completions.create(
            model=OPENAI_MODEL,
            messages=messages,
            response_format={"type": "json_object"},
            temperature=0.1,
        )
        raw = response.choices[0].message.content
        if raw:
            return schema_model.model_validate(json.loads(_strip_json_fence(raw)))
    except Exception as exc:
        logger.debug("json_object path unavailable: %s", exc)
    return None


def _try_prompt_json(
    client: "OpenAI",
    messages: list[dict[str, str]],
    schema_model: type[BaseModel],
) -> Optional[BaseModel]:
    """Strategy 3: plain chat + JSON instruction (universal local fallback)."""
    schema_hint = json.dumps(_prepare_strict_schema(schema_model), indent=2)
    augmented = [
        {
            "role": "system",
            "content": (
                messages[0]["content"]
                + "\n\nRespond with ONLY valid JSON matching this schema (no prose, no markdown):\n"
                + schema_hint
            ),
        },
        *messages[1:],
    ]
    try:
        response = client.chat.completions.create(
            model=OPENAI_MODEL,
            messages=augmented,
            temperature=0.1,
        )
        raw = response.choices[0].message.content
        if raw:
            return schema_model.model_validate(json.loads(_strip_json_fence(raw)))
    except Exception as exc:
        logger.warning("prompt-json path failed: %s", exc)
    return None


async def _llm_parse(
    system: str, user: str, schema_model: type[BaseModel]
) -> Optional[BaseModel]:
    """
    Parse structured output from the local OpenAI-compatible LLM.

    Tries, in order: strict json_schema → json_object → prompt-only JSON.
    Returns ``None`` when the local engine is down or all strategies fail.
    """
    client = get_openai_client()
    if client is None:
        return None

    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": user[:12000]},
    ]

    for strategy in (_try_json_schema, _try_json_object, _try_prompt_json):
        result = strategy(client, messages, schema_model)
        if result is not None:
            return result

    logger.warning(
        "All LLM strategies failed against %s (%s); falling back to rules.",
        OPENAI_API_BASE,
        OPENAI_MODEL,
    )
    return None


# ---------------------------------------------------------------------------
# 2. STAGE 1 — INTELLIGENT CLASSIFIER
# ---------------------------------------------------------------------------


def _rule_classify(raw_text: str) -> ClassificationResult:
    """Offline heuristic classifier mirroring the LLM rubric."""
    text = raw_text.lower()

    allergy_hits = sum(
        1
        for kw in (
            "allergy",
            "allergic",
            "anaphylaxis",
            "hypersensitivity",
            "adverse reaction",
            "contraindicated",
            "urticaria",
            "penicillin",
        )
        if kw in text
    )
    ins_hits = sum(
        1
        for kw in (
            "policy",
            "premium",
            "co-pay",
            "copay",
            "deductible",
            "member id",
            "insurance",
            "carrier",
            "provider network",
            "claim",
        )
        if kw in text
    )
    lab_hits = sum(
        1
        for kw in (
            "reference range",
            "biomarker",
            "hba1c",
            "hemoglobin",
            "cholesterol",
            "ldl",
            "hdl",
            "wbc",
            "platelet",
            "ng/ml",
            "mmol",
            "lab report",
            "specimen",
        )
        if kw in text
    )
    rx_hits = sum(
        1
        for kw in (
            "rx",
            "prescription",
            "refill",
            "dispense",
            "tablet",
            "capsule",
            "mg",
            "mcg",
            "take one",
            "sig:",
            "pharmacy",
        )
        if kw in text
    )

    scores = {
        DocumentTypeEnum.ALLERGY_RECORD: allergy_hits * 2,
        DocumentTypeEnum.INSURANCE: ins_hits * 2,
        DocumentTypeEnum.LAB_REPORT: lab_hits * 2,
        DocumentTypeEnum.PRESCRIPTION: rx_hits * 2,
    }
    doc_type = max(scores, key=scores.get)
    if scores[doc_type] == 0:
        doc_type = DocumentTypeEnum.PRESCRIPTION

    return ClassificationResult(
        document_type=doc_type,
        confidence_reasoning=(
            f"Rule-based triage selected {doc_type.value} "
            f"(scores: { {k.value: v for k, v in scores.items()} })."
        ),
    )


async def classify_incoming_document(raw_text: str) -> tuple[ClassificationResult, bool]:
    """
    Stage 1: classify unstructured document text via the local LLM.

    Returns ``(result, used_rule_fallback)``. The second value is ``True`` when
    the local engine was unreachable and heuristic rules were used instead.
    """
    if not raw_text or not raw_text.strip():
        return (
            ClassificationResult(
                document_type=DocumentTypeEnum.PRESCRIPTION,
                confidence_reasoning="Empty input; defaulting to PRESCRIPTION for manual review.",
            ),
            True,
        )

    llm_result = await _llm_parse(
        CLASSIFIER_SYSTEM_PROMPT,
        f"Document text:\n\n{raw_text}",
        ClassificationResult,
    )
    if llm_result is not None:
        return llm_result, False

    return _rule_classify(raw_text), True


# ---------------------------------------------------------------------------
# Extraction helpers (Stage 2 per-document-type)
# ---------------------------------------------------------------------------


def _extract_with_regex(raw_text: str, doc_type: DocumentTypeEnum) -> ExtractionPayload:
    """Mock / offline extraction used when LLM is unavailable."""
    text = raw_text.strip()

    if doc_type == DocumentTypeEnum.PRESCRIPTION:
        med_match = re.search(
            r"(?:take|dispense|directed to take)\s+([A-Za-z][\w-]+(?:\s[\w-]+)?)\s+(\d+\s*(?:mg|mcg|g|iu|ml))",
            text,
            re.I,
        )
        if not med_match:
            med_match = re.search(
                r"([A-Za-z][\w-]+(?:\s[\w-]+)?)\s+(\d+\s*(?:mg|mcg|g|iu|ml))",
                text,
                re.I,
            )
        med = (
            f"{med_match.group(1)} {med_match.group(2)}"
            if med_match
            else "Unknown Medication"
        )
        prescriber = "Dr. Unknown"
        if m := re.search(r"(Dr\.\s+[A-Z][a-z]+(?:\s[A-Z][a-z]+)?)", text):
            prescriber = m.group(1)
        return ExtractionPayload(
            title=med,
            subtitle="As directed",
            provider=prescriber,
            summary=text[:280],
            tags=["Medication"],
            medication=med.split()[0] if med else "Unknown",
            dosage=med_match.group(2) if med_match else "",
            prescriber=prescriber,
        )

    if doc_type == DocumentTypeEnum.LAB_REPORT:
        metrics: list[dict[str, Any]] = []
        for m in re.finditer(
            r"([A-Za-z0-9 \-/]+?):\s*([\d.]+)\s*([a-zA-Z/%]+)?",
            text,
        ):
            name, value, unit = m.group(1).strip(), float(m.group(2)), (m.group(3) or "").strip()
            ref_low, ref_high = _default_reference_range(name)
            critical = ref_low is not None and ref_high is not None and (
                value < ref_low or value > ref_high
            )
            metrics.append(
                {
                    "name": name,
                    "value": value,
                    "unit": unit,
                    "reference_low": ref_low,
                    "reference_high": ref_high,
                    "is_critical": critical,
                }
            )
        if not metrics:
            metrics.append(
                {
                    "name": "Panel Result",
                    "value": 0,
                    "unit": "",
                    "reference_low": None,
                    "reference_high": None,
                    "is_critical": False,
                }
            )
        primary = metrics[0]
        return ExtractionPayload(
            title=f"{primary['name']}: {primary['value']} {primary['unit']}".strip(),
            subtitle="Lab panel metric",
            provider="Lab",
            summary=text[:280],
            tags=["Lab"],
            metrics=metrics,
            is_critical=any(m.get("is_critical") for m in metrics),
        )

    if doc_type == DocumentTypeEnum.INSURANCE:
        carrier = "Unknown Carrier"
        if m := re.search(r"(?:carrier|insurer|company)[:\s]+([A-Za-z0-9 &]+)", text, re.I):
            carrier = m.group(1).strip()
        policy = ""
        if m := re.search(r"(?:policy|member|id)[#:\s]+([A-Z0-9-]+)", text, re.I):
            policy = m.group(1)
        return ExtractionPayload(
            title=f"{carrier} Policy",
            subtitle=f"Policy #{policy}" if policy else "Coverage document",
            provider=carrier,
            summary=text[:280],
            tags=["Insurance", "Policy"],
            carrier=carrier,
            policy_number=policy,
        )

    # ALLERGY_RECORD
    allergen = "Unknown Allergen"
    if m := re.search(
        r"(?:allergy|allergic to|sensitivity to|hypersensitivity to)[:\s]+([A-Za-z0-9 ]+)",
        text,
        re.I,
    ):
        allergen = m.group(1).strip().title()
    elif m := re.search(
        r"\b(Penicillin|Shellfish|Latex|Peanuts|Ibuprofen|Aspirin|Sulfa)\b(?:\s+molecules?)?",
        text,
        re.I,
    ):
        allergen = m.group(1).title()
    severity = "Moderate"
    if re.search(r"anaphylaxis|severe|critical", text, re.I):
        severity = "Severe"
    return ExtractionPayload(
        title=f"{allergen} Allergy",
        subtitle=f"{severity} · documented hypersensitivity",
        provider="Clinical record",
        summary=text[:280],
        tags=["Allergy", severity],
        allergen=allergen,
        severity=severity,
        is_critical=severity.lower() == "severe",
    )


def _default_reference_range(name: str) -> tuple[Optional[float], Optional[float]]:
    """Built-in reference ranges for common biomarkers (demo / offline)."""
    key = name.lower()
    if "vitamin d" in key:
        return 30.0, 100.0
    if "hba1c" in key:
        return 4.0, 5.6
    if "ldl" in key or "cholesterol" in key:
        return 0.0, 130.0
    if "wbc" in key:
        return 4.5, 11.0
    return None, None


async def _extract_entities(raw_text: str, doc_type: DocumentTypeEnum) -> tuple[ExtractionPayload, bool]:
    """Run category-specific LLM extraction or regex mock."""
    prompt = f"""Extract entities for a {doc_type.value} document.
Return JSON with fields: title, subtitle, provider, summary, tags (array),
and type-specific fields (medication, dosage, prescriber, metrics, carrier,
policy_number, allergen, severity, is_critical)."""

    llm_payload = await _llm_parse(
        EXTRACTION_SYSTEM_PROMPT, f"{prompt}\n\n{raw_text}", ExtractionPayload
    )
    if llm_payload is not None:
        return llm_payload, False
    return _extract_with_regex(raw_text, doc_type), True


def _nid(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


# ---------------------------------------------------------------------------
# 3. STAGE 2 — ROUTER & GRAPH BUILDER ENGINE
# ---------------------------------------------------------------------------


def _build_prescription_graph(data: ExtractionPayload) -> GraphPayload:
    med_id = _nid("med")
    doc_id = _nid("doc")
    med_label = data.title or f"{data.medication} {data.dosage}".strip() or "Medication"

    nodes = [
        GraphNode(
            id=med_id,
            label=med_label,
            tier=3,
            group_type="LeafData",
            node_type="Medication",
            anchor_label=ANCHOR_MEDICATIONS,
        ),
        GraphNode(
            id=doc_id,
            label=data.prescriber or data.provider or "Prescriber",
            tier=3,
            group_type="LeafData",
            node_type="Provider",
            anchor_label=ANCHOR_PROVIDERS,
        ),
    ]
    edges = [
        GraphEdge(source=med_id, target=doc_id, is_cross_link=True),
    ]
    return GraphPayload(nodes=nodes, edges=edges)


def _build_lab_report_graph(data: ExtractionPayload) -> GraphPayload:
    biomarkers_hub_id = _nid("hub-biomarkers")
    timeline_hub_id = _nid("hub-timeline")
    nodes: list[GraphNode] = []
    edges: list[GraphEdge] = []

    # Sub-hubs under Medical history / timeline cluster
    nodes.append(
        GraphNode(
            id=biomarkers_hub_id,
            label=ANCHOR_BIOMARKERS,
            tier=2,
            group_type="SubHub",
            anchor_label=ANCHOR_MEDICAL_HISTORY,
        )
    )
    nodes.append(
        GraphNode(
            id=timeline_hub_id,
            label=ANCHOR_MEDICAL_TIMELINE,
            tier=2,
            group_type="SubHub",
            anchor_label=ANCHOR_MEDICAL_HISTORY,
            parent_id=biomarkers_hub_id,
        )
    )

    metrics = data.metrics or [{"name": data.title or "Lab Metric", "value": 0, "unit": "", "is_critical": data.is_critical}]
    for metric in metrics:
        leaf_id = _nid("metric")
        name = str(metric.get("name", "Metric"))
        value = metric.get("value", "")
        unit = metric.get("unit", "")
        label = f"{name}: {value} {unit}".strip()
        critical = bool(metric.get("is_critical", False))
        nodes.append(
            GraphNode(
                id=leaf_id,
                label=label,
                tier=3,
                group_type="Alert" if critical else "LeafData",
                is_alert=critical,
                node_type="Biomarker",
                parent_id=timeline_hub_id,
            )
        )
        edges.append(GraphEdge(source=leaf_id, target=biomarkers_hub_id, is_cross_link=True))

    return GraphPayload(nodes=nodes, edges=edges)


def _build_insurance_graph(data: ExtractionPayload) -> GraphPayload:
    policy_id = _nid("policy")
    carrier_id = _nid("carrier")
    admissions_id = _nid("hub-admissions")

    carrier_label = data.carrier or data.provider or "Insurance Carrier"
    policy_label = data.title or f"Policy {data.policy_number or 'Document'}"

    nodes = [
        GraphNode(
            id=admissions_id,
            label=ANCHOR_ADMISSIONS,
            tier=2,
            group_type="SubHub",
            anchor_label=ANCHOR_SECURITY,
        ),
        GraphNode(
            id=carrier_id,
            label=carrier_label,
            tier=3,
            group_type="LeafData",
            node_type="Carrier",
            parent_id=admissions_id,
        ),
        GraphNode(
            id=policy_id,
            label=policy_label,
            tier=3,
            group_type="LeafData",
            node_type="Policy",
            anchor_label=ANCHOR_SECURITY,
        ),
    ]
    edges = [
        GraphEdge(source=policy_id, target=carrier_id, is_cross_link=True),
        GraphEdge(source=policy_id, target=admissions_id, is_cross_link=False),
    ]
    return GraphPayload(nodes=nodes, edges=edges)


def _build_allergy_graph(data: ExtractionPayload) -> GraphPayload:
    alert_id = _nid("alert")
    allergen = data.allergen or data.title or "Documented Allergen"
    label = f"{allergen} Allergy" if "allergy" not in allergen.lower() else allergen

    nodes = [
        GraphNode(
            id=alert_id,
            label=label,
            tier=3,
            group_type="Alert",
            is_alert=True,
            node_type="Allergy",
            anchor_label=ANCHOR_MEDICAL_PROFILE,
        ),
    ]
    return GraphPayload(nodes=nodes, edges=[])


def _build_vault_draft(doc_type: DocumentTypeEnum, data: ExtractionPayload) -> VaultRecordDraft:
    slug = DOC_TYPE_TO_VAULT_SLUG.get(doc_type, "timeline")
    return VaultRecordDraft(
        category_slug=slug,
        title=data.title or doc_type.value.replace("_", " ").title(),
        subtitle=data.subtitle,
        provider=data.provider,
        summary=data.summary or data.title,
        tags=data.tags,
        status="verified",
    )


def _is_composite_clinical_document(raw_text: str) -> bool:
    """Detect bundled clinical PDFs with multiple section types."""
    bracket_headers = re.findall(r"\[[^\]]+\]", raw_text)
    if len(bracket_headers) >= 2:
        return True
    text = raw_text.lower()
    signals = 0
    if re.search(r"\b(prescription|rx|dispense|refill|\d+\s*mg)\b", text):
        signals += 1
    if re.search(r"\b(lab|diagnostic|panel|ng/ml|reference interval|biomarker)\b", text):
        signals += 1
    if re.search(r"\b(allergy|allergic|hypersensitivity|anaphylaxis)\b", text):
        signals += 1
    if re.search(r"\b(insurance|policy|premium|member id)\b", text):
        signals += 1
    return signals >= 2


def _split_clinical_sections(raw_text: str) -> list[tuple[str, str]]:
    """Split on bracketed section headers like [PRESCRIPTION DATA]."""
    text = raw_text.strip()
    if not text:
        return []

    parts = re.split(r"(?=\[[^\]]+\])", text)
    sections: list[tuple[str, str]] = []
    for part in parts:
        chunk = part.strip()
        if not chunk:
            continue
        match = re.match(r"\[([^\]]+)\]\s*(.*)", chunk, re.DOTALL | re.IGNORECASE)
        if match:
            label = match.group(1).strip()
            body = match.group(2).strip()
            if body:
                sections.append((label, body))
    return sections


def _infer_section_doc_type(label: str, body: str) -> DocumentTypeEnum:
    blob = f"{label} {body}".lower()
    if any(
        k in blob
        for k in ("allergy", "allergic", "hypersensitivity", "anaphylaxis", "immune manifest")
    ):
        return DocumentTypeEnum.ALLERGY_RECORD
    if any(
        k in blob
        for k in ("lab", "diagnostic", "panel", "biomarker", "ng/ml", "reference interval")
    ):
        return DocumentTypeEnum.LAB_REPORT
    if any(k in blob for k in ("insurance", "policy", "premium", "member id", "carrier")):
        return DocumentTypeEnum.INSURANCE
    if any(k in blob for k in ("prescription", "rx", "dispense", "refill", " mg", "tablet")):
        return DocumentTypeEnum.PRESCRIPTION
    return _rule_classify(body).document_type


async def _process_single_document(raw_text: str, patient_id: str) -> IngestionResult:
    classification, classify_mock = await classify_incoming_document(raw_text)
    extraction, extract_mock = await _extract_entities(raw_text, classification.document_type)

    match classification.document_type:
        case DocumentTypeEnum.PRESCRIPTION:
            graph = _build_prescription_graph(extraction)
        case DocumentTypeEnum.LAB_REPORT:
            graph = _build_lab_report_graph(extraction)
        case DocumentTypeEnum.INSURANCE:
            graph = _build_insurance_graph(extraction)
        case DocumentTypeEnum.ALLERGY_RECORD:
            graph = _build_allergy_graph(extraction)
        case _:  # pragma: no cover
            graph = GraphPayload()

    vault_record = _build_vault_draft(classification.document_type, extraction)

    return IngestionResult(
        patient_id=patient_id,
        document_type=classification.document_type,
        classification=classification,
        graph=graph,
        vault_record=vault_record,
        vault_records=[vault_record],
        is_composite=False,
        section_labels=[],
        used_mock=classify_mock or extract_mock,
    )


async def _process_composite_document(raw_text: str, patient_id: str) -> IngestionResult:
    """Extract every clinical section from a bundled document into vault drafts."""
    sections = _split_clinical_sections(raw_text)
    if len(sections) < 2:
        return await _process_single_document(raw_text, patient_id)

    vault_records: list[VaultRecordDraft] = []
    section_labels: list[str] = []
    used_mock = False

    for label, body in sections:
        if len(body.strip()) < 12:
            continue
        doc_type = _infer_section_doc_type(label, body)
        extraction, extract_mock = await _extract_entities(body, doc_type)
        used_mock = used_mock or extract_mock
        vault_records.append(_build_vault_draft(doc_type, extraction))
        section_labels.append(label)

    if len(vault_records) < 2:
        return await _process_single_document(raw_text, patient_id)

    classification = ClassificationResult(
        document_type=DocumentTypeEnum.COMPOSITE,
        confidence_reasoning=(
            f"Composite clinical bundle — extracted {len(vault_records)} sections: "
            f"{', '.join(section_labels)}."
        ),
    )

    return IngestionResult(
        patient_id=patient_id,
        document_type=DocumentTypeEnum.COMPOSITE,
        classification=classification,
        graph=GraphPayload(),
        vault_record=vault_records[0],
        vault_records=vault_records,
        is_composite=True,
        section_labels=section_labels,
        used_mock=used_mock,
    )


async def process_and_route_document(raw_text: str, patient_id: str) -> IngestionResult:
    """
    Orchestrator: detect composite bundles → split sections → extract each into
    vault drafts, or classify/extract a single document type.
    """
    if _is_composite_clinical_document(raw_text):
        composite = await _process_composite_document(raw_text, patient_id)
        if composite.is_composite:
            return composite
    return await _process_single_document(raw_text, patient_id)


# ---------------------------------------------------------------------------
# 4. SUPABASE INGESTION INTEGRATION
# ---------------------------------------------------------------------------


async def _fetch_anchor_map(supabase_client: Any, patient_id: str) -> dict[str, str]:
    """Load existing skeleton nodes keyed by label → uuid."""
    response = (
        supabase_client.table("graph_nodes")
        .select("id, label")
        .eq("user_id", patient_id)
        .execute()
    )
    rows = response.data or []
    return {row["label"]: row["id"] for row in rows}


async def prepare_supabase_ingestion(
    result: IngestionResult,
    supabase_client: Any,
) -> PreparedSupabaseIngestion:
    """
    Resolve logical graph nodes/edges into rows ready for ``graph_nodes`` and
    ``graph_edges`` insertion. Creates intermediate sub-hubs when absent.
    """
    anchor_map = await _fetch_anchor_map(supabase_client, result.patient_id)
    logical_to_db: dict[str, str] = {}
    node_rows: list[SupabaseNodeRow] = []
    edge_rows: list[SupabaseEdgeRow] = []

    # Pass 1 — materialize nodes (parents before children where possible)
    pending = list(result.graph.nodes)
    safety = 0
    while pending and safety < len(pending) + 5:
        safety += 1
        progress = False
        next_pending: list[GraphNode] = []
        for node in pending:
            parent_db_id: Optional[str] = None

            if node.parent_id and node.parent_id in logical_to_db:
                parent_db_id = logical_to_db[node.parent_id]
            elif node.parent_id and node.parent_id not in logical_to_db:
                next_pending.append(node)
                continue
            elif node.anchor_label:
                parent_db_id = anchor_map.get(node.anchor_label)
                if parent_db_id is None:
                    # Auto-create missing anchor (e.g. Biomarkers, Admissions)
                    insert = (
                        supabase_client.table("graph_nodes")
                        .insert(
                            {
                                "user_id": result.patient_id,
                                "label": node.anchor_label,
                                "node_group": "SubHub",
                                "level": 2,
                                "parent_id": anchor_map.get(ANCHOR_MEDICAL_HISTORY)
                                or anchor_map.get(ANCHOR_SECURITY),
                            }
                        )
                        .execute()
                    )
                    new_id = insert.data[0]["id"]
                    anchor_map[node.anchor_label] = new_id
                    parent_db_id = new_id

            db_id = str(uuid.uuid4())
            logical_to_db[node.id] = db_id
            anchor_map[node.label] = db_id

            node_rows.append(
                SupabaseNodeRow(
                    user_id=result.patient_id,
                    parent_id=parent_db_id,
                    label=node.label,
                    node_group=node.group_type,
                    level=node.tier,
                    is_alert=node.is_alert,
                    node_type=node.node_type,
                    logical_id=node.id,
                )
            )
            progress = True

        if not progress:
            pending = next_pending
            break
        pending = next_pending

    # Pass 2 — edges
    for edge in result.graph.edges:
        src = logical_to_db.get(edge.source)
        tgt = logical_to_db.get(edge.target)
        if not src or not tgt:
            logger.warning("Skipping edge with unresolved endpoints: %s → %s", edge.source, edge.target)
            continue
        edge_rows.append(
            SupabaseEdgeRow(
                user_id=result.patient_id,
                source_id=src,
                target_id=tgt,
                is_cross_link=edge.is_cross_link,
            )
        )

    return PreparedSupabaseIngestion(
        nodes=node_rows,
        edges=edge_rows,
        vault_record=result.vault_record,
        logical_to_db_id=logical_to_db,
    )


async def ingest_graph_to_supabase(
    result: IngestionResult,
    supabase_client: Any,
) -> dict[str, Any]:
    """
    Persist graph payload + vault record for ``patient_id``.

    Requires a Supabase client authenticated with the **service role** key
    (or the patient's JWT if RLS should apply).

    Returns a summary dict with inserted counts and ids.
    """
    prepared = await prepare_supabase_ingestion(result, supabase_client)

    inserted_nodes: list[str] = []
    for row in prepared.nodes:
        payload = {
            "id": prepared.logical_to_db_id[row.logical_id],
            "user_id": row.user_id,
            "parent_id": row.parent_id,
            "label": row.label,
            "node_group": row.node_group,
            "level": row.level,
            "is_alert": row.is_alert,
            "node_type": row.node_type,
        }
        supabase_client.table("graph_nodes").insert(payload).execute()
        inserted_nodes.append(payload["id"])

    inserted_edges: list[str] = []
    for edge in prepared.edges:
        edge_id = str(uuid.uuid4())
        supabase_client.table("graph_edges").insert(
            {
                "id": edge_id,
                "user_id": edge.user_id,
                "source_id": edge.source_id,
                "target_id": edge.target_id,
                "is_cross_link": edge.is_cross_link,
            }
        ).execute()
        inserted_edges.append(edge_id)

    # Vault record
    cat_resp = (
        supabase_client.table("vault_categories")
        .select("id")
        .eq("user_id", result.patient_id)
        .eq("slug", prepared.vault_record.category_slug)
        .limit(1)
        .execute()
    )
    category_id = cat_resp.data[0]["id"] if cat_resp.data else None
    vault_record_id: Optional[str] = None

    if category_id:
        vr = (
            supabase_client.table("vault_records")
            .insert(
                {
                    "user_id": result.patient_id,
                    "category_id": category_id,
                    "title": prepared.vault_record.title,
                    "subtitle": prepared.vault_record.subtitle,
                    "provider": prepared.vault_record.provider,
                    "summary": prepared.vault_record.summary,
                    "tags": prepared.vault_record.tags,
                    "status": prepared.vault_record.status,
                    "encrypted": True,
                }
            )
            .execute()
        )
        vault_record_id = vr.data[0]["id"] if vr.data else None

    summary = {
        "nodes_inserted": len(inserted_nodes),
        "edges_inserted": len(inserted_edges),
        "vault_record_id": vault_record_id,
        "document_type": result.document_type.value,
        "used_mock": result.used_mock,
    }
    result.supabase_summary = summary
    return summary


# ---------------------------------------------------------------------------
# Mock demo payloads (integration tests / offline demo)
# ---------------------------------------------------------------------------

MOCK_DOCUMENTS: dict[DocumentTypeEnum, str] = {
    DocumentTypeEnum.PRESCRIPTION: (
        "Rx\nAtorvastatin 20mg — take 1 tablet nightly\n"
        "Dispense: 30 tablets · 2 refills\nPrescriber: Dr. Amit Patel, City General"
    ),
    DocumentTypeEnum.LAB_REPORT: (
        "Lab Report — Apollo Diagnostics\n"
        "Vitamin D: 18 ng/mL (Reference: 30-100)\nHbA1c: 6.4 %\nLDL Cholesterol: 142 mg/dL"
    ),
    DocumentTypeEnum.INSURANCE: (
        "Star Health Insurance\nPolicy #: SH-2026-88421\n"
        "Member ID: M-99102\nPremium: ₹18,400/yr · Co-pay: ₹500"
    ),
    DocumentTypeEnum.ALLERGY_RECORD: (
        "Allergy Record\nAllergic to Penicillin — Severe anaphylaxis documented 2019.\n"
        "Avoid all beta-lactam antibiotics."
    ),
}


async def run_mock_integration_demo(patient_id: str) -> list[IngestionResult]:
    """
    Exercise all four document pipelines without LLM or Supabase.
    Useful for pytest and live demos when API keys are offline.
    """
    results: list[IngestionResult] = []
    for doc_type, sample_text in MOCK_DOCUMENTS.items():
        result = await process_and_route_document(sample_text, patient_id)
        assert result.document_type == doc_type
        assert len(result.graph.nodes) >= 1
        results.append(result)
    return results


if __name__ == "__main__":  # pragma: no cover
    import asyncio

    async def _demo() -> None:
        for r in await run_mock_integration_demo("00000000-0000-0000-0000-000000000001"):
            print(r.document_type.value, "→", len(r.graph.nodes), "nodes", r.classification.confidence_reasoning[:80])

    asyncio.run(_demo())
