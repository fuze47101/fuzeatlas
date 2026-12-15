// @ts-nocheck
/**
 * POST /api/usage  { path }
 *
 * Page-view beacon, sent by <UsageBeacon/> each time a signed-in person opens
 * a page. Writes one UsageEvent and moves User.lastSeenAt. Nothing is written
 * while an admin is using View As, so an admin browsing a customer's portal is
 * never counted as that customer.
 */
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getRealUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const user = await getRealUser();
    if (!user) return new NextResponse(null, { status: 204 });
    const jar = await cookies();
    if (jar.get("fuze-impersonate")?.value) return new NextResponse(null, { status: 204 });

    // sendBeacon posts text/plain, fetch posts JSON; read either.
    let path = "";
    try {
      const raw = await req.text();
      path = String(JSON.parse(raw || "{}").path || "");
    } catch {}
    path = path.split("?")[0].split("#")[0].slice(0, 200);
    if (!path.startsWith("/") || path.startsWith("/api"))
      return new NextResponse(null, { status: 204 });

    const now = new Date();
    await prisma.usageEvent.create({ data: { userId: user.id, kind: "VIEW", path } });
    await prisma.user.updateMany({ where: { id: user.id }, data: { lastSeenAt: now } });
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    // Tracking must never break a page.
    console.error("usage beacon:", e?.message);
    return new NextResponse(null, { status: 204 });
  }
}
