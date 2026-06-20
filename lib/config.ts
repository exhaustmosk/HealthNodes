import Constants from "expo-constants";

const PLACEHOLDER_INGEST_URL = /192\.168\.1\.5|YOUR-PC-LAN-IP|placeholder/i;

function normalizeUrl(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/\/$/, "");
}

function resolveIngestApiUrl(): string {
  const fromExtra = normalizeUrl(
    Constants.expoConfig?.extra?.ingestApiUrl as string | undefined,
  );
  const fromEnv = normalizeUrl(process.env.EXPO_PUBLIC_INGEST_API_URL);

  for (const candidate of [fromExtra, fromEnv]) {
    if (candidate && !PLACEHOLDER_INGEST_URL.test(candidate)) {
      return candidate;
    }
  }

  return fromExtra || fromEnv;
}

/** Base URL of the Python smart-ingestion backend (PDF/photo analysis). */
export const INGEST_API_URL = resolveIngestApiUrl();

/** True when a backend URL is configured for document analysis. */
export const isIngestConfigured = Boolean(INGEST_API_URL);
