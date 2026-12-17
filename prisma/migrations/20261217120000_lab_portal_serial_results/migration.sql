-- Lab portal change request (Tina Hong, Dec 2026).
-- Additive only: no column or row is dropped or rewritten, poNumber is kept.

-- 1. Test request: serial number and the fields a lab fills in.
ALTER TABLE "TestRequest"
  ADD COLUMN "serialNumber" TEXT,
  ADD COLUMN "labReceivedAt" TIMESTAMP(3),
  ADD COLUMN "labReportNumber" TEXT;

-- 2. Serial counter, one row per year.
CREATE TABLE "TestSerialCounter" (
  "year" INTEGER NOT NULL,
  "last" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "TestSerialCounter_pkey" PRIMARY KEY ("year")
);

-- 3. Number the existing requests in order of creation, per year.
WITH numbered AS (
  SELECT id,
         EXTRACT(YEAR FROM "createdAt")::int AS y,
         ROW_NUMBER() OVER (PARTITION BY EXTRACT(YEAR FROM "createdAt") ORDER BY "createdAt", id) AS rn
  FROM "TestRequest"
)
UPDATE "TestRequest" t
SET "serialNumber" = 'FT-' || numbered.y || '-' || LPAD(numbered.rn::text, 5, '0')
FROM numbered
WHERE numbered.id = t.id AND t."serialNumber" IS NULL;

INSERT INTO "TestSerialCounter" ("year", "last")
SELECT EXTRACT(YEAR FROM "createdAt")::int, COUNT(*)::int FROM "TestRequest" GROUP BY 1;

CREATE UNIQUE INDEX "TestRequest_serialNumber_key" ON "TestRequest"("serialNumber");

-- 4. Every new request gets the next serial, whichever screen creates it.
CREATE OR REPLACE FUNCTION fuze_assign_test_serial() RETURNS trigger AS $$
DECLARE
  y integer;
  n integer;
BEGIN
  IF NEW."serialNumber" IS NULL THEN
    y := EXTRACT(YEAR FROM COALESCE(NEW."createdAt", now()))::int;
    INSERT INTO "TestSerialCounter" ("year", "last") VALUES (y, 1)
    ON CONFLICT ("year") DO UPDATE SET "last" = "TestSerialCounter"."last" + 1
    RETURNING "last" INTO n;
    NEW."serialNumber" := 'FT-' || y || '-' || LPAD(n::text, 5, '0');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "TestRequest_assign_serial"
BEFORE INSERT ON "TestRequest"
FOR EACH ROW EXECUTE FUNCTION fuze_assign_test_serial();

-- 5. Result rows: one report, many rows.
CREATE TABLE "TestResultRow" (
  "id" TEXT NOT NULL,
  "testRequestId" TEXT NOT NULL,
  "testRunId" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "method" TEXT NOT NULL,
  "condition" TEXT,
  "value" DOUBLE PRECISION,
  "valueText" TEXT,
  "unit" TEXT,
  "verdict" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TestResultRow_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TestResultRow_testRequestId_fkey" FOREIGN KEY ("testRequestId") REFERENCES "TestRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TestResultRow_testRunId_fkey" FOREIGN KEY ("testRunId") REFERENCES "TestRun"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "TestResultRow_testRequestId_idx" ON "TestResultRow"("testRequestId");
CREATE INDEX "TestResultRow_testRunId_idx" ON "TestResultRow"("testRunId");

-- 6. A report file can belong to a test request.
ALTER TABLE "Document" ADD COLUMN "testRequestId" TEXT;
ALTER TABLE "Document"
  ADD CONSTRAINT "Document_testRequestId_fkey" FOREIGN KEY ("testRequestId") REFERENCES "TestRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Document_testRequestId_idx" ON "Document"("testRequestId");
