// @ts-nocheck
/**
 * Lab portal test requests (Tina Hong's change request, Dec 2026).
 *
 * A lab sees four statuses, laid over the longer internal workflow:
 *   Pending Approval  submitted, the lab has not reviewed it
 *   In Progress       the lab approved it, no report yet
 *   Completed         the report is uploaded
 *   Rejected          the lab rejected it, with a reason
 * FUZE does not approve a request before the lab sees it.
 */
import { prisma } from "@/lib/prisma";

export type LabStage = "PENDING_APPROVAL" | "IN_PROGRESS" | "COMPLETED" | "REJECTED";

export function labStage(tr: { status: string }): LabStage | null {
  if (tr.status === "REJECTED") return "REJECTED";
  if (["RESULTS_RECEIVED", "COMPLETE"].includes(tr.status)) return "COMPLETED";
  if (["SUBMITTED", "IN_PROGRESS"].includes(tr.status)) return "IN_PROGRESS";
  if (["PENDING_APPROVAL", "APPROVED", "ASSIGNED_TO_LAB"].includes(tr.status))
    return "PENDING_APPROVAL";
  return null; // DRAFT and CANCELLED are not the lab's to act on
}

export const OPEN_STATUSES = [
  "PENDING_APPROVAL",
  "APPROVED",
  "ASSIGNED_TO_LAB",
  "SUBMITTED",
  "IN_PROGRESS",
];
export const HISTORY_STATUSES = ["RESULTS_RECEIVED", "COMPLETE", "REJECTED"];

export const LAB_REQUEST_INCLUDE = {
  brand: { select: { id: true, name: true } },
  lab: { select: { id: true, name: true } },
  fabric: {
    select: {
      id: true,
      fuzeNumber: true,
      customerCode: true,
      factoryCode: true,
      factory: { select: { id: true, name: true } },
    },
  },
  submission: {
    select: {
      id: true,
      factoryFabricCode: true,
      customerFabricCode: true,
      factory: { select: { id: true, name: true } },
    },
  },
  lines: {
    select: { id: true, testType: true, testMethod: true, organisms: true, washCount: true },
  },
  resultRows: { orderBy: { sortOrder: "asc" } },
  reportDocuments: {
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, filename: true, createdAt: true },
  },
};

/** The mill's own fabric number first; the internal FUZE number only as a last resort. */
export function millFabricCode(tr: any): string | null {
  return (
    tr.factoryFabricCode ||
    tr.submission?.factoryFabricCode ||
    tr.fabric?.factoryCode ||
    tr.customerFabricCode ||
    tr.submission?.customerFabricCode ||
    tr.fabric?.customerCode ||
    (tr.fabric?.fuzeNumber ? `FUZE ${tr.fabric.fuzeNumber}` : null)
  );
}

export function testsText(tr: any): string {
  const parts = (tr.lines || []).map((l: any) => {
    const name = l.testMethod || String(l.testType || "").replace(/_/g, " ");
    return l.washCount != null ? `${name} (${l.washCount}w)` : name;
  });
  return [...new Set(parts.filter(Boolean))].join(", ");
}

export function rowView(r: any) {
  return {
    id: r.id,
    method: r.method,
    condition: r.condition,
    value: r.value,
    valueText: r.valueText,
    unit: r.unit,
    verdict: r.verdict,
  };
}

/** One line for a list: "PASS 4/4", "FAIL 3/4", or "Ag 12.3 ppm" for a single value. */
export function resultSummary(rows: any[]): {
  text: string;
  tone: "pass" | "fail" | "value" | "none";
} {
  if (!rows?.length) return { text: "", tone: "none" };
  const judged = rows.filter((r) => r.verdict === "PASS" || r.verdict === "FAIL");
  if (judged.length) {
    const pass = judged.filter((r) => r.verdict === "PASS").length;
    return pass === judged.length
      ? { text: `PASS ${pass}/${judged.length}`, tone: "pass" }
      : { text: `FAIL ${pass}/${judged.length}`, tone: "fail" };
  }
  if (rows.length === 1) {
    const r = rows[0];
    const label = r.condition || (/icp/i.test(r.method) ? "Ag" : r.method);
    const v = r.valueText || (r.value != null ? String(r.value) : "");
    return { text: [label, v, r.unit].filter(Boolean).join(" "), tone: "value" };
  }
  return { text: `${rows.length} values`, tone: "value" };
}

export function requestView(tr: any) {
  const rows = (tr.resultRows || []).map(rowView);
  return {
    id: tr.id,
    serialNumber: tr.serialNumber,
    poNumber: tr.poNumber,
    stage: labStage(tr),
    lab: tr.lab?.name || null,
    brand: tr.brand?.name || null,
    mill: tr.fabric?.factory?.name || tr.submission?.factory?.name || null,
    fabric: millFabricCode(tr),
    tests: testsText(tr),
    lines: tr.lines || [],
    requestDate: tr.requestedAt || tr.poDate || tr.createdAt,
    labReceivedAt: tr.labReceivedAt,
    estimatedReadyAt: tr.estimatedCompletionDate,
    labReportNumber: tr.labReportNumber,
    estimatedCost: tr.estimatedCost,
    currency: tr.currency,
    specialInstructions: tr.specialInstructions,
    rejectionReason: tr.labRejectionReason,
    rejectedAt: tr.labRejectedAt,
    completedAt: tr.actualCompletionDate,
    results: rows,
    summary: resultSummary(rows),
    reports: tr.reportDocuments || [],
  };
}

/** Lab logins are held to their own lab; FUZE staff may look at any lab. */
export function labAccess(user: any, askedLabId?: string | null) {
  if (!user) return { error: "Unauthorized", status: 401 };
  if (["ADMIN", "EMPLOYEE"].includes(user.role)) return { labId: askedLabId || null, staff: true };
  if (["LAB_USER", "LAB_MANAGER"].includes(user.role) && user.labId)
    return { labId: user.labId, staff: false };
  return { error: "Lab access required", status: 403 };
}

/* ── Result rows → the records behind the Tests, fabric and brand pages ── */

export function testTypeOfMethod(method: string): string {
  const m = String(method || "");
  if (/icp/i.test(m)) return "ICP";
  if (
    /aatcc\s*-?\s*(100|147)|iso\s*-?\s*20743|jis\s*l?\s*-?\s*1902|e\s*-?2149|antibac|antimicrob/i.test(
      m,
    )
  )
    return "ANTIBACTERIAL";
  if (/aatcc\s*-?\s*30|iso\s*-?\s*13629|astm\s*g\s*-?21|fung|mold|mildew/i.test(m)) return "FUNGAL";
  if (/iso\s*-?\s*17299|odou?r|deodor/i.test(m)) return "ODOR";
  if (/aatcc\s*-?\s*183|upf|\buv\b/i.test(m)) return "UV";
  return "OTHER";
}

export function washCountOf(condition: string | null): number | null {
  const c = String(condition || "");
  const m = c.match(
    /(\d+)\s*(?:x\s*)?(?:home\s*)?(?:wash(?:es|ed)?|launder(?:ing|ings)?|hl\b|cycles?|w\b)/i,
  );
  if (m) return parseInt(m[1], 10);
  if (/unwashed|before\s*wash|original|as\s*received/i.test(c)) return 0;
  return null;
}

export function organismOf(condition: string | null): string | null {
  const c = String(condition || "")
    .replace(
      /(\d+)\s*(?:x\s*)?(?:home\s*)?(?:wash(?:es|ed)?|launder(?:ing|ings)?|hl\b|cycles?|w\b)/gi,
      "",
    )
    .replace(/unwashed|before\s*wash|after\s*wash|original|as\s*received/gi, "")
    .replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g, "")
    .trim();
  return c || null;
}

/**
 * Turn a completed request's result rows into TestRun records, one per test
 * type and wash count (antibacterial runs hold two organisms each, as the
 * existing result table does). Returns the ids created.
 */
/**
 * Test records reach the Tests, fabric and brand pages through a
 * FabricSubmission. Most test requests were made without one (41 of 63 in
 * Dec 2026), so find the submission for this brand, mill and fabric, or make
 * it, and keep it on the request. Same matching as /api/tests/confirm.
 */
export async function ensureSubmission(tx: any, tr: any): Promise<string | null> {
  if (tr.submissionId) return tr.submissionId;
  const brandId = tr.brandId || null;
  const fabricId = tr.fabricId || null;
  const factoryId = tr.fabric?.factory?.id || null;
  if (!brandId && !fabricId && !factoryId) return null;
  let sub = await tx.fabricSubmission.findFirst({
    where: { brandId, factoryId, fabricId },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!sub) {
    const data: any = {};
    if (brandId) data.brandId = brandId;
    if (factoryId) data.factoryId = factoryId;
    if (fabricId) data.fabricId = fabricId;
    if (tr.fabric?.fuzeNumber) data.fuzeFabricNumber = tr.fabric.fuzeNumber;
    sub = await tx.fabricSubmission.create({ data, select: { id: true } });
  }
  await tx.testRequest.update({ where: { id: tr.id }, data: { submissionId: sub.id } });
  return sub.id;
}

export async function createTestRunsFromRows(tx: any, tr: any, rows: any[], documentId: string) {
  const submissionId = await ensureSubmission(tx, tr);
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const type = testTypeOfMethod(r.method);
    const wash = washCountOf(r.condition);
    const key = `${type}|${wash ?? ""}|${String(r.method).trim().toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const chunks: { type: string; wash: number | null; rows: any[] }[] = [];
  for (const [key, list] of groups) {
    const [type, wash] = key.split("|");
    const w = wash === "" ? null : parseInt(wash, 10);
    if (type === "ANTIBACTERIAL")
      for (let i = 0; i < list.length; i += 2)
        chunks.push({ type, wash: w, rows: list.slice(i, i + 2) });
    else if (type === "ICP") for (const r of list) chunks.push({ type, wash: w, rows: [r] });
    else chunks.push({ type, wash: w, rows: list });
  }
  const ids: string[] = [];
  let n = 0;
  for (const g of chunks) {
    n++;
    const run = await tx.testRun.create({
      data: {
        submissionId,
        labId: tr.labId || null,
        projectId: tr.projectId || null,
        testType: g.type,
        testMethodRaw: g.rows[0].method,
        testMethodStd: g.rows[0].method,
        testReportNumber: tr.labReportNumber || null,
        testDate: new Date(),
        washCount: g.wash,
        testNumberInReport: n,
        raw: {
          source: "lab-portal",
          testRequestId: tr.id,
          serialNumber: tr.serialNumber,
          rows: g.rows.map(rowView),
        },
      },
    });
    ids.push(run.id);
    if (g.type === "ICP") {
      const r = g.rows[0];
      const gold = /\bau\b|gold/i.test(r.condition || "");
      await tx.icpResult.create({
        data: {
          testRunId: run.id,
          ...(gold
            ? { auValue: r.value, auRaw: r.valueText || null }
            : { agValue: r.value, agRaw: r.valueText || null }),
          unit: r.unit || null,
        },
      });
    } else if (g.type === "ANTIBACTERIAL") {
      const [a, b] = g.rows;
      const judged = g.rows.filter((r) => r.verdict === "PASS" || r.verdict === "FAIL");
      await tx.antibacterialResult.create({
        data: {
          testRunId: run.id,
          organism1: organismOf(a.condition),
          organism1Raw: a.condition || null,
          result1: a.value,
          result1Raw: a.valueText || null,
          organism2: b ? organismOf(b.condition) : null,
          organism2Raw: b ? b.condition || null : null,
          result2: b ? b.value : null,
          result2Raw: b ? b.valueText || null : null,
          pass: judged.length ? judged.every((r) => r.verdict === "PASS") : null,
        },
      });
    }
    await tx.testResultRow.updateMany({
      where: { id: { in: g.rows.map((r) => r.id) } },
      data: { testRunId: run.id },
    });
    // Tie the request's own lines to the run, so tracking and reports follow.
    const line = (tr.lines || []).find(
      (l: any) => String(l.testType) === g.type && (l.washCount ?? null) === (g.wash ?? null),
    );
    if (line)
      await tx.testRequestLine.update({
        where: { id: line.id },
        data: { testRunId: run.id, status: "COMPLETE" },
      });
  }
  if (ids.length)
    await tx.document.update({ where: { id: documentId }, data: { testRunId: ids[0] } });
  return ids;
}

/** Clean what a lab typed into the result table. Rows with no method are dropped. */
export function cleanRows(input: any): any[] {
  if (!Array.isArray(input)) return [];
  return input
    .slice(0, 60)
    .map((r, i) => {
      const method = String(r?.method || "")
        .trim()
        .slice(0, 120);
      const valueText = r?.value == null ? "" : String(r.value).trim().slice(0, 40);
      const num = parseFloat(valueText.replace(/[<>≤≥~,%\s]/g, ""));
      const verdict = ["PASS", "FAIL", "NA"].includes(String(r?.verdict || "").toUpperCase())
        ? String(r.verdict).toUpperCase()
        : null;
      return {
        sortOrder: i,
        method,
        condition:
          String(r?.condition || "")
            .trim()
            .slice(0, 160) || null,
        value: isNaN(num) ? null : num,
        valueText: valueText || null,
        unit:
          String(r?.unit || "")
            .trim()
            .slice(0, 20) || null,
        verdict,
      };
    })
    .filter((r) => r.method && r.valueText);
}
