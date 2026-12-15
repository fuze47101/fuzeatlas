// @ts-nocheck
import { NextResponse } from "next/server";
import { sendEmail } from "@/lib/email";
import { APP_URL, esc, listPendingReports, reportReviewerEmails } from "@/lib/pending-reports";

/**
 * GET /api/cron/pending-reports-digest
 *
 * Daily (14:10 UTC). While any uploaded report is still waiting to be imported,
 * the reviewers get one email with the count, how long the oldest has waited,
 * and who uploaded them. Nothing is sent when the queue is empty.
 *
 * Auth: standard CRON_SECRET bearer token.
 */
const CRON_SECRET = process.env.CRON_SECRET;

export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (CRON_SECRET && authHeader !== `Bearer ${CRON_SECRET}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const reports = await listPendingReports();
  if (!reports.length) return NextResponse.json({ ok: true, pending: 0, sent: false });

  const bySource = new Map();
  for (const r of reports) {
    const k = r.labName || r.uploaderName || "No uploader recorded";
    const cur = bySource.get(k) || { n: 0, oldest: 0 };
    cur.n++;
    cur.oldest = Math.max(cur.oldest, r.daysWaiting);
    bySource.set(k, cur);
  }
  const oldest = Math.max(...reports.map((r) => r.daysWaiting));
  const fresh = reports.filter((r) => r.daysWaiting < 1).length;
  const ready = reports.filter(
    (r) => (r.parse?.icp || []).some((x) => x.value != null) && !r.existingTestId && !r.repeatOf,
  ).length;
  const rows = [...bySource.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 8px">${esc(k)}</td><td style="padding:4px 8px;text-align:right">${v.n}</td><td style="padding:4px 8px;text-align:right">${v.oldest} d</td></tr>`,
    )
    .join("");
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:560px;color:#0f172a">
      <h2 style="margin:0 0 8px">${reports.length} test report${reports.length === 1 ? "" : "s"} waiting to be imported</h2>
      <p style="margin:0 0 14px;color:#475569">${fresh} arrived in the last day. ${ready} are already read and only need a brand, mill and fabric. The oldest has waited ${oldest} days.</p>
      <table style="border-collapse:collapse;width:100%;font-size:14px">
        <tr><th style="padding:4px 8px;text-align:left;color:#64748b">Uploaded by</th><th style="padding:4px 8px;text-align:right;color:#64748b">Reports</th><th style="padding:4px 8px;text-align:right;color:#64748b">Oldest</th></tr>
        ${rows}
      </table>
      <a href="${APP_URL}/admin/pending-reports" style="display:inline-block;margin-top:16px;padding:10px 18px;background:#00b4c3;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold">Open the list</a>
    </div>`;
  const to = reportReviewerEmails();
  await sendEmail({
    to,
    subject: `${reports.length} test report${reports.length === 1 ? "" : "s"} waiting to be imported`,
    html,
  });
  return NextResponse.json({ ok: true, pending: reports.length, sent: true, to });
}
