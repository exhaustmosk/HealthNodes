import { INGEST_API_URL, isIngestConfigured } from "@/lib/config";

export type PickedDocument = {
  uri: string;
  name: string;
  mimeType: string;
};

export type AnalyzedRecordItem = {
  id: string;
  categorySlug: string;
  title: string;
  subtitle: string;
  provider: string;
  summary: string;
  tags: string[];
  sectionLabel: string;
  included: boolean;
};

export type DocumentAnalysis = {
  items: AnalyzedRecordItem[];
  documentType: string;
  isComposite: boolean;
  sectionLabels: string[];
  usedOcr: boolean;
  usedMock: boolean;
  extractedChars: number;
};

/** @deprecated Use DocumentAnalysis — kept for single-record manual entry compat */
export type AnalyzedDocument = AnalyzedRecordItem & {
  documentType: string;
  usedOcr: boolean;
  usedMock: boolean;
  extractedChars: number;
};

type VaultRecordApi = {
  category_slug: string;
  title: string;
  subtitle: string;
  provider: string;
  summary: string;
  tags: string[];
};

type IngestFileApiResponse = {
  result: {
    document_type: string;
    is_composite?: boolean;
    section_labels?: string[];
    vault_record: VaultRecordApi;
    vault_records?: VaultRecordApi[];
    used_mock: boolean;
  };
  extracted_chars: number;
  used_ocr: boolean;
  page_count: number;
};

export class IngestionError extends Error {}

const TIMEOUT_MS = 90_000;

function mapVaultRecord(
  vr: VaultRecordApi,
  index: number,
  sectionLabel: string,
): AnalyzedRecordItem {
  return {
    id: `item-${index}-${Date.now()}`,
    categorySlug: vr.category_slug,
    title: vr.title ?? "",
    subtitle: vr.subtitle ?? "",
    provider: vr.provider ?? "",
    summary: vr.summary ?? "",
    tags: vr.tags ?? [],
    sectionLabel,
    included: true,
  };
}

/**
 * Send a picked PDF/photo to the Python backend. Composite clinical bundles
 * return multiple vault record drafts (Rx, labs, allergies, etc.).
 */
export async function analyzeDocument(
  file: PickedDocument,
  patientId: string,
): Promise<DocumentAnalysis> {
  if (!isIngestConfigured) {
    throw new IngestionError(
      "Document AI backend isn't configured. Set EXPO_PUBLIC_INGEST_API_URL in .env to your PC's LAN IP (e.g. http://192.168.1.5:8000) and restart Expo.",
    );
  }

  const form = new FormData();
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
  const result = data.result;
  const records =
    result.vault_records && result.vault_records.length > 0
      ? result.vault_records
      : [result.vault_record];
  const labels = result.section_labels ?? [];

  const items = records.map((vr, i) =>
    mapVaultRecord(vr, i, labels[i] ?? `Section ${i + 1}`),
  );

  return {
    items,
    documentType: result.document_type,
    isComposite: Boolean(result.is_composite) || items.length > 1,
    sectionLabels: labels,
    usedOcr: data.used_ocr,
    usedMock: result.used_mock,
    extractedChars: data.extracted_chars,
  };
}
