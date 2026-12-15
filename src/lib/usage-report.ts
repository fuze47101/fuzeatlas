// @ts-nocheck
/**
 * Who used Atlas. Shared by /admin/usage and the Monday usage email.
 *
 * Page views and sign-ins come from UsageEvent (tracking began when that table
 * was created; nothing earlier exists). My Book check-ins come from
 * AccountCheckin, which goes back further.
 */
import { prisma } from "@/lib/prisma";

export const STAFF_ROLES = [
  "ADMIN",
  "EMPLOYEE",
  "SALES_MANAGER",
  "SALES_REP",
  "BD_REP",
  "FABRIC_MANAGER",
  "TESTING_MANAGER",
];
export const USAGE_GROUPS = ["Staff", "Distributor", "Brand", "Mill", "Lab"];

export function usageGroup(role: string): string {
  if (STAFF_ROLES.includes(role)) return "Staff";
  if (role === "DISTRIBUTOR_USER") return "Distributor";
  if (role === "BRAND_USER") return "Brand";
  if (role === "FACTORY_USER" || role === "FACTORY_MANAGER") return "Mill";
  if (role === "LAB_USER") return "Lab";
  return "Other";
}

const AREA_LABEL: Record<string, string> = {
  book: "My Book",
  home: "Home",
  "pending-reports": "Reports to Import",
  "assign-accounts": "Assign Accounts",
  "brand-pipeline": "Leads",
  "brand-portal": "Brand portal",
  "factory-portal": "Mill portal",
  "distributor-portal": "Distributor portal",
  "lab-portal": "Lab portal",
  "compliance-library": "Resources",
  tests: "Tests",
  "test-requests": "Test Requests",
  fabrics: "Fabrics",
  brands: "Brands",
  factories: "Mills",
  usage: "Usage",
};
function areaLabel(a: string): string {
  if (!a) return "";
  return AREA_LABEL[a] || a.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export async function buildUsageReport(days = 7) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [users, agg, areas, checkins, books, first] = await Promise.all([
    prisma.user.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        lastLoginAt: true,
        lastSeenAt: true,
        brand: { select: { name: true } },
        factory: { select: { name: true } },
        distributor: { select: { name: true } },
        lab: { select: { name: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.$queryRaw`
      select "userId",
             count(*) filter (where kind = 'VIEW')::int as views,
             count(*) filter (where kind = 'LOGIN')::int as logins,
             count(distinct date_trunc('day', "createdAt"))::int as days
      from "UsageEvent" where "createdAt" > ${since} group by 1`,
    prisma.$queryRaw`
      select "userId",
             case when split_part(path, '/', 2) = 'admin' then split_part(path, '/', 3)
                  else split_part(path, '/', 2) end as area,
             count(*)::int as n
      from "UsageEvent" where kind = 'VIEW' and "createdAt" > ${since} group by 1, 2`,
    prisma.accountCheckin.groupBy({
      by: ["userId"],
      where: { createdAt: { gt: since } },
      _count: { _all: true },
    }),
    prisma.entityManager.groupBy({
      by: ["userId"],
      where: { isPrimary: true, entityType: { in: ["BRAND", "FACTORY"] } },
      _count: { _all: true },
    }),
    prisma.usageEvent.aggregate({ _min: { createdAt: true } }),
  ]);

  const aggBy = new Map((agg as any[]).map((r) => [r.userId, r]));
  const topBy = new Map<string, { area: string; n: number }>();
  for (const r of areas as any[]) {
    const cur = topBy.get(r.userId);
    if (!cur || r.n > cur.n) topBy.set(r.userId, { area: r.area, n: r.n });
  }
  const checkBy = new Map(checkins.map((r) => [r.userId, r._count._all]));
  const bookBy = new Map(books.map((r) => [r.userId, r._count._all]));

  const people = users
    .map((u) => {
      const a = aggBy.get(u.id);
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        group: usageGroup(u.role),
        org: u.distributor?.name || u.brand?.name || u.factory?.name || u.lab?.name || null,
        lastLoginAt: u.lastLoginAt,
        lastSeenAt: u.lastSeenAt,
        days: a?.days || 0,
        views: a?.views || 0,
        logins: a?.logins || 0,
        topArea: areaLabel(topBy.get(u.id)?.area || ""),
        checkins: checkBy.get(u.id) || 0,
        accounts: bookBy.get(u.id) || 0,
      };
    })
    .filter((p) => p.group !== "Other");

  const groups = USAGE_GROUPS.map((g) => {
    const list = people.filter((p) => p.group === g);
    return {
      group: g,
      total: list.length,
      active: list.filter((p) => p.days > 0).length,
      views: list.reduce((s, p) => s + p.views, 0),
    };
  });

  return { days, since, trackingSince: first._min.createdAt, people, groups };
}
