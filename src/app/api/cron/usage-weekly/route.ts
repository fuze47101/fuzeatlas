// @ts-nocheck
import { NextResponse } from "next/server";
import { sendEmail } from "@/lib/email";
import { buildUsageReport } from "@/lib/usage-report";

/**
 * GET /api/cron/usage-weekly
 *
 * Monday 12:40 UTC, ahead of the exec meeting. One email: how many people in
 * each group opened Atlas in the last 7 days, each staff member's days active
 * and My Book check-ins, and the staff who did not open it at all.
 *
 * Recipients: USAGE_REPORT_EMAILS (comma separated), default andrew@fuze47.com.
 * Auth: CRON_SECRET bearer token, required.
 */
const CRON_SECRET = process.env.CRON_SECRET;
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://fuzeatlas.com";
const esc = (s: any) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (!CRON_SECRET || authHeader !== `Bearer ${CRON_SECRET}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const r = await buildUsageReport(7);
  const to = (process.env.USAGE_REPORT_EMAILS || "andrew@fuze47.com")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const td = 'style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-size:13px"';
  const groupRows = r.groups
    .map(
      (g) =>
        `<tr><td ${td}>${g.group}</td><td ${td}><strong>${g.active}</strong> of ${g.total}</td><td ${td}>${g.views}</td></tr>`,
    )
    .join("");
  const staff = r.people
    .filter((p) => p.group === "Staff")
    .sort((a, b) => b.days - a.days || b.views - a.views);
  const staffRows = staff
    .filter((p) => p.days > 0 || p.checkins > 0)
    .map(
      (p) =>
        `<tr><td ${td}>${esc(p.name)}</td><td ${td}>${p.days} of 7</td><td ${td}>${p.views}</td><td ${td}>${p.checkins}</td></tr>`,
    )
    .join("");
  const quiet = staff.filter((p) => p.days === 0 && p.checkins === 0).map((p) => esc(p.name));
  const tracked = r.trackingSince && new Date(r.trackingSince) > r.since;

  const html = `
  <div style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:620px;margin:auto;padding:20px;color:#0f172a">
    <h1 style="font-size:20px;margin:0 0 4px">Atlas usage, last 7 days</h1>
    <p style="font-size:13px;color:#64748b;margin:0 0 16px">${
      tracked
        ? `Page tracking began ${new Date(r.trackingSince).toDateString()}, so this week is partial.`
        : "People who opened Atlas, by group."
    }</p>
    <table style="border-collapse:collapse;width:100%;margin-bottom:18px">
      <tr><th ${td} align="left">Group</th><th ${td} align="left">Opened Atlas</th><th ${td} align="left">Pages opened</th></tr>
      ${groupRows}
    </table>
    <h2 style="font-size:15px;margin:0 0 6px">Staff</h2>
    <table style="border-collapse:collapse;width:100%;margin-bottom:12px">
      <tr><th ${td} align="left">Person</th><th ${td} align="left">Days active</th><th ${td} align="left">Pages</th><th ${td} align="left">My Book check-ins</th></tr>
      ${staffRows || `<tr><td ${td} colspan="4">Nobody yet.</td></tr>`}
    </table>
    <p style="font-size:13px;color:#334155"><strong>Did not open Atlas this week (${quiet.length}):</strong> ${
      quiet.join(", ") || "none"
    }</p>
    <p style="margin-top:18px"><a href="${APP_URL}/admin/usage" style="color:#00b4c3;font-weight:bold">Open the full usage report</a></p>
  </div>`;

  await sendEmail({ to, subject: "Atlas usage: who opened it this week", html });
  return NextResponse.json({ ok: true, sent: true, to: to.length });
}
