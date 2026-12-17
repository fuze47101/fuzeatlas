// @ts-nocheck
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  HISTORY_STATUSES,
  LAB_REQUEST_INCLUDE,
  OPEN_STATUSES,
  labAccess,
  requestView,
} from "@/lib/lab-requests";

/**
 * GET /api/lab-portal/test-requests?view=open|history
 * open     Pending Approval and In Progress (the Test Requests page)
 * history  Completed and Rejected (the Upload History page)
 * A lab login sees its own lab. FUZE staff see every lab, or one with ?labId=.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  const url = new URL(req.url);
  const access = labAccess(user, url.searchParams.get("labId"));
  if (access.error)
    return NextResponse.json({ ok: false, error: access.error }, { status: access.status });

  const view = url.searchParams.get("view") === "history" ? "history" : "open";
  const where: any = { status: { in: view === "history" ? HISTORY_STATUSES : OPEN_STATUSES } };
  if (access.labId) where.labId = access.labId;
  else if (!access.staff) where.labId = "__none__";
  else where.labId = { not: null };

  const rows = await prisma.testRequest.findMany({
    where,
    include: LAB_REQUEST_INCLUDE,
    orderBy: view === "history" ? { updatedAt: "desc" } : { createdAt: "desc" },
    take: 300,
  });
  const requests = rows.map(requestView);
  const counts = {
    pending: requests.filter((r) => r.stage === "PENDING_APPROVAL").length,
    inProgress: requests.filter((r) => r.stage === "IN_PROGRESS").length,
    completed: requests.filter((r) => r.stage === "COMPLETED").length,
    rejected: requests.filter((r) => r.stage === "REJECTED").length,
  };
  return NextResponse.json({ ok: true, view, requests, counts, staff: !!access.staff });
}
