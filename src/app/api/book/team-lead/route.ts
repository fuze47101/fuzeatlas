import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { MANAGER_ROLES } from "@/lib/book";

/**
 * POST /api/book/team-lead  { userId, lead: boolean }
 *
 * Makes a distributor's user the lead of that distributor's team, or removes
 * it. A team lead can open the book of every salesperson at their own
 * distributor and sees the distributor's team board. FUZE managers only.
 *
 * Stored as a non-primary EntityManager row (DISTRIBUTOR, role
 * DISTRIBUTOR_LEAD) — the same row canReadBook() and visibleBookOwners() look
 * for. Non-primary, so the distributor itself does not become an account in
 * the lead's own book.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!MANAGER_ROLES.includes(user.role))
    return NextResponse.json({ error: "Only FUZE managers can set a team lead" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const userId = String(body.userId || "");
  const target = userId
    ? await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, distributorId: true, status: true },
      })
    : null;
  if (!target?.distributorId)
    return NextResponse.json({ error: "That person is not a distributor user" }, { status: 400 });

  const where = {
    entityType: "DISTRIBUTOR",
    entityId: target.distributorId,
    userId: target.id,
    role: "DISTRIBUTOR_LEAD",
  };
  if (body.lead === false) {
    // Only the team-lead marker: a primary row means the person owns the
    // distributor as an account, which this endpoint does not touch.
    const r = await prisma.entityManager.deleteMany({
      where: { ...where, isPrimary: false } as any,
    });
    return NextResponse.json({ ok: true, lead: false, removed: r.count });
  }
  const existing = await prisma.entityManager.findFirst({
    where: where as any,
    select: { id: true },
  });
  if (!existing)
    await prisma.entityManager.create({
      data: { ...where, isPrimary: false, notes: `Team lead set by ${user.name}` } as any,
    });
  return NextResponse.json({ ok: true, lead: true });
}
