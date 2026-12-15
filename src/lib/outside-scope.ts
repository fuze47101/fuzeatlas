// @ts-nocheck
/**
 * What an outside account (brand, mill, distributor, lab) may see through the
 * shared data endpoints.
 *
 * The staff screens were always closed to outside roles, but the endpoints
 * behind them (/api/brands, /api/factories, /api/fabrics, /api/tests,
 * /api/labs) answered any signed-in caller with everything. Each of those now
 * calls outsideScope(): null means staff (no limit); otherwise the caller is
 * limited to the brands and mills tied to their own company.
 */
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

export const OUTSIDE_ROLES = [
  "FACTORY_USER",
  "FACTORY_MANAGER",
  "BRAND_USER",
  "BRAND_MANAGER",
  "DISTRIBUTOR_USER",
  "LAB_USER",
  "PUBLIC",
];

export type OutsideScope = {
  role: string;
  kind: "brand" | "mill" | "distributor" | "lab" | "none";
  brandIds: string[];
  factoryIds: string[];
  labId: string | null;
};

const uniq = (a: (string | null | undefined)[]) => [...new Set(a.filter(Boolean))] as string[];

export async function outsideScope(): Promise<OutsideScope | null> {
  const user = await getCurrentUser().catch(() => null);
  // No session should never reach a handler (middleware), but fail closed.
  if (!user) return { role: "NONE", kind: "none", brandIds: [], factoryIds: [], labId: null };
  if (!OUTSIDE_ROLES.includes(user.role)) return null;

  if (user.role === "BRAND_USER" || user.role === "BRAND_MANAGER") {
    if (!user.brandId)
      return { role: user.role, kind: "brand", brandIds: [], factoryIds: [], labId: null };
    const [links, fabs] = await Promise.all([
      prisma.brandFactory.findMany({
        where: { brandId: user.brandId },
        select: { factoryId: true },
      }),
      prisma.fabric.findMany({
        where: { brandId: user.brandId, NOT: { factoryId: null } },
        select: { factoryId: true },
        distinct: ["factoryId"],
      }),
    ]);
    return {
      role: user.role,
      kind: "brand",
      brandIds: [user.brandId],
      factoryIds: uniq([...links.map((l) => l.factoryId), ...fabs.map((f) => f.factoryId)]),
      labId: null,
    };
  }

  if (user.role === "FACTORY_USER" || user.role === "FACTORY_MANAGER") {
    if (!user.factoryId)
      return { role: user.role, kind: "mill", brandIds: [], factoryIds: [], labId: null };
    const [links, fabs] = await Promise.all([
      prisma.brandFactory.findMany({
        where: { factoryId: user.factoryId },
        select: { brandId: true },
      }),
      prisma.fabric.findMany({
        where: { factoryId: user.factoryId, NOT: { brandId: null } },
        select: { brandId: true },
        distinct: ["brandId"],
      }),
    ]);
    return {
      role: user.role,
      kind: "mill",
      brandIds: uniq([...links.map((l) => l.brandId), ...fabs.map((f) => f.brandId)]),
      factoryIds: [user.factoryId],
      labId: null,
    };
  }

  if (user.role === "DISTRIBUTOR_USER") {
    const did = user.distributorId;
    if (!did)
      return { role: user.role, kind: "distributor", brandIds: [], factoryIds: [], labId: null };
    const [own, roster, books, repBrands] = await Promise.all([
      prisma.factory.findMany({ where: { distributorId: did }, select: { id: true } }),
      prisma.distributorFactory.findMany({
        where: { distributorId: did },
        select: { factoryId: true },
      }),
      prisma.entityManager.findMany({
        where: { user: { distributorId: did }, entityType: { in: ["BRAND", "FACTORY"] } },
        select: { entityType: true, entityId: true },
      }),
      prisma.brand.findMany({ where: { salesRep: { distributorId: did } }, select: { id: true } }),
    ]);
    const factoryIds = uniq([
      ...own.map((f) => f.id),
      ...roster.map((r) => r.factoryId),
      ...books.filter((b) => b.entityType === "FACTORY").map((b) => b.entityId),
    ]);
    const linked = factoryIds.length
      ? await prisma.brandFactory.findMany({
          where: { factoryId: { in: factoryIds } },
          select: { brandId: true },
        })
      : [];
    return {
      role: user.role,
      kind: "distributor",
      brandIds: uniq([
        ...books.filter((b) => b.entityType === "BRAND").map((b) => b.entityId),
        ...repBrands.map((b) => b.id),
        ...linked.map((l) => l.brandId),
      ]),
      factoryIds,
      labId: null,
    };
  }

  if (user.role === "LAB_USER")
    return {
      role: user.role,
      kind: "lab",
      brandIds: [],
      factoryIds: [],
      labId: user.labId || null,
    };

  return { role: user.role, kind: "none", brandIds: [], factoryIds: [], labId: null };
}
