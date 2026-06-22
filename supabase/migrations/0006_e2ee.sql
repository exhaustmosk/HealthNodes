-- ============================================================================
-- HealthNode — Migration 0006
-- End-to-End Encrypted Medical Data Storage
--
-- Vault records store ciphertext at rest. Per-record DEKs are wrapped with the
-- patient's PMK (on-device). On consent approval, DEKs are re-wrapped for the
-- grantee's X25519 encryption public key and stored on consent_tokens.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Encryption envelope columns on vault_records
-- ----------------------------------------------------------------------------
alter table public.vault_records
  add column if not exists wrapped_dek         text,   -- PMK-wrapped DEK (base64)
  add column if not exists dek_wrap_nonce      text,   -- nonce for PMK wrap (base64)
  add column if not exists encrypted_metadata  text,   -- XChaCha20 ciphertext of JSON metadata
  add column if not exists metadata_nonce      text,
  add column if not exists file_nonce          text,   -- nonce for encrypted file blob
  add column if not exists encryption_version  int not null default 0;
  -- 0 = legacy plaintext (pre-0006), 1 = XChaCha20-Poly1305 envelope

-- ----------------------------------------------------------------------------
-- 2. Grantee encryption keys on registered entities (X25519, public only)
-- ----------------------------------------------------------------------------
alter table public.registered_entities
  add column if not exists encryption_public_key       text,
  add column if not exists encryption_key_fingerprint  text;

-- ----------------------------------------------------------------------------
-- 3. Per-record DEK grants issued with a signed consent token
-- ----------------------------------------------------------------------------
alter table public.consent_tokens
  add column if not exists record_key_grants jsonb not null default '[]'::jsonb;
  -- [{ record_id, ephemeral_public_key, nonce, wrapped_dek }]
