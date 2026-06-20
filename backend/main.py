"""
HealthNode Smart Ingestion API
POST /ingest — classify, extract, build graph, persist to Supabase.
"""

from __future__ import annotations

import os
from typing import Optional

from dotenv import load_dotenv

# Load .env BEFORE importing modules that read config at import time, and
# override any stale vars persisted in the shell session (e.g. old Ollama URL).
load_dotenv(override=True)

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from supabase import create_client

from src.services.document_text import (
    UnsupportedFileError,
    extract_text_from_upload,
)
from src.services.smart_ingestion import (
    IngestionResult,
    get_llm_runtime_info,
    ingest_graph_to_supabase,
    process_and_route_document,
    run_mock_integration_demo,
)

# Max upload size (bytes) — guards against oversized files. Default 15 MB.
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_BYTES", str(15 * 1024 * 1024)))

app = FastAPI(
    title="HealthNode Smart Ingestion",
    description="Medical document intelligence pipeline → 5-tier knowledge graph",
    version="1.0.0",
)

# The Expo app calls this API from devices on the LAN, so allow any origin.
# (The pipeline never trusts client-supplied auth here; persistence uses the
# service-role key server-side.)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class IngestRequest(BaseModel):
    raw_text: str = Field(..., min_length=1, description="OCR / pasted document text")
    patient_id: str = Field(..., description="Supabase auth user UUID")
    persist: bool = Field(True, description="Write graph + vault rows to Supabase")


class IngestResponse(BaseModel):
    result: IngestionResult
    persisted: bool = False


class IngestFileResponse(BaseModel):
    result: IngestionResult
    persisted: bool = False
    extracted_chars: int
    used_ocr: bool
    page_count: int


def _supabase():
    url = os.getenv("SUPABASE_URL") or os.getenv("EXPO_PUBLIC_SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_ANON_KEY")
    if not url or not key:
        return None
    return create_client(url, key)


@app.get("/health")
async def health():
    return {"status": "ok", **get_llm_runtime_info()}


@app.post("/ingest", response_model=IngestResponse)
async def ingest(body: IngestRequest):
    result = await process_and_route_document(body.raw_text, body.patient_id)

    if body.persist:
        client = _supabase()
        if client is None:
            raise HTTPException(
                status_code=503,
                detail="Supabase not configured (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY).",
            )
        await ingest_graph_to_supabase(result, client)

    return IngestResponse(result=result, persisted=body.persist)


@app.post("/ingest-file", response_model=IngestFileResponse)
async def ingest_file(
    file: UploadFile = File(...),
    patient_id: str = Form(...),
    persist: bool = Form(False),
):
    """
    Accept a PDF or photo, extract its text (with OCR for scans/photos), run the
    classify+extract pipeline, and return autofill-ready fields.

    By default ``persist`` is ``False`` so the mobile app can let the user review
    and confirm the extracted record before it is written to the vault.
    """
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File too large (limit {MAX_UPLOAD_BYTES // (1024 * 1024)} MB).",
        )

    try:
        extracted = extract_text_from_upload(
            data, filename=file.filename, content_type=file.content_type
        )
    except UnsupportedFileError as exc:
        raise HTTPException(status_code=415, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    if not extracted.text.strip():
        raise HTTPException(
            status_code=422,
            detail=(
                "No readable text found in the document. If it is a scanned PDF or "
                "photo, ensure Tesseract OCR is installed on the server."
            ),
        )

    result = await process_and_route_document(extracted.text, patient_id)

    persisted = False
    if persist:
        client = _supabase()
        if client is None:
            raise HTTPException(
                status_code=503,
                detail="Supabase not configured (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY).",
            )
        await ingest_graph_to_supabase(result, client)
        persisted = True

    return IngestFileResponse(
        result=result,
        persisted=persisted,
        extracted_chars=extracted.char_count,
        used_ocr=extracted.used_ocr,
        page_count=extracted.page_count,
    )


@app.get("/demo/mock-all")
async def demo_mock_all(patient_id: Optional[str] = None):
    """Run all four document-type pipelines with built-in mock samples (no LLM)."""
    pid = patient_id or "00000000-0000-0000-0000-000000000001"
    results = await run_mock_integration_demo(pid)
    return {"count": len(results), "results": results}
