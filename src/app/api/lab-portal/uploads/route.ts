// @ts-nocheck
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { PENDING_REPORT_WHERE } from "@/lib/pending-reports";
import {
  HISTORY_STATUSES,
  LAB_REQUEST_INCLUDE,
  OPEN_STATUSES,
  createTestRunsFromRows,
  labAccess,
  labStage,
  requestView,
  resultSummary,
} from "@/lib/lab-requests";

export const maxDuration = 60;

/**
 * Lab portal › Upload History (Tina Hong's change request, Dec 2026).
 *
 * GET  /api/lab-portal/uploads
 *   history     Completed and Rejected test requests, newest first
 *   earlier     reports filed before serial numbers existed: linked to a test
 *               record but to no request. Kept in the list so a lab does not
 *               lose sight of its own history.
 *   unlinked    reports linked to nothing. The lab assigns each to a serial number.
 *   assignable  the lab's requests a report can be assigned to
 *
 * POST /api/lab-portal/uploads  { documentId, testRequestId }
 *   Assigns an unlinked report to a request. An In Progress request with a
 *   report number and results is completed by it, exactly as an upload from
 *   the request page would. A Completed request takes it as a further file.
 *
 * Nothing is deleted on either path.
 */

const EARLIER_INCLUDE = {
  lab: { select: { id: true, name: true } },
  testRun: {
    select: {
      id: true,
      testType: true,
      testMethodStd: true,
      testMethodRaw: true,
      testReportNumber: true,
      fuzeInternalReportNumber: true,
      washCount: true,
      icpResult: true,
      abResult: {
        select: {
          organism1: true,
          organism2: true,
          result1: true,
          result2: true,
          result1Raw: true,
          result2Raw: true,
          organism: true,
          percentReduction: true,
          pass: true,
        },
      },
      fungalResult: true,
      odorResult: true,
      submission: {
        select: {
          fuzeFabricNumber: true,
          customerFabricCode: true,
          factoryFabricCode: true,
          brand: { select: { name: true } },
          factory: { select: { name: true } },
          fabric: {
            select: {
              fuzeNumber: true,
              customerCode: true,
              factoryCode: true,
              factory: { select: { name: true } },
            },
          },
        },
      },
    },
  },
};

function verdictOf(pass: boolean | null | undefined) {
  return pass === true ? "PASS" : pass === false ? "FAIL" : null;
}

/** Result rows for a report filed the old way, read from the test record behind it. */
function rowsOfRun(run: any): any[] {
  if (!run) return [];
  const method = run.testMethodStd || run.testMethodRaw || String(run.testType || "");
  const wash = run.washCount != null ? `${run.washCount} washes` : null;
  const rows: any[] = [];
  const push = (r: any) =>
    rows.push({ id: `${run.id}-${rows.length}`, method, unit: null, verdict: null, ...r });
  if (run.icpResult) {
    const i = run.icpResult;
    if (i.agValue != null || i.agRaw)
      push({
        condition: ["Ag", wash].filter(Boolean).join(", "),
        value: i.agValue,
        valueText: i.agRaw,
        unit: i.unit,
      });
    if (i.auValue != null || i.auRaw)
      push({
        condition: ["Au", wash].filter(Boolean).join(", "),
        value: i.auValue,
        valueText: i.auRaw,
        unit: i.unit,
      });
  }
  if (run.abResult) {
    const a = run.abResult;
    const v = verdictOf(a.pass);
    if (a.organism1 || a.result1 != null || a.result1Raw)
      push({
        condition: [a.organism1, wash].filter(Boolean).join(", ") || null,
        value: a.result1,
        valueText: a.result1Raw,
        verdict: v,
      });
    if (a.organism2 || a.result2 != null || a.result2Raw)
      push({
        condition: [a.organism2, wash].filter(Boolean).join(", ") || null,
        value: a.result2,
        valueText: a.result2Raw,
        verdict: v,
      });
    if (!rows.length && (a.percentReduction != null || v))
      push({
        condition: [a.organism, wash].filter(Boolean).join(", ") || null,
        value: a.percentReduction,
        unit: a.percentReduction != null ? "%" : null,
        verdict: v,
      });
  }
  if (run.fungalResult)
    push({
      condition: wash,
      value: null,
      valueText: run.fungalResult.writtenResult,
      verdict: verdictOf(run.fungalResult.pass),
    });
  if (run.odorResult)
    push({
      condition: [run.odorResult.testedOdor, wash].filter(Boolean).join(", ") || null,
      value: null,
      valueText: run.odorResult.result,
      verdict: verdictOf(run.odorResult.pass),
    });
  return rows;
}

function scope(access: any) {
  if (access.labId) return access.labId;
  if (!access.staff) return "__none__";
  return { not: null };
}

export async function GET(req: Request) {
  try {
    const user = await getCurrentUser().catch(() => null);
    const url = new URL(req.url);
    const access = labAccess(user, url.searchParams.get("labId"));
    if (access.error)
      return NextResponse.json({ ok: false, error: access.error }, { status: access.status });
    const labId = scope(access);

    const [closed, open, earlierDocs, unlinkedDocs] = await Promise.all([
      prisma.testRequest.findMany({
        where: { status: { in: HISTORY_STATUSES }, labId },
        include: LAB_REQUEST_INCLUDE,
        orderBy: { updatedAt: "desc" },
        take: 400,
      }),
      prisma.testRequest.findMany({
        where: { status: { in: OPEN_STATUSES }, labId },
        include: LAB_REQUEST_INCLUDE,
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      prisma.document.findMany({
        where: {
          kind: "REPORT",
          deletedAt: null,
          testRequestId: null,
          testRunId: { not: null },
          labId,
        },
        include: EARLIER_INCLUDE,
        orderBy: { createdAt: "desc" },
        take: 400,
      }),
      prisma.document.findMany({
        where: { ...PENDING_REPORT_WHERE, testRequestId: null, labId },
        select: {
          id: true,
          filename: true,
          sizeBytes: true,
          createdAt: true,
          raw: true,
          lab: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 400,
      }),
    ]);

    const history = closed.map((tr) => {
      const v = requestView(tr);
      const rejected = v.stage === "REJECTED";
      return {
        key: `r-${v.id}`,
        kind: "request",
        id: v.id,
        serialNumber: v.serialNumber || v.poNumber,
        rejected,
        reason: rejected ? v.rejectionReason : null,
        reportNumber: v.labReportNumber,
        test: v.tests,
        summary: v.summary,
        results: v.results,
        brand: v.brand,
        mill: v.mill,
        fabric: v.fabric,
        lab: v.lab,
        reportDate: rejected
          ? v.rejectedAt
          : v.reports?.[0]?.createdAt || v.completedAt || tr.updatedAt,
        reports: v.reports,
      };
    });

    const earlier = earlierDocs.map((d) => {
      const run = d.testRun;
      const sub = run?.submission;
      const rows = rowsOfRun(run);
      return {
        key: `d-${d.id}`,
        kind: "earlier",
        id: d.id,
        serialNumber: null,
        rejected: false,
        reason: null,
        reportNumber: run?.testReportNumber || run?.fuzeInternalReportNumber || null,
        test:
          run?.testMethodStd ||
          run?.testMethodRaw ||
          String(run?.testType || "").replace(/_/g, " "),
        summary: resultSummary(rows),
        results: rows,
        brand: sub?.brand?.name || null,
        mill: sub?.factory?.name || sub?.fabric?.factory?.name || null,
        fabric:
          sub?.factoryFabricCode ||
          sub?.fabric?.factoryCode ||
          sub?.customerFabricCode ||
          sub?.fabric?.customerCode ||
          (sub?.fuzeFabricNumber || sub?.fabric?.fuzeNumber
            ? `FUZE ${sub?.fuzeFabricNumber || sub?.fabric?.fuzeNumber}`
            : null),
        lab: d.lab?.name || null,
        reportDate: d.createdAt,
        reports: [{ id: d.id, filename: d.filename, createdAt: d.createdAt }],
      };
    });

    const rows = [...history, ...earlier].sort(
      (a, b) => new Date(b.reportDate || 0).getTime() - new Date(a.reportDate || 0).getTime(),
    );

    const unlinked = unlinkedDocs.map((d) => {
      const p = d.raw && typeof d.raw === "object" ? d.raw.parse || {} : {};
      return {
        id: d.id,
        filename: d.filename,
        sizeBytes: d.sizeBytes,
        uploadedAt: d.createdAt,
        lab: d.lab?.name || null,
        readReportNumber: p.testReportNumber || null,
        readTestType: p.testType || null,
      };
    });

    const assignable = [...open, ...closed.filter((t) => labStage(t) === "COMPLETED")].map((tr) => {
      const v = requestView(tr);
      return {
        id: v.id,
        serialNumber: v.serialNumber || v.poNumber,
        stage: v.stage,
        lab: v.lab,
        brand: v.brand,
        fabric: v.fabric,
        tests: v.tests,
        reportNumber: v.labReportNumber,
        ready: v.stage === "IN_PROGRESS" && !!v.labReportNumber && v.results.length > 0,
      };
    });

    const completed = history.filter((r) => !r.rejected).length;
    return NextResponse.json({
      ok: true,
      staff: !!access.staff,
      rows,
      unlinked,
      assignable,
      stats: {
        reports: completed + earlier.length,
        completed,
        earlier: earlier.length,
        rejected: history.length - completed,
        unlinked: unlinked.length,
        open: open.length,
      },
    });
  } catch (error: any) {
    console.error("Lab upload history failed:", error);
    return NextResponse.json(
      { ok: false, error: "Could not load the upload history" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  const access = labAccess(user);
  if (access.error)
    return NextResponse.json({ ok: false, error: access.error }, { status: access.status });
  const body = await req.json().catch(() => ({}));
  const documentId = String(body.documentId || "");
  const testRequestId = String(body.testRequestId || "");
  if (!documentId || !testRequestId)
    return NextResponse.json(
      { ok: false, error: "Choose the test this report belongs to." },
      { status: 400 },
    );

  const [doc, tr] = await Promise.all([
    prisma.document.findFirst({
      where: { ...PENDING_REPORT_WHERE, testRequestId: null, id: documentId },
      select: { id: true, labId: true, filename: true },
    }),
    prisma.testRequest.findUnique({ where: { id: testRequestId }, include: LAB_REQUEST_INCLUDE }),
  ]);
  if (!doc)
    return NextResponse.json(
      { ok: false, error: "That report is already linked, or it could not be found." },
      { status: 404 },
    );
  if (!tr)
    return NextResponse.json({ ok: false, error: "Test request not found" }, { status: 404 });
  if (!access.staff && (doc.labId !== access.labId || tr.labId !== access.labId))
    return NextResponse.json(
      { ok: false, error: "That report or test does not belong to your lab." },
      { status: 403 },
    );

  const serial = tr.serialNumber || tr.poNumber;
  const stage = labStage(tr);
  if (stage === "PENDING_APPROVAL")
    return NextResponse.json(
      { ok: false, error: `Approve ${serial} first, then assign the report to it.` },
      { status: 409 },
    );
  if (stage === "REJECTED" || !stage)
    return NextResponse.json(
      { ok: false, error: `${serial} is closed without a report. Choose another test.` },
      { status: 409 },
    );

  if (stage === "IN_PROGRESS") {
    const missing = [
      !tr.labReportNumber && "the Report No.",
      !tr.resultRows.length && "at least one result row",
    ].filter(Boolean);
    if (missing.length)
      return NextResponse.json(
        {
          ok: false,
          needs: tr.id,
          error: `Open ${serial}, enter ${missing.join(" and ")} and save. Then assign the report.`,
        },
        { status: 400 },
      );
    await prisma.$transaction(async (tx) => {
      await tx.document.update({ where: { id: doc.id }, data: { testRequestId: tr.id } });
      await createTestRunsFromRows(tx, tr, tr.resultRows, doc.id);
      await tx.testRequest.update({
        where: { id: tr.id },
        data: { status: "COMPLETE", actualCompletionDate: new Date() },
      });
    });
    return NextResponse.json({ ok: true, serialNumber: serial, completed: true });
  }

  // Completed already: keep this file with the test as a further report.
  const runId = tr.resultRows.find((r) => r.testRunId)?.testRunId || null;
  await prisma.document.update({
    where: { id: doc.id },
    data: { testRequestId: tr.id, ...(runId ? { testRunId: runId } : {}) },
  });
  return NextResponse.json({ ok: true, serialNumber: serial, completed: false });
}
