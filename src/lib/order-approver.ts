/**
 * Distributor order ownership (Dec 2026 review decision): Andrew quotes
 * and approves every distributor order. "Distributor order" means a
 * FuzeOrder that routes through a distributor (distributorId set) or was
 * entered by a distributor user. The approver is identified by email, the
 * same pair the founders' order emails already go to.
 */
import { prisma } from "@/lib/prisma";

export const ORDER_APPROVER_EMAILS = ["andrew@801inc.com", "andrew@fuze47.com"];

export function isOrderApprover(user: { email?: string | null } | null | undefined): boolean {
  const email = (user?.email || "").toLowerCase();
  return ORDER_APPROVER_EMAILS.includes(email);
}

export function isDistributorOrder(
  order: { distributorId?: string | null },
  orderedByRole?: string | null,
): boolean {
  return Boolean(order.distributorId) || orderedByRole === "DISTRIBUTOR_USER";
}

/** The approver's active account, used as the account manager on distributor orders. */
export async function getOrderApproverUserId(): Promise<string | null> {
  const users = await prisma.user.findMany({
    where: { email: { in: ORDER_APPROVER_EMAILS }, status: "ACTIVE" },
    select: { id: true, lastSeenAt: true, lastLoginAt: true },
  });
  if (!users.length) return null;
  const ts = (u: any) => Math.max(u.lastSeenAt?.getTime?.() || 0, u.lastLoginAt?.getTime?.() || 0);
  users.sort((a, b) => ts(b) - ts(a));
  return users[0].id;
}
