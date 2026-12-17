// @ts-nocheck
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getS3Region } from "@/lib/s3";
import {
  LAB_REQUEST_INCLUDE,
  createTestRunsFromRows,
  labAccess,
  labStage,
  requestView,
} from "@/lib/lab-requests";

export const maxDuration = 60;

/**
 * POST /api/lab-portal/test-requests/[id]/report
 * { key, bucket, filename, fileSize, contentType } for a PDF already put in
 * storage through /api/tests/upload-url.
 *
 * Links the report to the request, turns the result rows into test records,
 * and marks the request Completed. Needs: the request approved (In Progress),
 * a report number, and at least one result row.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser().catch(() => null);
  const access = labAccess(user);
  if (access.error)
    return NextResponse.json({ ok: false, error: access.error }, { status: access.status });
  const { id } = await ctx.params;
  const tr = await prisma.testRequest.findUnique({ where: { id }, include: LAB_REQUEST_INCLUDE });
  if (!tr)
    return NextResponse.json({ ok: false, error: "Test request not found" }, { status: 404 });
  if (!access.staff && tr.labId !== access.labId)
    return NextResponse.json(
      { ok: false, error: "This request is not assigned to your lab" },
      { status: 403 },
    );

  const stage = labStage(tr);
  if (stage === "PENDING_APPROVAL")
    return NextResponse.json(
      { ok: false, error: "Approve the request before uploading its report." },
      { status: 409 },
    );
  if (stage !== "IN_PROGRESS")
    return NextResponse.json(
      { ok: false, error: "This request is closed. A report cannot be added here." },
      { status: 409 },
    );
  if (!tr.labReportNumber)
    return NextResponse.json(
      { ok: false, error: "Enter the Report No. and save before uploading." },
      { status: 400 },
    );
  if (!tr.resultRows.length)
    return NextResponse.json(
      { ok: false, error: "Add at least one result row and save before uploading." },
      { status: 400 },
    );

  const body = await req.json().catch(() => ({}));
  const key = String(body.key || "");
  const bucket = String(body.bucket || "");
  const filename = String(body.filename || "").slice(0, 240);
  if (!key || !bucket || !filename)
    return NextResponse.json(
      { ok: false, error: "The uploaded file is missing." },
      { status: 400 },
    );
  if (!/\.pdf$/i.test(filename))
    return NextResponse.json({ ok: false, error: "The report must be a PDF." }, { status: 400 });

  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const doc = await tx.document.create({
      data: {
        kind: "REPORT",
        filename,
        contentType: "application/pdf",
        sizeBytes: Number(body.fileSize) || null,
        bucket,
        key,
        url: `https://${bucket}.s3.${getS3Region()}.amazonaws.com/${key}`,
        labId: tr.labId,
        testRequestId: tr.id,
        raw: {
          source: "lab-portal-request",
          serialNumber: tr.serialNumber,
          uploaderId: user.id,
          uploaderRole: user.role,
        },
      },
    });
    const runIds = await createTestRunsFromRows(tx, tr, tr.resultRows, doc.id);
    await tx.testRequest.update({
      where: { id: tr.id },
      data: { status: "COMPLETE", actualCompletionDate: now },
    });
    return { documentId: doc.id, runIds };
  });

  const fresh = await prisma.testRequest.findUnique({
    where: { id },
    include: LAB_REQUEST_INCLUDE,
  });
  return NextResponse.json({ ok: true, ...result, request: requestView(fresh) });
}
