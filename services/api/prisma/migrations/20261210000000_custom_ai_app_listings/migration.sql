-- Custom AI app listing metadata is public configuration, not a credential.
-- Keep it separate from the opaque encrypted guest-login payload.
ALTER TABLE "software_licenses"
  ADD COLUMN "listing_kind" TEXT NOT NULL DEFAULT 'software',
  ADD COLUMN "application_url" TEXT,
  ADD COLUMN "study_id" TEXT;

ALTER TABLE "software_licenses"
  ADD CONSTRAINT "software_licenses_listing_kind_check"
    CHECK ("listing_kind" IN ('software', 'custom-ai-app')),
  ADD CONSTRAINT "software_licenses_app_url_kind_check"
    CHECK (
      ("listing_kind" = 'custom-ai-app' AND "application_url" IS NOT NULL)
      OR ("listing_kind" = 'software' AND "application_url" IS NULL)
    );

CREATE INDEX "software_licenses_study_id_idx" ON "software_licenses"("study_id");
