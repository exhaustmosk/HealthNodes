# HealthNode Gatekeeper

Express (TypeScript) entry point for the secure access pipeline:

```
Medical Records (Locked)
  → Gatekeeper (headers + rate limit)
  → Patient Permission Verification (cryptographic signature)
  → Temporary Key Generation
  → AI Security Checks (hook)
  → Re-locking (downstream)
```

## Quick start

```bash
cd gatekeeper
cp .env.example .env   # set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
npm install
npm run dev
```

## Request contract

**POST** `/api/v1/medical-records/access`

| Header | Description |
|--------|-------------|
| `x-requester-id` | Registered hospital / pharmacy entity ID |
| `x-patient-id` | Patient UUID |
| `x-cryptographic-signature` | Base64 detached signature over canonical JSON body |

**Body** (signed by patient on-device):

```json
{
  "v": 1,
  "type": "access_grant",
  "patient_id": "<same as x-patient-id>",
  "requester_id": "<same as x-requester-id>",
  "accessScope": {
    "scopes": ["Prescriptions", "Lab Reports"],
    "denied_scopes": []
  },
  "issued_at": "2026-06-21T12:00:00.000Z",
  "expires_at": "2026-06-21T13:00:00.000Z",
  "nonce": "abc123..."
}
```

Signature algorithm is read from `profiles.key_algorithm` (default **Ed25519**, matching the mobile app). Also supports **RSA-SHA256** and **ECDSA-secp256k1**.

## Security properties

- **Fail closed** — missing headers, bad signatures, expired grants → `401`/`403` with generic messages.
- **Rate limited** — in-memory (dev) or **Redis** when `REDIS_URL` is set (production clusters).
- **AI security gate** — reads latest Clinical Safety + Fraud scans from Supabase; calls Python agents live when plaintext legacy records exist. Blocks access on **critical/high** risk.
- **No key leakage** — requesters never supply patient public keys; fetched server-side from Supabase.
- **Canonical JSON** — identical to `lib/crypto.ts` so mobile patient signatures verify here.

## Module map

| File | Role |
|------|------|
| `src/middleware/gatekeeper.ts` | Header validation |
| `src/middleware/createRateLimiter.ts` | Redis or in-memory rate limit factory |
| `src/middleware/redisRateLimiter.ts` | Production Redis rate limiter |
| `src/services/aiSecurityChecks.ts` | Clinical Safety + Fraud Pattern integration |
| `src/services/permissionVerification.ts` | Ed25519 / RSA / ECDSA verify |
| `src/services/patientKeyRepository.ts` | Load patient public key from Supabase |
| `src/pipeline/temporaryAccessKey.ts` | `generateTemporaryAccessKey()` + AI hook |
| `src/middleware/accessPipeline.ts` | Wires verification → key generation |
