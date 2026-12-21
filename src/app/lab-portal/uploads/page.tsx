"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { dash, day } from "@/lib/lab-format";

/**
 * Lab portal › Upload History (Tina Hong's change request, Dec 2026).
 * Completed and Rejected tests, one line each, with the result summary that
 * opens to the full result table. Reports filed before serial numbers existed
 * stay in the list without a serial. Reports linked to nothing sit in
 * "Unlinked Reports" at the foot of the page until the lab assigns each one.
 */
type ResultRow = {
  id: string;
  method: string;
  condition: string | null;
  value: number | null;
  valueText: string | null;
  unit: string | null;
  verdict: string | null;
};
type Row = {
  key: string;
  kind: "request" | "earlier";
  id: string;
  serialNumber: string | null;
  rejected: boolean;
  reason: string | null;
  reportNumber: string | null;
  test: string | null;
  summary: { text: string; tone: "pass" | "fail" | "value" | "none" };
  results: ResultRow[];
  brand: string | null;
  mill: string | null;
  fabric: string | null;
  lab: string | null;
  reportDate: string | null;
  reports: { id: string; filename: string | null }[];
};
type Unlinked = {
  id: string;
  filename: string | null;
  uploadedAt: string;
  lab: string | null;
  readReportNumber: string | null;
  readTestType: string | null;
};
type Assignable = {
  id: string;
  serialNumber: string;
  stage: string;
  lab: string | null;
  brand: string | null;
  fabric: string | null;
  tests: string;
  reportNumber: string | null;
  ready: boolean;
};
type Stats = {
  reports: number;
  completed: number;
  earlier: number;
  rejected: number;
  unlinked: number;
  open: number;
};

const stageWord: Record<string, string> = {
  PENDING_APPROVAL: "Pending Approval",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
};

function ResultTable({ rows }: { rows: ResultRow[] }) {
  if (!rows.length) return <p className="text-xs text-slate-500">No result rows were entered.</p>;
  return (
    <table className="w-full max-w-3xl text-xs">
      <thead>
        <tr className="text-left uppercase tracking-wider text-slate-400">
          <th className="py-1 pr-4 font-semibold">Test method</th>
          <th className="py-1 pr-4 font-semibold">Condition / organism</th>
          <th className="py-1 pr-4 font-semibold">Value</th>
          <th className="py-1 pr-4 font-semibold">Unit</th>
          <th className="py-1 font-semibold">Verdict</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="border-t border-slate-200 text-slate-700">
            <td className="py-1.5 pr-4">{r.method || dash}</td>
            <td className="py-1.5 pr-4">{r.condition || dash}</td>
            <td className="py-1.5 pr-4 font-semibold">
              {r.valueText || (r.value != null ? String(r.value) : dash)}
            </td>
            <td className="py-1.5 pr-4">{r.unit || dash}</td>
            <td className="py-1.5">
              {r.verdict === "PASS" ? (
                <span className="font-bold text-emerald-700">Pass</span>
              ) : r.verdict === "FAIL" ? (
                <span className="font-bold text-red-700">Fail</span>
              ) : (
                <span className="text-slate-400">N/A</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function LabUploadHistoryPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [unlinked, setUnlinked] = useState<Unlinked[]>([]);
  const [assignable, setAssignable] = useState<Assignable[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [staff, setStaff] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [filter, setFilter] = useState<"ALL" | "COMPLETED" | "REJECTED">("ALL");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showUnlinked, setShowUnlinked] = useState(false);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [rowError, setRowError] = useState<Record<string, { text: string; needs?: string }>>({});
  const unlinkedRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (first = false) => {
    try {
      const res = await fetch("/api/lab-portal/uploads");
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error || "Could not load the upload history");
      setRows(j.rows || []);
      setUnlinked(j.unlinked || []);
      setAssignable(j.assignable || []);
      setStats(j.stats || null);
      setStaff(!!j.staff);
      if (first) setShowUnlinked((j.unlinked || []).length > 0 && (j.unlinked || []).length <= 10);
      setError("");
    } catch (e: any) {
      setError(e?.message || "Could not load the upload history");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("filter") === "rejected") setFilter("REJECTED");
    if (p.get("filter") === "completed") setFilter("COMPLETED");
    if (p.get("view") === "rejected") {
      setFilter("REJECTED");
      setFlash("The request was rejected and is listed here with its reason.");
    }
    const done = p.get("done");
    if (done) setFlash(`Report filed. ${done} is now Completed.`);
    load(true);
  }, [load]);

  const shown = rows.filter((r) =>
    filter === "ALL" ? true : filter === "REJECTED" ? r.rejected : !r.rejected,
  );
  const cols = staff ? 10 : 9;

  const assign = async (docId: string) => {
    const testRequestId = choice[docId];
    if (!testRequestId) {
      setRowError((m) => ({ ...m, [docId]: { text: "Choose the test this report belongs to." } }));
      return;
    }
    setBusy(docId);
    setRowError((m) => ({ ...m, [docId]: undefined as any }));
    try {
      const res = await fetch("/api/lab-portal/uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId: docId, testRequestId }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) {
        setRowError((m) => ({
          ...m,
          [docId]: { text: j?.error || "The report could not be assigned.", needs: j?.needs },
        }));
        return;
      }
      setFlash(
        j.completed
          ? `Report assigned. ${j.serialNumber} is now Completed.`
          : `Report added to ${j.serialNumber}.`,
      );
      await load();
    } finally {
      setBusy("");
    }
  };

  const openUnlinked = () => {
    setShowUnlinked(true);
    setTimeout(() => unlinkedRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
  };

  return (
    <div className="mx-auto max-w-[1400px] pb-40 pr-0 xl:pr-24">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900">Upload History</h1>
          <p className="mt-1 text-sm text-slate-500">
            Completed and rejected tests. Open a serial number for the full record and its report.
          </p>
        </div>
        <Link
          href="/lab-portal/requests?from=upload&tab=in-progress"
          className="whitespace-nowrap rounded-lg bg-[#00b4c3] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#009ba8]"
        >
          Upload Report
        </Link>
      </div>

      {flash && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {flash}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {stats && (
        <div className="mb-5 grid grid-cols-2 gap-4 md:grid-cols-4">
          {(
            [
              [stats.reports, "Reports on file", "text-slate-900"],
              [stats.completed, "Completed tests", "text-emerald-600"],
              [stats.rejected, "Rejected", "text-red-600"],
              [stats.unlinked, "Unlinked reports", "text-amber-600"],
            ] as const
          ).map(([n, label, color]) => (
            <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className={`text-2xl font-black ${color}`}>{n}</p>
              <p className="text-xs font-medium text-slate-500">{label}</p>
            </div>
          ))}
        </div>
      )}

      {unlinked.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-amber-900">
              {unlinked.length} {unlinked.length === 1 ? "report is" : "reports are"} not linked to
              a test
            </p>
            <p className="mt-0.5 text-xs text-amber-800">
              Assign each one to its FUZE test serial number under Unlinked Reports at the foot of
              this page.
            </p>
          </div>
          <button
            onClick={openUnlinked}
            className="whitespace-nowrap rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
          >
            Go to Unlinked Reports
          </button>
        </div>
      )}

      <div className="mb-4 flex gap-2">
        {(
          [
            ["ALL", `All (${rows.length})`],
            ["COMPLETED", `Completed (${rows.filter((r) => !r.rejected).length})`],
            ["REJECTED", `Rejected (${rows.filter((r) => r.rejected).length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              filter === k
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
          <div className="py-12 text-center text-sm text-slate-400">Loading history…</div>
        ) : shown.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            {filter === "REJECTED" ? "No rejected tests." : "No completed tests yet."}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                <th className="px-3 py-3">FUZE Test Serial No.</th>
                {staff && <th className="px-3 py-3">Lab</th>}
                <th className="px-3 py-3">Report #</th>
                <th className="px-3 py-3">Test</th>
                <th className="px-3 py-3">Result</th>
                <th className="px-3 py-3">Brand</th>
                <th className="px-3 py-3">Mill</th>
                <th className="px-3 py-3">Fabric</th>
                <th className="px-3 py-3">Report Date</th>
                <th className="w-8 px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const isOpen = !!open[r.key];
                const toggle = () => setOpen((o) => ({ ...o, [r.key]: !o[r.key] }));
                return (
                  <Fragment key={r.key}>
                    <tr className="border-t border-slate-100 align-top hover:bg-cyan-50/40">
                      <td className="px-3 py-3">
                        {r.kind === "request" ? (
                          <Link
                            href={`/lab-portal/requests/${r.id}`}
                            className="whitespace-nowrap font-mono text-sm font-bold text-[#0092a0] underline-offset-2 hover:underline"
                          >
                            {r.serialNumber}
                          </Link>
                        ) : (
                          <button
                            onClick={toggle}
                            title="Filed before FUZE test serial numbers were issued"
                            className="text-left text-xs text-slate-500 underline-offset-2 hover:underline"
                          >
                            No serial
                          </button>
                        )}
                        {r.rejected && (
                          <span className="mt-1 block w-fit rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-700">
                            Rejected
                          </span>
                        )}
                      </td>
                      {staff && <td className="px-3 py-3 text-slate-700">{r.lab || dash}</td>}
                      <td className="px-3 py-3 text-slate-700">{r.reportNumber || dash}</td>
                      <td className="px-3 py-3 text-slate-700">{r.test || dash}</td>
                      <td className="max-w-[220px] px-3 py-3">
                        {r.rejected ? (
                          <span
                            className="line-clamp-2 whitespace-normal break-words text-red-700"
                            title={r.reason || ""}
                          >
                            {r.reason || dash}
                          </span>
                        ) : r.summary.tone === "none" ? (
                          <span className="text-slate-400">{dash}</span>
                        ) : (
                          <button
                            onClick={toggle}
                            className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-bold ${
                              r.summary.tone === "pass"
                                ? "bg-emerald-100 text-emerald-800"
                                : r.summary.tone === "fail"
                                  ? "bg-red-100 text-red-800"
                                  : "bg-slate-100 text-slate-800"
                            }`}
                          >
                            {r.summary.text}
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-3 text-slate-700">{r.brand || dash}</td>
                      <td className="px-3 py-3 text-slate-700">{r.mill || dash}</td>
                      <td className="px-3 py-3 font-semibold text-slate-700">{r.fabric || dash}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                        {day(r.reportDate)}
                      </td>
                      <td className="px-2 py-3 text-right">
                        <button
                          onClick={toggle}
                          aria-label={isOpen ? "Hide results" : "Show results"}
                          className="rounded px-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          {isOpen ? "▾" : "▸"}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-t border-slate-100 bg-slate-50/70">
                        <td colSpan={cols} className="px-4 py-3">
                          {r.rejected ? (
                            <p className="max-w-3xl whitespace-pre-wrap text-sm text-red-800">
                              <span className="font-bold">Rejection reason: </span>
                              {r.reason || dash}
                            </p>
                          ) : (
                            <ResultTable rows={r.results} />
                          )}
                          {r.reports.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-3 text-xs">
                              {r.reports.map((d) => (
                                <a
                                  key={d.id}
                                  href={`/api/documents/${d.id}/download`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-semibold text-[#0092a0] underline-offset-2 hover:underline"
                                >
                                  Download {d.filename || "report"}
                                </a>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {unlinked.length > 0 && (
        <div ref={unlinkedRef} className="mt-8 rounded-xl border bg-white shadow-sm">
          <button
            onClick={() => setShowUnlinked((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left"
          >
            <span className="text-sm font-bold text-slate-900">
              Unlinked Reports ({unlinked.length})
            </span>
            <span className="text-slate-400">{showUnlinked ? "▾" : "▸"}</span>
          </button>
          {showUnlinked && (
            <div className="border-t px-4 py-3">
              <p className="mb-3 max-w-3xl text-xs text-slate-500">
                These files were uploaded without a test request. Choose the FUZE test serial number
                each one belongs to and assign it. A test In Progress needs its Report No. and
                results entered first. If a report has no matching test here, leave it: FUZE reviews
                those and files them.
              </p>
              {assignable.length === 0 && (
                <p className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  There are no test requests to assign these to yet.
                </p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-slate-500">
                      <th className="py-2 pr-4">File</th>
                      {staff && <th className="py-2 pr-4">Lab</th>}
                      <th className="py-2 pr-4">Uploaded</th>
                      <th className="py-2 pr-4">Assign to</th>
                      <th className="py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {unlinked.map((d) => {
                      const err = rowError[d.id];
                      const options = staff
                        ? assignable.filter((a) => !d.lab || a.lab === d.lab)
                        : assignable;
                      return (
                        <tr key={d.id} className="border-t border-slate-100 align-top">
                          <td className="py-2 pr-4">
                            <a
                              href={`/api/documents/${d.id}/download`}
                              target="_blank"
                              rel="noreferrer"
                              className="break-all font-semibold text-[#0092a0] underline-offset-2 hover:underline"
                            >
                              {d.filename || "Report"}
                            </a>
                            {d.readReportNumber && (
                              <div className="text-xs text-slate-500">
                                Report no. read from the file: {d.readReportNumber}
                              </div>
                            )}
                          </td>
                          {staff && <td className="py-2 pr-4 text-slate-700">{d.lab || dash}</td>}
                          <td className="whitespace-nowrap py-2 pr-4 text-slate-700">
                            {day(d.uploadedAt)}
                          </td>
                          <td className="py-2 pr-4">
                            <select
                              value={choice[d.id] || ""}
                              onChange={(e) => setChoice((c) => ({ ...c, [d.id]: e.target.value }))}
                              className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                            >
                              <option value="">Choose a serial number…</option>
                              {options.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {[
                                    a.serialNumber,
                                    a.brand,
                                    a.fabric,
                                    a.tests,
                                    stageWord[a.stage] || a.stage,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </option>
                              ))}
                            </select>
                            {err && (
                              <div className="mt-1 text-xs text-red-700">
                                {err.text}{" "}
                                {err.needs && (
                                  <Link
                                    href={`/lab-portal/requests/${err.needs}`}
                                    className="font-semibold underline"
                                  >
                                    Open the test
                                  </Link>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2 text-right">
                            <button
                              onClick={() => assign(d.id)}
                              disabled={busy === d.id || options.length === 0}
                              className="whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-40"
                            >
                              {busy === d.id ? "Assigning…" : "Assign"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
