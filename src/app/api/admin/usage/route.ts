// @ts-nocheck
/** GET /api/admin/usage?days=7 → who used Atlas. ADMIN and EMPLOYEE only. */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { buildUsageReport } from "@/lib/usage-report";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  if (!["ADMIN", "EMPLOYEE"].includes(user.role))
    return NextResponse.json({ ok: false, error: "Staff only" }, { status: 403 });
  const d = Number(new URL(req.url).searchParams.get("days")) || 7;
  const days = [1, 7, 14, 30].includes(d) ? d : 7;
  try {
    const report = await buildUsageReport(days);
    return NextResponse.json({ ok: true, ...report }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("usage report:", e);
    return NextResponse.json({ ok: false, error: e?.message || "Failed" }, { status: 500 });
  }
}
