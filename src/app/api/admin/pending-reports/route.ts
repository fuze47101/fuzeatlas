// @ts-nocheck
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  PENDING_REPORT_WHERE,
  listPendingReports,
  reportReviewerEmails,
  scanPendingDocument,
} from "@/lib/pending-reports";

export const maxDuration = 60;

const STAFF = ["ADMIN", "EMPLOYEE"];

/**
 * GET /api/admin/pending-reports
 * Every uploaded report PDF that is not a test yet, with what was read from it.
 */
export async function GET() {
  const user = await getCurrentUser().catch(() => null);
  if (!user || !STAFF.includes(user.role))
    return NextResponse.json({ ok: false, error: "Staff access required" }, { status: 403 });
  const reports = await listPendingReports();
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const importedThisWeek = await prisma.document.count({
    where: { kind: "REPORT", testRunId: { not: null }, updatedAt: { gte: weekAgo } },
  });
  return NextResponse.json({
    ok: true,
    reports,
    importedThisWeek,
    reviewers: reportReviewerEmails(),
  });
}

/**
 * POST /api/admin/pending-reports
 *   { action: "scan", ids?: string[], limit?: number }  read stored PDFs
 *   { action: "dismiss", ids: string[], reason }        take out of the queue
 *   { action: "restore", ids: string[] }                put back
 */
export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user || !STAFF.includes(user.role))
    return NextResponse.json({ ok: false, error: "Staff access required" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];

  if (body.action === "scan") {
    const limit = Math.min(15, Math.max(1, Number(body.limit) || 10));
    let targets = ids.slice(0, limit);
    if (!targets.length) {
      const rows = await prisma.document.findMany({
        where: PENDING_REPORT_WHERE,
        orderBy: { createdAt: "desc" },
        select: { id: true, raw: true },
      });
      targets = rows
        .filter((r) => !(r.raw && typeof r.raw === "object" && r.raw.parse))
        .slice(0, limit)
        .map((r) => r.id);
    }
    const results = [];
    for (const id of targets) results.push(await scanPendingDocument(id));
    const all = await prisma.document.findMany({
      where: PENDING_REPORT_WHERE,
      select: { raw: true },
    });
    const remaining = all.filter(
      (r) => !(r.raw && typeof r.raw === "object" && r.raw.parse),
    ).length;
    return NextResponse.json({ ok: true, scanned: results.length, remaining });
  }

  if (body.action === "dismiss") {
    if (!ids.length)
      return NextResponse.json({ ok: false, error: "No reports selected" }, { status: 400 });
    const reason =
      String(body.reason || "")
        .trim()
        .slice(0, 200) || "Dismissed";
    const docs = await prisma.document.findMany({
      where: { id: { in: ids }, ...PENDING_REPORT_WHERE },
      select: { id: true, raw: true },
    });
    for (const d of docs) {
      const raw = d.raw && typeof d.raw === "object" && !Array.isArray(d.raw) ? d.raw : {};
      await prisma.document.update({
        where: { id: d.id },
        data: {
          deletedAt: new Date(),
          raw: {
            ...raw,
            dismissed: {
              by: user.id,
              byName: user.name || user.email,
              at: new Date().toISOString(),
              reason,
            },
          },
        },
      });
    }
    return NextResponse.json({ ok: true, dismissed: docs.length });
  }

  if (body.action === "restore") {
    if (!ids.length)
      return NextResponse.json({ ok: false, error: "No reports selected" }, { status: 400 });
    const r = await prisma.document.updateMany({
      where: { id: { in: ids }, kind: "REPORT", testRunId: null },
      data: { deletedAt: null },
    });
    return NextResponse.json({ ok: true, restored: r.count });
  }

  return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
}
