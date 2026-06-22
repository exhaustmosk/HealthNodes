"""
HealthNode — Agent follow-up chat
Lets patients ask questions about a completed Clinical Safety or Fraud scan.
Uses the local LLM when available; falls back to report-grounded rule replies.
"""

from __future__ import annotations

import logging
import re
from typing import Literal, Optional

from pydantic import BaseModel, Field

from src.services.smart_ingestion import OPENAI_MODEL, get_openai_client

logger = logging.getLogger(__name__)

AgentType = Literal["clinical_safety", "fraud"]


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class AgentChatRequest(BaseModel):
    patient_id: str
    agent_type: AgentType
    message: str = Field(..., min_length=1, max_length=2000)
    history: list[ChatTurn] = Field(default_factory=list)
    report_context: dict = Field(default_factory=dict)


class AgentChatResponse(BaseModel):
    reply: str
    used_ai: bool = False


SAFETY_SYSTEM = """You are the HealthNode Clinical Safety Agent assistant.
The patient just completed a medication safety scan. Answer follow-up questions using ONLY
the scan report context provided. Be clear, empathetic, and practical.

Important:
- You are decision-support, NOT a licensed clinician or pharmacist.
- Never tell the patient to start/stop medications without consulting their doctor.
- If asked about something not in the report, say you only have the scan context.
- Keep answers concise (2-4 short paragraphs max)."""


FRAUD_SYSTEM = """You are the HealthNode Fraud Pattern Daemon assistant.
The patient just completed a prescription/insurance fraud pattern scan. Answer follow-up
questions using ONLY the scan report context provided.

Important:
- Explain patterns in plain language (doctor shopping, early refills, insurance mismatch, etc.).
- You flag anomalies for review — you do not accuse anyone of fraud.
- Recommend practical next steps (talk to pharmacy, primary care, insurer).
- If asked about something not in the report, say you only have the scan context.
- Keep answers concise (2-4 short paragraphs max)."""


def _build_system(agent_type: AgentType, report_context: dict) -> str:
    base = SAFETY_SYSTEM if agent_type == "clinical_safety" else FRAUD_SYSTEM
    summary = report_context.get("summary", "")
    risk = report_context.get("risk_level", "unknown")
    findings = report_context.get("findings", [])
    finding_lines = []
    for f in findings[:12]:
        if isinstance(f, dict):
            finding_lines.append(
                f"- [{f.get('severity', '?')}] {f.get('title', '')}: {f.get('detail', '')}"
            )
    ctx_block = (
        f"\n\n--- SCAN REPORT ---\n"
        f"Risk level: {risk}\n"
        f"Summary: {summary}\n"
        f"Findings ({len(findings)}):\n"
        + "\n".join(finding_lines or ["(none)"])
        + "\n--- END REPORT ---"
    )
    return base + ctx_block


def _llm_chat(messages: list[dict[str, str]]) -> Optional[str]:
    client = get_openai_client()
    if client is None:
        return None
    try:
        response = client.chat.completions.create(
            model=OPENAI_MODEL,
            messages=messages,
            temperature=0.35,
            max_tokens=700,
        )
        content = response.choices[0].message.content
        return content.strip() if content else None
    except Exception as exc:
        logger.warning("Agent chat LLM failed: %s", exc)
        return None


def _offline_reply(body: AgentChatRequest) -> str:
    q = body.message.lower()
    ctx = body.report_context
    findings = ctx.get("findings") or []
    summary = ctx.get("summary") or "No summary available."
    risk = ctx.get("risk_level") or "none"

    if not findings:
        if any(w in q for w in ("risk", "worried", "safe", "okay")):
            return (
                f"Your scan shows **{risk}** overall risk with no specific flags. "
                f"{summary} If you have new symptoms or medication changes, discuss them with your clinician."
            )
        return (
            f"Based on your scan ({risk} risk): {summary} "
            "Ask me about a specific finding, what to do next, or your highest-risk item."
        )

    top = findings[0] if isinstance(findings[0], dict) else {}
    high = [f for f in findings if isinstance(f, dict) and f.get("severity") in ("critical", "high")]

    if any(w in q for w in ("highest", "worst", "critical", "serious", "urgent")):
        target = high[0] if high else top
        rec = target.get("recommendation") or target.get("detail", "")
        return (
            f"The highest-priority item is **{target.get('title', 'Unknown')}** "
            f"({target.get('severity', 'unknown')} severity). "
            f"{target.get('detail', '')} "
            f"Recommendation: {rec}"
        )

    if any(w in q for w in ("what should", "what do", "next step", "do i", "should i")):
        recs = [
            f.get("recommendation") or f.get("title", "")
            for f in findings[:3]
            if isinstance(f, dict) and f.get("recommendation")
        ]
        if recs:
            joined = " · ".join(recs)
            return f"Top recommended actions from your scan: {joined}. Discuss these with your clinician or pharmacist."
        return (
            f"Review each finding with your care team. Overall risk: {risk}. "
            f"{summary}"
        )

    if any(w in q for w in ("explain", "mean", "why", "what is", "tell me about")):
        for f in findings:
            if not isinstance(f, dict):
                continue
            title = (f.get("title") or "").lower()
            if any(word in title for word in q.split() if len(word) > 4):
                return f"**{f.get('title')}**: {f.get('detail', '')} {f.get('recommendation', '')}"
        t = top
        return f"**{t.get('title', 'Top finding')}**: {t.get('detail', '')} {t.get('recommendation', '')}"

    if body.agent_type == "fraud" and any(w in q for w in ("doctor shop", "shopping", "prescriber")):
        shopping = [f for f in findings if isinstance(f, dict) and f.get("type") == "doctor_shopping"]
        if shopping:
            f = shopping[0]
            return f"**Doctor shopping flag**: {f.get('detail', '')} {f.get('recommendation', '')}"
        return "No doctor-shopping pattern was flagged in this scan."

    if body.agent_type == "clinical_safety" and any(w in q for w in ("interaction", "drug", "allergy")):
        relevant = [
            f for f in findings
            if isinstance(f, dict)
            and f.get("type") in ("drug_interaction", "allergy_conflict", "duplicate_medication")
        ]
        if relevant:
            lines = [f"- {f.get('title')}: {f.get('detail', '')}" for f in relevant[:3]]
            return "Relevant medication safety items:\n" + "\n".join(lines)

    count = len(findings)
    return (
        f"Your scan found {count} item(s) at **{risk}** risk. "
        f"{summary} "
        "Try asking: “What is my highest risk finding?” or “What should I do next?”"
    )


async def chat_with_agent(body: AgentChatRequest) -> AgentChatResponse:
    system = _build_system(body.agent_type, body.report_context)
    messages: list[dict[str, str]] = [{"role": "system", "content": system}]
    for turn in body.history[-8:]:
        messages.append({"role": turn.role, "content": turn.content[:2000]})
    messages.append({"role": "user", "content": body.message[:2000]})

    reply = _llm_chat(messages)
    if reply:
        return AgentChatResponse(reply=reply, used_ai=True)

    return AgentChatResponse(reply=_offline_reply(body), used_ai=False)
