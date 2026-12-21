"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { dash, day } from "@/lib/lab-format";

/**
 * Lab portal › Test Requests (Tina Hong's change request, Dec 2026).
 * Only what the lab still has to act on: Pending Approval and In Progress.
 * Completed and Rejected tests live under Upload History.
 * Layout: the three dates share one column on three lines so the table reads
 * at 1366px without sideways scrolling.
 */
type Row = {
  id: string;
  serialNumber: string | null;
  poNumber: string;
  stage: "PENDING_APPROVAL" | "IN_PROGRESS" | "COMPLETED" | "REJECTED" | null;
  lab: string | null;
  brand: string | null;
  mill: string | null;
  fabric: string | null;
  tests: string;
  requestDate: string | null;
  labReceivedAt: string | null;
  estimatedReadyAt: string | null;
  labReportNumber: string | null;
  estimatedCost: number | null;
};

export default function LabRequestsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState({ pending: 0, inProgress: 0 });
  const [staff, setStaff] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"PENDING_APPROVAL" | "IN_PROGRESS">("PENDING_APPROVAL");
  const [fromUpload, setFromUpload] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("from") === "upload") setFromUpload(true);
    if (p.get("tab") === "in-progress") setTab("IN_PROGRESS");
    fetch("/api/lab-portal/test-requests?view=open")
      .then((r) => r.json())
      .then((j) => {
        if (!j.ok) throw new Error(j.error || "Could not load the requests");
        setRows(j.requests || []);
        setCounts(j.counts || { pending: 0, inProgress: 0 });
        setStaff(!!j.staff);
        if (!p.get("tab") && !(j.counts?.pending > 0) && j.counts?.inProgress > 0)
          setTab("IN_PROGRESS");
      })
      .catch((e) => setError(e.message || "Could not load the requests"))
      .finally(() => setLoading(false));
  }, []);

  const shown = rows.filter((r) => r.stage === tab);

  return (
    <div className="mx-auto max-w-[1400px] pb-40 pr-0 xl:pr-24">
      <div className="mb-5">
        <h1 className="text-2xl font-black text-slate-900">Test Requests</h1>
        <p className="mt-1 text-sm text-slate-500">
          Requests waiting for your review and tests in progress. Open a request to approve it,
          enter dates and results, and upload its report.
        </p>
      </div>

      {fromUpload && (
        <div className="mb-4 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-sm text-slate-800">
          Reports are now uploaded from the test request, so each report is linked to its test. Open
          the request below and use Upload Report.
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="mb-4 flex gap-2">
        {(
          [
            ["PENDING_APPROVAL", `Pending Approval (${counts.pending})`],
            ["IN_PROGRESS", `In Progress (${counts.inProgress})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              tab === k
                ? "bg-slate-900 text-white"
                : "border bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-400">Loading requests…</div>
        ) : shown.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            {tab === "PENDING_APPROVAL"
              ? "No requests are waiting for your review."
              : "No tests are in progress."}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">FUZE Test Serial No.</th>
                {staff && <th className="px-4 py-3">Lab</th>}
                <th className="px-4 py-3">Brand</th>
                <th className="px-4 py-3">Fabric</th>
                <th className="px-4 py-3">Tests</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Report No.</th>
                <th className="px-4 py-3 text-right">Est. Cost</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top hover:bg-cyan-50/40">
                  <td className="whitespace-nowrap px-4 py-3">
                    <Link
                      href={`/lab-portal/requests/${r.id}`}
                      className="font-mono text-sm font-bold text-[#0092a0] underline-offset-2 hover:underline"
                    >
                      {r.serialNumber || r.poNumber}
                    </Link>
                  </td>
                  {staff && <td className="px-4 py-3 text-slate-700">{r.lab || dash}</td>}
                  <td className="px-4 py-3 text-slate-700">{r.brand || dash}</td>
                  <td className="px-4 py-3 text-slate-700">
                    <div className="font-semibold">{r.fabric || dash}</div>
                    {r.mill && <div className="text-xs text-slate-500">{r.mill}</div>}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{r.tests || dash}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-700">
                    <div>
                      <span className="inline-block w-20 text-slate-400">Requested</span>
                      {day(r.requestDate)}
                    </div>
                    <div>
                      <span className="inline-block w-20 text-slate-400">Received</span>
                      {day(r.labReceivedAt, true)}
                    </div>
                    <div>
                      <span className="inline-block w-20 text-slate-400">Est. ready</span>
                      {day(r.estimatedReadyAt, true)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{r.labReportNumber || dash}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-800">
                    {r.estimatedCost ? `$${r.estimatedCost}` : dash}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
