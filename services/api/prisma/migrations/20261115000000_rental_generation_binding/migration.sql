-- Rental generation binding + one-open-rental invariant.
--
-- `software_licenses.current_rentee_id` identifies the renter, but a renter can
-- rent the same license again. Cleanup therefore needs the exact rental
-- generation, not just a matching user id. `current_rental_id` is that durable
-- pointer. Completion releases the license only when it still points at the
-- ending rental.
--
-- The partial unique index is intentionally not representable in schema.prisma:
-- PostgreSQL treats NULLs as distinct, so a regular composite unique index on
-- (license_id, ended_at) would allow many open rows. This index allows at most
-- one `ended_at IS NULL` row per license while preserving unlimited history.

-- Refuse to guess if existing data already contains the corruption this
-- migration is meant to prevent. An operator must decide which open rental is
-- real before the invariant can be installed.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "license_rentals"
    WHERE "ended_at" IS NULL
    GROUP BY "license_id"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION
      'cannot install one-open-rental invariant: a license has multiple open rentals; reconcile license_rentals first';
  END IF;
END $$;

ALTER TABLE "software_licenses"
  ADD COLUMN "current_rental_id" TEXT;

-- Backfill the generation pointer for existing open rentals. The guard above
-- ensures there is at most one candidate per license. Also repair the state
-- that the old unsafe owner release could leave behind: an open rental must
-- dominate a stale `available`/`paused` status, otherwise the pointer could
-- never be cleared by normal completion (which only releases `rented` rows).
UPDATE "software_licenses" AS l
SET "current_rental_id" = r."id",
    "current_rentee_id" = r."rentee_id",
    "status" = 'rented'
FROM (
  SELECT DISTINCT ON ("license_id") "id", "license_id", "rentee_id"
  FROM "license_rentals"
  WHERE "ended_at" IS NULL
  ORDER BY "license_id", "started_at" DESC, "id" DESC
) AS r
WHERE l."id" = r."license_id";

CREATE UNIQUE INDEX "software_licenses_current_rental_id_key"
  ON "software_licenses"("current_rental_id");

CREATE UNIQUE INDEX "license_rentals_one_open_per_license_key"
  ON "license_rentals"("license_id")
  WHERE "ended_at" IS NULL;

ALTER TABLE "software_licenses"
  ADD CONSTRAINT "software_licenses_current_rental_id_fkey"
  FOREIGN KEY ("current_rental_id") REFERENCES "license_rentals"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
