// @ts-nocheck
/**
 * Assign Accounts — one list of every brand and mill with its country and
 * account manager, so a manager can sort the leads, hand them out, add the
 * ones that are missing and fix the country.
 *
 * GET  → { accounts, people, viewer }
 * POST → { action: "assign",  items: [{ t, id }], userId | null, replace? }
 *        { action: "country", items: [{ t, id }], country }
 *        { action: "create",  type: "BRAND" | "FACTORY", name, country?, userId? }
 *
 * Combining duplicates goes through /api/admin/dedupe/merge (the merge engine).
 * FUZE managers only (ADMIN, EMPLOYEE, SALES_MANAGER).
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { INTERNAL_ROLES, MANAGER_ROLES } from "@/lib/book";
import { countryFromLocation, normalizeCountry } from "@/lib/account-country";

export const dynamic = "force-dynamic";

const ASSIGNABLE_ROLES = [...INTERNAL_ROLES, "DISTRIBUTOR_USER"];

async function manager() {
  const user = await getCurrentUser();
  if (!user)
    return { error: NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 }) };
  if (!MANAGER_ROLES.includes(user.role))
    return { error: NextResponse.json({ ok: false, error: "Managers only" }, { status: 403 }) };
  return { user };
}

function splitItems(items: any) {
  const list = Array.isArray(items) ? items : [];
  const brandIds = [...new Set(list.filter((i) => i?.t === "B" && i.id).map((i) => String(i.id)))];
  const factoryIds = [
    ...new Set(list.filter((i) => i?.t === "F" && i.id).map((i) => String(i.id))),
  ];
  return { brandIds, factoryIds };
}

export async function GET() {
  const { user, error } = await manager();
  if (error) return error;

  const [brands, factories, ems, people] = await Promise.all([
    prisma.$queryRaw`
      select b.id, b.name, b."pipelineStage"::text as stage, b."salesRepId", b."createdAt",
             b."researchData"::jsonb->>'country' as c0,
             b."researchData"::jsonb->>'hubspotLocation' as c1,
             b."researchData"::jsonb->>'headquarters' as c2,
             (select count(*) from "Contact" c where c."brandId" = b.id)::int as contacts
      from "Brand" b
      where b."pipelineStage"::text <> 'ARCHIVE'
      order by b.name`,
    prisma.factory.findMany({
      select: {
        id: true,
        name: true,
        chineseName: true,
        pipelineStage: true,
        country: true,
        city: true,
        salesRepId: true,
        createdAt: true,
        _count: { select: { contacts: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.entityManager.findMany({
      where: { entityType: { in: ["BRAND", "FACTORY"] } },
      select: { entityType: true, entityId: true, userId: true, isPrimary: true },
    }),
    prisma.user.findMany({
      where: { status: "ACTIVE", role: { in: ASSIGNABLE_ROLES } },
      select: {
        id: true,
        name: true,
        role: true,
        distributorId: true,
        distributor: { select: { name: true } },
      },
      orderBy: { name: "asc" },
    }),
  ]);

  const owners = new Map<string, Set<string>>();
  const support = new Map<string, Set<string>>();
  for (const e of ems) {
    const key = `${e.entityType === "BRAND" ? "B" : "F"}:${e.entityId}`;
    const m = e.isPrimary ? owners : support;
    if (!m.has(key)) m.set(key, new Set());
    m.get(key).add(e.userId);
  }
  const ownersOf = (key: string, salesRepId: string | null) => {
    const s = new Set(owners.get(key) || []);
    if (salesRepId) s.add(salesRepId);
    return [...s];
  };

  const accounts = [
    ...(brands as any[]).map((b) => {
      const loc = b.c1 || b.c2 || null;
      return {
        t: "B",
        id: b.id,
        name: b.name,
        stage: b.stage,
        country: normalizeCountry(b.c0) || countryFromLocation(b.c1) || countryFromLocation(b.c2),
        loc,
        owners: ownersOf(`B:${b.id}`, b.salesRepId),
        support: [...(support.get(`B:${b.id}`) || [])],
        contacts: b.contacts,
        created: b.createdAt,
      };
    }),
    ...factories.map((f) => ({
      t: "F",
      id: f.id,
      name: f.chineseName && f.chineseName !== f.name ? `${f.name} (${f.chineseName})` : f.name,
      stage: f.pipelineStage || null,
      country: countryFromLocation(f.country),
      loc: [f.city, f.country].filter(Boolean).join(", ") || null,
      owners: ownersOf(`F:${f.id}`, f.salesRepId),
      support: [...(support.get(`F:${f.id}`) || [])],
      contacts: f._count.contacts,
      created: f.createdAt,
    })),
  ];

  return NextResponse.json(
    {
      ok: true,
      accounts,
      people: people.map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        distributor: p.distributor?.name || null,
      })),
      viewer: { id: user.id, name: user.name, role: user.role },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Make `userId` the account manager of the given accounts (null = nobody). */
async function assign(
  entityType: "BRAND" | "FACTORY",
  ids: string[],
  userId: string | null,
  replace: boolean,
  actorName: string,
) {
  if (!ids.length) return { changed: 0, skipped: 0 };
  const delegate: any = entityType === "BRAND" ? prisma.brand : prisma.factory;
  const [rows, ems] = await Promise.all([
    delegate.findMany({ where: { id: { in: ids } }, select: { id: true, salesRepId: true } }),
    prisma.entityManager.findMany({
      where: { entityType, entityId: { in: ids }, isPrimary: true },
      select: { entityId: true, userId: true },
    }),
  ]);
  const current = new Map<string, Set<string>>();
  for (const r of rows) current.set(r.id, new Set(r.salesRepId ? [r.salesRepId] : []));
  for (const e of ems) current.get(e.entityId)?.add(e.userId);

  const todo: string[] = [];
  let skipped = 0;
  for (const r of rows) {
    const own = current.get(r.id);
    if (userId === null) {
      if (own.size) todo.push(r.id);
      continue;
    }
    if (own.size === 1 && own.has(userId)) continue; // already theirs
    if (own.size && !replace) {
      skipped++;
      continue;
    }
    todo.push(r.id);
  }
  if (!todo.length) return { changed: 0, skipped };

  const role = entityType === "BRAND" ? "ACCOUNT_MANAGER" : "FACTORY_LEAD";
  await prisma.$transaction(async (tx) => {
    const txDelegate: any = entityType === "BRAND" ? tx.brand : tx.factory;
    // Drop the previous owners (support people stay) and any row the new
    // manager already held on these accounts.
    await tx.entityManager.deleteMany({
      where: {
        entityType,
        entityId: { in: todo },
        OR: userId ? [{ isPrimary: true }, { userId }] : [{ isPrimary: true }],
      },
    });
    if (userId) {
      await tx.entityManager.createMany({
        data: todo.map((entityId) => ({
          entityType,
          entityId,
          userId,
          role,
          isPrimary: true,
          notes: `Assigned by ${actorName}`,
        })),
      });
    }
    await txDelegate.updateMany({ where: { id: { in: todo } }, data: { salesRepId: userId } });
    // Being handed an account counts as activity: the BD inactivity job would
    // otherwise release a long-dormant lead the morning after it was assigned.
    if (userId && entityType === "BRAND")
      await tx.brand.updateMany({
        where: { id: { in: todo } },
        data: { lastActivityAt: new Date(), inactivityWarnedAt: null },
      });
  });
  return { changed: todo.length, skipped };
}

export async function POST(req: Request) {
  const { user, error } = await manager();
  if (error) return error;
  const body = await req.json().catch(() => null);
  if (!body?.action) return NextResponse.json({ ok: false, error: "Bad request" }, { status: 400 });

  try {
    if (body.action === "assign") {
      const { brandIds, factoryIds } = splitItems(body.items);
      if (!brandIds.length && !factoryIds.length)
        return NextResponse.json({ ok: false, error: "Nothing selected" }, { status: 400 });
      const userId = body.userId ? String(body.userId) : null;
      if (userId) {
        const target = await prisma.user.findUnique({
          where: { id: userId },
          select: { status: true, role: true },
        });
        if (!target || target.status !== "ACTIVE" || !ASSIGNABLE_ROLES.includes(target.role))
          return NextResponse.json(
            { ok: false, error: "That person cannot be an account manager" },
            { status: 400 },
          );
      }
      const replace = body.replace === true;
      const a = await assign("BRAND", brandIds, userId, replace, user.name);
      const b = await assign("FACTORY", factoryIds, userId, replace, user.name);
      return NextResponse.json({
        ok: true,
        changed: a.changed + b.changed,
        skipped: a.skipped + b.skipped,
      });
    }

    if (body.action === "country") {
      const { brandIds, factoryIds } = splitItems(body.items);
      const country = normalizeCountry(body.country);
      if (!country)
        return NextResponse.json({ ok: false, error: "Type a country" }, { status: 400 });
      if (!brandIds.length && !factoryIds.length)
        return NextResponse.json({ ok: false, error: "Nothing selected" }, { status: 400 });
      let changed = 0;
      if (brandIds.length) {
        changed += await prisma.$executeRaw`
          update "Brand"
          set "researchData" = (case when jsonb_typeof("researchData"::jsonb) = 'object'
                                     then "researchData"::jsonb else '{}'::jsonb end)
                               || jsonb_build_object('country', ${country}::text),
              "updatedAt" = now()
          where id = any(${brandIds}::text[])`;
      }
      if (factoryIds.length) {
        const r = await prisma.factory.updateMany({
          where: { id: { in: factoryIds } },
          data: { country },
        });
        changed += r.count;
      }
      return NextResponse.json({ ok: true, changed, country });
    }

    if (body.action === "create") {
      const type = body.type === "FACTORY" ? "FACTORY" : "BRAND";
      const name = String(body.name || "")
        .replace(/\s+/g, " ")
        .trim();
      const country = normalizeCountry(body.country);
      const userId = body.userId ? String(body.userId) : null;
      if (name.length < 2)
        return NextResponse.json({ ok: false, error: "Name is required" }, { status: 400 });
      const delegate: any = type === "BRAND" ? prisma.brand : prisma.factory;
      const hit = await delegate.findFirst({
        where: { name: { equals: name, mode: "insensitive" } },
        select: { id: true, name: true },
      });
      if (hit)
        return NextResponse.json({
          ok: true,
          existed: true,
          t: type === "BRAND" ? "B" : "F",
          id: hit.id,
          name: hit.name,
        });
      const made =
        type === "BRAND"
          ? await prisma.brand.create({
              data: {
                name,
                pipelineStage: "LEAD",
                researchData: country ? { country } : undefined,
                backgroundInfo: `Added from Assign Accounts by ${user.name}.`,
              },
              select: { id: true, name: true },
            })
          : await prisma.factory.create({
              data: { name, country, pipelineStage: "LEAD" },
              select: { id: true, name: true },
            });
      if (userId) await assign(type, [made.id], userId, true, user.name);
      return NextResponse.json({
        ok: true,
        existed: false,
        t: type === "BRAND" ? "B" : "F",
        id: made.id,
        name: made.name,
      });
    }

    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (e: any) {
    console.error("assign-accounts error:", e);
    return NextResponse.json({ ok: false, error: e?.message || "Failed" }, { status: 500 });
  }
}
