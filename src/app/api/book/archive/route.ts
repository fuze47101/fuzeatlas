import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  ARCHIVE_KIND,
  MANAGER_ROLES,
  canReadBook,
  mondayOf,
  ownedEntityKeys,
  type EntityType,
} from "@/lib/book";

/**
 * Archive — take dead or stalled accounts out of a book without deleting them.
 *
 * Archiving sets the account's pipeline stage to ARCHIVE. It leaves every
 * book, the Friday check-in and the unassigned list, and keeps all of its
 * history. The stage it had is recorded so Restore puts it back where it was.
 *
 * GET  /api/book/archive?userId=   archived accounts in that person's book
 * POST /api/book/archive           { items: [{ entityType, entityId }], note?, restore?, fromUserId? }
 *   - You can archive or restore accounts you own. Managers can do anyone's.
 *   - Brands and factories only; distributors are skipped.
 */
type Item = { entityType: EntityType; entityId: string };

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = new URL(req.url).searchParams.get("userId") || user.id;
  if (!(await canReadBook(user as any, userId)))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const keys = await ownedEntityKeys(userId, { includeArchived: true });
  const brandIds = keys.filter((k) => k.entityType === "BRAND").map((k) => k.entityId);
  const factoryIds = keys.filter((k) => k.entityType === "FACTORY").map((k) => k.entityId);
  const [brands, factories] = await Promise.all([
    prisma.brand.findMany({
      where: { id: { in: brandIds }, pipelineStage: "ARCHIVE" },
      select: { id: true, name: true },
    }),
    prisma.factory.findMany({
      where: { id: { in: factoryIds }, pipelineStage: "ARCHIVE" },
      select: { id: true, name: true, country: true },
    }),
  ]);
  const rows = [
    ...brands.map((b) => ({ entityType: "BRAND", entityId: b.id, name: b.name, country: null })),
    ...factories.map((f) => ({
      entityType: "FACTORY",
      entityId: f.id,
      name: f.name,
      country: f.country,
    })),
  ];
  const marks = rows.length
    ? await prisma.accountCheckin.findMany({
        where: {
          kind: ARCHIVE_KIND,
          stageAfter: "ARCHIVE",
          entityId: { in: rows.map((r) => r.entityId) },
        },
        orderBy: { createdAt: "desc" },
        select: {
          entityType: true,
          entityId: true,
          note: true,
          stageBefore: true,
          createdAt: true,
          user: { select: { name: true } },
        },
      })
    : [];
  const archived = rows
    .map((r) => {
      const m = marks.find((x) => x.entityType === r.entityType && x.entityId === r.entityId);
      return {
        ...r,
        note: m?.note || null,
        stageBefore: m?.stageBefore || null,
        archivedAt: m?.createdAt || null,
        archivedBy: m?.user?.name || null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return NextResponse.json({ ok: true, userId, archived });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Bad JSON" }, { status: 400 });

  const isManager = MANAGER_ROLES.includes(user.role);
  const fromUserId = String(body.fromUserId || user.id);
  const restore = body.restore === true;
  const note =
    String(body.note || "")
      .trim()
      .slice(0, 4000) || null;
  const all: Item[] = (Array.isArray(body.items) ? body.items : [])
    .filter((i: any) => ["BRAND", "FACTORY", "DISTRIBUTOR"].includes(i?.entityType) && i?.entityId)
    .map((i: any) => ({ entityType: i.entityType, entityId: String(i.entityId) }))
    .slice(0, 300);
  if (!all.length)
    return NextResponse.json({ error: "Pick at least one account" }, { status: 400 });
  if (fromUserId !== user.id && !isManager)
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // Non-managers can only archive or restore what they own.
  const owned = new Set(
    (await ownedEntityKeys(fromUserId, { includeArchived: true })).map(
      (k) => `${k.entityType}:${k.entityId}`,
    ),
  );
  const items = all.filter(
    (i) =>
      i.entityType !== "DISTRIBUTOR" && (isManager || owned.has(`${i.entityType}:${i.entityId}`)),
  );
  if (!items.length)
    return NextResponse.json(
      { error: "Nothing to do: you can archive brands and factories in your own book" },
      { status: 403 },
    );

  const weekOf = mondayOf(new Date());
  let done = 0;
  for (const i of items) {
    const current =
      i.entityType === "BRAND"
        ? await prisma.brand.findUnique({
            where: { id: i.entityId },
            select: { pipelineStage: true },
          })
        : await prisma.factory.findUnique({
            where: { id: i.entityId },
            select: { pipelineStage: true },
          });
    if (!current) continue;
    const before = (current.pipelineStage as string | null) || null;

    let after: string | null;
    if (restore) {
      if (before !== "ARCHIVE") continue;
      const mark = await prisma.accountCheckin.findFirst({
        where: {
          kind: ARCHIVE_KIND,
          stageAfter: "ARCHIVE",
          entityType: i.entityType,
          entityId: i.entityId,
        },
        orderBy: { createdAt: "desc" },
        select: { stageBefore: true },
      });
      after = mark?.stageBefore || (i.entityType === "BRAND" ? "PRESENTATION" : null);
      if (after === "ARCHIVE") after = i.entityType === "BRAND" ? "PRESENTATION" : null;
    } else {
      if (before === "ARCHIVE") continue;
      after = "ARCHIVE";
    }

    await prisma.$transaction([
      i.entityType === "BRAND"
        ? prisma.brand.update({
            where: { id: i.entityId },
            data: { pipelineStage: (after || "PRESENTATION") as any },
          })
        : prisma.factory.update({
            where: { id: i.entityId },
            data: { pipelineStage: after as any },
          }),
      prisma.accountCheckin.create({
        data: {
          entityType: i.entityType,
          entityId: i.entityId,
          userId: user.id,
          kind: ARCHIVE_KIND,
          weekOf,
          headline: restore ? `Restored by ${user.name}` : `Archived by ${user.name}`,
          note,
          stageBefore: before,
          stageAfter: after,
        },
      }),
    ]);
    done++;
  }

  return NextResponse.json({ ok: true, done, skipped: all.length - done, restore });
}
