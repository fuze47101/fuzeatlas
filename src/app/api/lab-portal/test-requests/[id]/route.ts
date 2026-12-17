// @ts-nocheck
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  LAB_REQUEST_INCLUDE,
  cleanRows,
  labAccess,
  labStage,
  requestView,
} from "@/lib/lab-requests";

async function loadFor(user: any, id: string) {
  const access = labAccess(user);
  if (access.error) return { error: access.error, status: access.status };
  const tr = await prisma.testRequest.findUnique({ where: { id }, include: LAB_REQUEST_INCLUDE });
  if (!tr) return { error: "Test request not found", status: 404 };
  if (!access.staff && tr.labId !== access.labId)
    return { error: "This request is not assigned to your lab", status: 403 };
  return { tr, access };
}

/** GET /api/lab-portal/test-requests/[id] — one request with its result rows and report. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser().catch(() => null);
  const { id } = await ctx.params;
  const got = await loadFor(user, id);
  if (got.error) return NextResponse.json({ ok: false, error: got.error }, { status: got.status });
  return NextResponse.json({ ok: true, request: requestView(got.tr) });
}

function dateOrNull(v: any) {
  if (v === null || v === "") return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
}

/**
 * PATCH /api/lab-portal/test-requests/[id]
 * { decision?: "approve" | "reject", rejectionReason?, labReceivedAt?,
 *   estimatedReadyAt?, labReportNumber?, results?: [{method, condition, value, unit, verdict}] }
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser().catch(() => null);
  const { id } = await ctx.params;
  const got = await loadFor(user, id);
  if (got.error) return NextResponse.json({ ok: false, error: got.error }, { status: got.status });
  const tr = got.tr;
  const stage = labStage(tr);
  const body = await req.json().catch(() => ({}));

  if (stage === "COMPLETED" || stage === "REJECTED" || !stage)
    return NextResponse.json(
      { ok: false, error: "This request is closed and can no longer be changed here." },
      { status: 409 },
    );

  const data: any = {};
  const now = new Date();

  if (body.decision === "reject") {
    const reason = String(body.rejectionReason || "").trim();
    if (!reason)
      return NextResponse.json(
        { ok: false, error: "A rejection reason is required." },
        { status: 400 },
      );
    data.status = "REJECTED";
    data.labRejectedAt = now;
    data.labRejectionReason = reason.slice(0, 1000);
  } else if (body.decision === "approve") {
    if (stage === "PENDING_APPROVAL") {
      data.status = "IN_PROGRESS";
      data.labAcceptedAt = now;
      data.labRejectedAt = null;
      data.labRejectionReason = null;
      if (!tr.approvedAt) data.approvedAt = now;
      if (!tr.testingStartedAt) {
        data.testingStartedAt = now;
        data.testingStartedById = user.id;
      }
    }
  }

  if (body.labReceivedAt !== undefined) {
    const d = dateOrNull(body.labReceivedAt);
    if (d !== undefined) data.labReceivedAt = d;
  }
  if (body.estimatedReadyAt !== undefined) {
    const d = dateOrNull(body.estimatedReadyAt);
    if (d !== undefined) data.estimatedCompletionDate = d;
  }
  if (body.labReportNumber !== undefined)
    data.labReportNumber =
      String(body.labReportNumber || "")
        .trim()
        .slice(0, 80) || null;

  const rows = body.results !== undefined ? cleanRows(body.results) : null;

  await prisma.$transaction(async (tx) => {
    if (Object.keys(data).length) await tx.testRequest.update({ where: { id }, data });
    if (rows) {
      await tx.testResultRow.deleteMany({ where: { testRequestId: id } });
      if (rows.length)
        await tx.testResultRow.createMany({
          data: rows.map((r) => ({
            id: `trr_${id.slice(-8)}_${Date.now().toString(36)}_${r.sortOrder}`,
            testRequestId: id,
            createdById: user.id,
            ...r,
          })),
        });
    }
  });

  const fresh = await prisma.testRequest.findUnique({
    where: { id },
    include: LAB_REQUEST_INCLUDE,
  });
  return NextResponse.json({ ok: true, request: requestView(fresh) });
}
