-- Provider-seat listings point to a provider's sign-in page and are distinct
-- from owner-hosted custom AI apps. Provider identities remain external.
ALTER TABLE "software_licenses"
  ADD COLUMN "ai_provider" TEXT;

ALTER TABLE "software_licenses"
  DROP CONSTRAINT "software_licenses_listing_kind_check",
  DROP CONSTRAINT "software_licenses_app_url_kind_check";

ALTER TABLE "software_licenses"
  ADD CONSTRAINT "software_licenses_ai_provider_check"
    CHECK ("ai_provider" IS NULL OR "ai_provider" IN ('chatgpt', 'gemini', 'claude')),
  ADD CONSTRAINT "software_licenses_listing_kind_check"
    CHECK ("listing_kind" IN ('software', 'custom-ai-app', 'ai-provider-seat')),
  ADD CONSTRAINT "software_licenses_app_url_kind_check"
    CHECK (
      ("listing_kind" = 'software' AND "application_url" IS NULL AND "ai_provider" IS NULL)
      OR ("listing_kind" = 'custom-ai-app' AND "application_url" IS NOT NULL AND "ai_provider" IS NULL)
      OR ("listing_kind" = 'ai-provider-seat' AND "application_url" IS NOT NULL AND "ai_provider" IS NOT NULL)
    );
