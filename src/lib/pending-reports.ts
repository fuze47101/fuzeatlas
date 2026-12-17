// @ts-nocheck
/**
 * Reports waiting to be imported.
 *
 * A lab or staff member uploads a report PDF. /api/tests/upload stores it as a
 * Document and tries to read it, but nothing becomes a test until someone
 * confirms it and assigns the brand, mill and fabric. Until Dec 2026 a report
 * that was not confirmed on the spot had no queue and no owner: the lab was
 * told "an admin will review", the only email went to one inbox, and its
 * button pointed at a page that did not exist. 192 reports piled up.
 *
 * This module is the single definition of "waiting", who reviews, and how a
 * stored PDF is read again.
 */
import { prisma } from "@/lib/prisma";
import { downloadFromS3, isS3Configured } from "@/lib/s3";
import { parseKnownLabReport } from "@/lib/parsers/knownLabReports";

export const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || "https://fuzeatlas.com";

/** A stored report PDF that is not attached to a test or anything else. */
export const PENDING_REPORT_WHERE = {
  kind: "REPORT",
  testRunId: null,
  submissionId: null,
  sowId: null,
  redRoverTargetId: null,
  testRequestId: null,
  deletedAt: null,
};

/**
 * Who is told when a report arrives and who gets the daily list. Tina Hong
 * supervises the queue; Kaylee Pace is second. Override with
 * REPORT_REVIEW_EMAILS (comma separated) without a deploy.
 */
export function reportReviewerEmails(): string[] {
  return (process.env.REPORT_REVIEW_EMAILS || "tina@fuze47.com,kaylee@fuze47.com")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function esc(s: any): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** The compact record of what was read, kept on Document.raw.parse. */
export function buildParseSummary(input: {
  parsed?: any;
  itsReport?: any;
  parser?: string | null;
  parseError?: string | null;
}) {
  const { parsed, itsReport, parseError } = input;
  if (itsReport) {
    const h = itsReport.header || {};
    return {
      parser: "its-taiwan",
      testType: "ANTIBACTERIAL",
      testReportNumber: h.reportNumber || null,
      labName: h.labName || "Intertek",
      testDate: h.dateIssued || null,
      testMethodStd: itsReport.tests?.[0]?.testMethod || null,
      tests: Array.isArray(itsReport.tests) ? itsReport.tests.length : 0,
      confidence: itsReport.tests?.[0]?.confidence ?? null,
      icp: [],
      meta: {},
      warnings: [],
      scannedAt: new Date().toISOString(),
    };
  }
  if (parsed) {
    return {
      parser: input.parser || parsed.parser || "generic",
      testType: parsed.testType || null,
      testReportNumber: parsed.testReportNumber || null,
      labName: parsed.labName || null,
      testDate: parsed.testDate || null,
      testMethodStd: parsed.testMethodStd || null,
      fabricInfo: parsed.fabricInfo || null,
      confidence: parsed.confidence ?? null,
      icp: (parsed.icpResults || []).map((r) => ({ metal: r.metal, value: r.value, unit: r.unit })),
      meta: parsed.meta || {},
      warnings: (parsed.warnings || []).slice(0, 6),
      scannedAt: new Date().toISOString(),
    };
  }
  return {
    parser: null,
    testType: null,
    confidence: 0,
    icp: [],
    meta: {},
    warnings: parseError ? [parseError] : [],
    scannedAt: new Date().toISOString(),
  };
}

export async function saveParseSummary(documentId: string, summary: any) {
  const cur = await prisma.document.findUnique({
    where: { id: documentId },
    select: { raw: true },
  });
  const raw = cur?.raw && typeof cur.raw === "object" && !Array.isArray(cur.raw) ? cur.raw : {};
  await prisma.document.update({
    where: { id: documentId },
    data: { raw: { ...raw, parse: summary } },
  });
}

/** Bytes of a stored document, from S3 or the dev base64 fallback. */
export async function readDocumentBuffer(doc: {
  key?: string | null;
  url?: string | null;
}): Promise<Buffer> {
  if (doc.key && isS3Configured()) return downloadFromS3(doc.key);
  if (doc.url && doc.url.startsWith("data:"))
    return Buffer.from(doc.url.split(",")[1] || "", "base64");
  throw new Error("No stored file for this document");
}

export async function extractPdfText(buffer: Buffer): Promise<string> {
  const pdfParse = (await import("pdf-parse")).default;
  const data = await pdfParse(buffer);
  return data.text;
}

/**
 * Read one stored report with the exact-layout parsers and keep the result on
 * the document. Reports in other layouts are marked as scanned with no result;
 * they are read in full (generic parser, AI vision) when a reviewer opens them.
 */
export async function scanPendingDocument(documentId: string) {
  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    select: { id: true, key: true, url: true, filename: true },
  });
  if (!doc) return { ok: false, error: "Document not found" };
  let summary;
  try {
    const text = await extractPdfText(await readDocumentBuffer(doc));
    const known = parseKnownLabReport(text);
    summary = known
      ? buildParseSummary({ parsed: known, parser: known.parser })
      : { ...buildParseSummary({}), head: text.replace(/\s+/g, " ").trim().slice(0, 160) };
  } catch (e: any) {
    summary = buildParseSummary({ parseError: `Could not read the PDF: ${e?.message || e}` });
  }
  await saveParseSummary(doc.id, summary);
  return { ok: true, id: doc.id, summary };
}

/** Everything the queue page needs, newest first. */
export async function listPendingReports() {
  const docs = await prisma.document.findMany({
    where: PENDING_REPORT_WHERE,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      filename: true,
      sizeBytes: true,
      createdAt: true,
      labId: true,
      raw: true,
    },
  });
  const rawOf = (d) => (d.raw && typeof d.raw === "object" && !Array.isArray(d.raw) ? d.raw : {});
  const labIds = [...new Set(docs.map((d) => d.labId || rawOf(d).uploaderLabId).filter(Boolean))];
  const userIds = [...new Set(docs.map((d) => rawOf(d).uploaderUserId).filter(Boolean))];
  const names = [...new Set(docs.map((d) => d.filename).filter(Boolean))];
  const reportNos = [...new Set(docs.map((d) => rawOf(d).parse?.testReportNumber).filter(Boolean))];
  const [labs, users, linkedNames, linkedRuns] = await Promise.all([
    labIds.length
      ? prisma.lab.findMany({ where: { id: { in: labIds } }, select: { id: true, name: true } })
      : [],
    userIds.length
      ? prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true, email: true },
        })
      : [],
    names.length
      ? prisma.document.findMany({
          where: { filename: { in: names }, testRunId: { not: null }, deletedAt: null },
          select: { filename: true, testRunId: true },
        })
      : [],
    reportNos.length
      ? prisma.testRun.findMany({
          where: { testReportNumber: { in: reportNos } },
          select: { id: true, testReportNumber: true },
        })
      : [],
  ]);
  const labName = new Map(labs.map((l) => [l.id, l.name]));
  const userBy = new Map(users.map((u) => [u.id, u]));
  const loadedByName = new Map(linkedNames.map((d) => [d.filename, d.testRunId]));
  const loadedByNo = new Map(linkedRuns.map((t) => [t.testReportNumber, t.id]));

  // Among the waiting reports themselves: the same report uploaded twice.
  const seen = new Map();
  const ordered = [...docs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const repeatOf = new Map();
  for (const d of ordered) {
    const key = rawOf(d).parse?.testReportNumber || `file:${d.filename}:${d.sizeBytes}`;
    if (seen.has(key)) repeatOf.set(d.id, seen.get(key));
    else seen.set(key, d.id);
  }

  const now = Date.now();
  return docs.map((d) => {
    const raw = rawOf(d);
    const lab = d.labId || raw.uploaderLabId || null;
    const u = raw.uploaderUserId ? userBy.get(raw.uploaderUserId) : null;
    const parse = raw.parse || null;
    const existingTestId =
      (parse?.testReportNumber && loadedByNo.get(parse.testReportNumber)) ||
      loadedByName.get(d.filename) ||
      null;
    return {
      id: d.id,
      filename: d.filename,
      sizeBytes: d.sizeBytes,
      createdAt: d.createdAt,
      daysWaiting: Math.floor((now - d.createdAt.getTime()) / 86400000),
      labId: lab,
      labName: lab ? labName.get(lab) || null : null,
      uploaderName: u?.name || null,
      uploaderEmail: u?.email || null,
      uploaderRole: raw.uploaderRole || null,
      parse,
      existingTestId,
      repeatOf: repeatOf.get(d.id) || null,
      downloadUrl: `/api/documents/${d.id}/download`,
    };
  });
}

/** One email to the reviewers the moment a report lands. */
export async function notifyReviewersOfUpload(p: {
  documentId: string;
  filename: string;
  uploaderName?: string | null;
  uploaderEmail?: string | null;
  labName?: string | null;
  summary?: any;
  reason?: string | null;
}) {
  try {
    const { sendEmail } = await import("@/lib/email");
    const to = reportReviewerEmails();
    if (!to.length) return;
    const s = p.summary || {};
    const icp = (s.icp || [])
      .filter((r) => r.value != null)
      .map((r) => `${r.metal} ${r.value} ${r.unit}`)
      .join(", ");
    const row = (k, v) =>
      v
        ? `<tr><td style="padding:4px 8px;color:#64748b;white-space:nowrap">${k}</td><td style="padding:4px 8px">${esc(v)}</td></tr>`
        : "";
    const from = [p.labName, p.uploaderName || p.uploaderEmail].filter(Boolean).join(" · ");
    const url = `${APP_URL}/admin/pending-reports?doc=${encodeURIComponent(p.documentId)}`;
    const html = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:560px;color:#0f172a">
        <h2 style="margin:0 0 8px">A test report was uploaded</h2>
        <p style="margin:0 0 14px;color:#475569">It is stored but is not a test yet. Review it and assign the brand, mill and fabric so it shows in Atlas.</p>
        <table style="border-collapse:collapse;width:100%;font-size:14px">
          ${row("File", p.filename)}
          ${row("From", from || "(not recorded)")}
          ${row("Report no.", s.testReportNumber)}
          ${row("Test", [s.testType, s.testMethodStd].filter(Boolean).join(" · "))}
          ${row("Result", icp)}
          ${row("Applicant", s.meta?.applicant)}
          ${row("Fabric", s.meta?.fabricCode)}
          ${row("Note", p.reason)}
        </table>
        <a href="${url}" style="display:inline-block;margin-top:16px;padding:10px 18px;background:#00b4c3;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold">Review and import</a>
        <p style="margin-top:16px;font-size:12px;color:#94a3b8">Sent to the report reviewers. The full list is at ${APP_URL}/admin/pending-reports.</p>
      </div>`;
    await sendEmail({ to, subject: `Test report to review: ${p.filename}`, html });
  } catch (e) {
    console.error("[pending-reports] notifyReviewersOfUpload failed:", e);
  }
}
