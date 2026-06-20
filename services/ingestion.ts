import { INGEST_API_URL, isIngestConfigured } from "@/lib/config";

export type PickedDocument = {
  uri: string;
  name: string;
  mimeType: string;
};

export type AnalyzedDocument = {
  categorySlug: string;
  title: string;
  subtitle: string;
  provider: string;
  summary: string;
  tags: string[];
  documentType: string;
  usedOcr: boolean;
  usedMock: boolean;
  extractedChars: number;
};

type IngestFileApiResponse = {
  result: {
    document_type: string;
    vault_record: {
      category_slug: string;
      title: string;
      subtitle: string;
      provider: string;
      summary: string;
      tags: string[];
    };
    used_mock: boolean;
  };
  extracted_chars: number;
  used_ocr: boolean;
  page_count: number;
};

export class IngestionError extends Error {}

const TIMEOUT_MS = 60_000;

/**
 * Send a picked PDF/photo to the Python backend, which extracts text (with OCR
 * for scans/photos), classifies it, and returns autofill-ready fields.
 */
export async function analyzeDocument(
  file: PickedDocument,
  patientId: string,
): Promise<AnalyzedDocument> {
  if (!isIngestConfigured) {
    throw new IngestionError(
      "Document AI backend isn't configured. Set EXPO_PUBLIC_INGEST_API_URL in .env to your PC's LAN IP (e.g. http://192.168.1.5:8000) and restart Expo.",
    );
  }

  const form = new FormData();
  // React Native FormData file shape.
  form.append("file", {
    uri: file.uri,
    name: file.name,
    type: file.mimeType,
  } as unknown as Blob);
  form.append("patient_id", patientId);
  form.append("persist", "false");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${INGEST_API_URL}/ingest-file`, {
      method: "POST",
      body: form,
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === "AbortError") {
      throw new IngestionError(
        "Analysis timed out. The document may be large, or the AI model is slow to respond.",
      );
    }
    throw new IngestionError(
      `Can't reach the document AI backend at ${INGEST_API_URL}. ` +
        "Make sure it's running (uvicorn main:app --host 0.0.0.0 --port 8000) and your phone is on the same Wi-Fi.",
    );
  }
  clearTimeout(timer);

  if (!response.ok) {
    let detail = `Server responded ${response.status}.`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      /* non-JSON error body */
    }
    throw new IngestionError(detail);
  }

  const data = (await response.json()) as IngestFileApiResponse;
  const vr = data.result.vault_record;

  return {
    categorySlug: vr.category_slug,
    title: vr.title ?? "",
    subtitle: vr.subtitle ?? "",
    provider: vr.provider ?? "",
    summary: vr.summary ?? "",
    tags: vr.tags ?? [],
    documentType: data.result.document_type,
    usedOcr: data.used_ocr,
    usedMock: data.result.used_mock,
    extractedChars: data.extracted_chars,
  };
}
