-- Native DisFAP AI page.
--
-- * `sessions.ai_token_hash` / `ai_token_expires_at` bind a short-lived page
--   capability to one session. Only the hash is stored; the raw token lives in
--   the guest page URL fragment and is never sent to the web server.
-- * `software_licenses.ai_model` lets an `ai-native` listing pin a provider
--   model. `ai-native` listings have no application URL and always name a
--   provider.
-- * `ai_provider_keys` holds the owner's RSA-OAEP-sealed provider key.

ALTER TABLE "sessions"
  ADD COLUMN "ai_token_hash" TEXT,
  ADD COLUMN "ai_token_expires_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "sessions_ai_token_hash_key" ON "sessions"("ai_token_hash");

ALTER TABLE "software_licenses"
  ADD COLUMN "ai_model" TEXT;

ALTER TABLE "software_licenses"
  DROP CONSTRAINT IF EXISTS "software_licenses_listing_kind_check",
  DROP CONSTRAINT IF EXISTS "software_licenses_app_url_kind_check";

ALTER TABLE "software_licenses"
  ADD CONSTRAINT "software_licenses_listing_kind_check"
    CHECK ("listing_kind" IN ('software', 'custom-ai-app', 'ai-provider-seat', 'ai-native')),
  ADD CONSTRAINT "software_licenses_app_url_kind_check"
    CHECK (
      ("listing_kind" = 'software' AND "application_url" IS NULL AND "ai_provider" IS NULL AND "ai_model" IS NULL)
      OR ("listing_kind" = 'custom-ai-app' AND "application_url" IS NOT NULL AND "ai_provider" IS NULL AND "ai_model" IS NULL)
      OR ("listing_kind" = 'ai-provider-seat' AND "application_url" IS NOT NULL AND "ai_provider" IS NOT NULL AND "ai_model" IS NULL)
      OR ("listing_kind" = 'ai-native' AND "application_url" IS NULL AND "ai_provider" IS NOT NULL)
    );

CREATE TABLE "ai_provider_keys" (
    "id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "encrypted_key" JSONB NOT NULL,
    "key_fingerprint" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ai_provider_keys_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_provider_keys_provider_check" CHECK ("provider" IN ('chatgpt', 'gemini', 'claude'))
);

CREATE UNIQUE INDEX "ai_provider_keys_owner_id_provider_key"
  ON "ai_provider_keys"("owner_id", "provider");

CREATE INDEX "ai_provider_keys_owner_id_idx" ON "ai_provider_keys"("owner_id");
