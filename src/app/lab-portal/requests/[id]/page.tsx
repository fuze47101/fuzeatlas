"use client";
import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { dash, dateInput, day } from "@/lib/lab-format";

/**
 * Lab portal › Test Requests › one request (Tina Hong's change request, Dec 2026).
 * One page for the lab: review, dates, report number, result rows, report upload.
 */
type ResultRow = {
  method: string;
  condition: string;
  value: string;
  unit: string;
  verdict: string;
};
const BLANK: ResultRow = { method: "", condition: "", value: "", unit: "", verdict: "" };

const STAGE_LABEL: Record<string, string> = {
  PENDING_APPROVAL: "Pending Approval",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
};
const STAGE_STYLE: Record<string, string> = {
  PENDING_APPROVAL: "bg-amber-100 text-amber-800",
  IN_PROGRESS: "bg-blue-100 text-blue-800",
  COMPLETED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-red-100 text-red-800",
};

export default function LabRequestEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [req, setReq] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [busy, setBusy] = useState("");
  const [received, setReceived] = useState("");
  const [ready, setReady] = useState("");
  const [reportNo, setReportNo] = useState("");
  const [rows, setRows] = useState<ResultRow[]>([{ ...BLANK }]);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  const apply = useCallback((r: any) => {
    setReq(r);
    setReceived(dateInput(r.labReceivedAt));
    setReady(dateInput(r.estimatedReadyAt));
    setReportNo(r.labReportNumber || "");
    setRows(
      r.results?.length
        ? r.results.map((x: any) => ({
            method: x.method || "",
            condition: x.condition || "",
            value: x.valueText || (x.value != null ? String(x.value) : ""),
            unit: x.unit || "",
            verdict: x.verdict || "",
          }))
        : [{ ...BLANK }],
    );
  }, []);

  useEffect(() => {
    fetch(`/api/lab-portal/test-requests/${id}`)
      .then((r) => r.json())
      .then((j) => {
        if (!j.ok) throw new Error(j.error || "Could not load the request");
        apply(j.request);
      })
      .catch((e) => setError(e.message || "Could not load the request"))
      .finally(() => setLoading(false));
  }, [id, apply]);

  const patch = async (extra: Record<string, any> = {}) => {
    const res = await fetch(`/api/lab-portal/test-requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        labReceivedAt: received || null,
        estimatedReadyAt: ready || null,
        labReportNumber: reportNo,
        results: rows,
        ...extra,
      }),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j?.ok) throw new Error(j?.error || `Could not save (HTTP ${res.status})`);
    apply(j.request);
    return j.request;
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError("");
    setFlash("");
    try {
      await fn();
    } catch (e: any) {
      setError(e?.message || "Something went wrong");
    } finally {
      setBusy("");
    }
  };

  const save = () =>
    run("save", async () => {
      await patch();
      setFlash("Saved.");
    });
  const approve = () =>
    run("approve", async () => {
      await patch({ decision: "approve" });
      setFlash("Approved. The test is now In Progress.");
    });
  const reject = () =>
    run("reject", async () => {
      if (!reason.trim()) throw new Error("A rejection reason is required.");
      await patch({ decision: "reject", rejectionReason: reason });
      router.push("/lab-portal/uploads?view=rejected");
    });

  const upload = (file: File) =>
    run("upload", async () => {
      if (!/\.pdf$/i.test(file.name)) throw new Error("The report must be a PDF.");
      if (!reportNo.trim()) throw new Error("Enter the Report No. before uploading.");
      if (!rows.some((r) => r.method.trim() && r.value.trim()))
        throw new Error("Add at least one result row before uploading.");
      // Save what is on the page first, so the report is filed with these results.
      await patch();
      const urlRes = await fetch("/api/tests/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: file.name,
          contentType: "application/pdf",
          fileSize: file.size,
        }),
      });
      const u = await urlRes.json().catch(() => null);
      if (!urlRes.ok || !u?.ok) throw new Error(u?.error || "Could not start the upload.");
      const put = await fetch(u.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/pdf" },
        body: file,
      });
      if (!put.ok) throw new Error(`The file could not be stored (HTTP ${put.status}).`);
      const res = await fetch(`/api/lab-portal/test-requests/${id}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: u.key,
          bucket: u.bucket,
          filename: file.name,
          fileSize: file.size,
          contentType: "application/pdf",
        }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error || "The report could not be linked.");
      router.push("/lab-portal/uploads?done=" + encodeURIComponent(j.request?.serialNumber || ""));
    });

  const setRow = (i: number, k: keyof ResultRow, v: string) =>
    setRows((rs) => rs.map((r, n) => (n === i ? { ...r, [k]: v } : r)));

  if (loading) return <div className="p-8 text-sm text-slate-400">Loading…</div>;
  if (!req)
    return (
      <div className="p-8 text-sm text-red-600">
        {error || "Request not found."}{" "}
        <Link href="/lab-portal/requests" className="underline">
          Back to Test Requests
        </Link>
      </div>
    );

  const stage: string = req.stage || "";
  const open = stage === "PENDING_APPROVAL" || stage === "IN_PROGRESS";
  const inputCls =
    "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:bg-slate-50 disabled:text-slate-500";

  return (
    <div className="mx-auto max-w-[1100px] pb-40 pr-0 xl:pr-24">
      <div className="mb-1 text-sm text-slate-500">
        <Link href="/lab-portal/requests" className="hover:text-[#0092a0]">
          Test Requests
        </Link>{" "}
        / <span>{req.serialNumber || req.poNumber}</span>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl font-black text-slate-900">
          {req.serialNumber || req.poNumber}
        </h1>
        <span
          className={`rounded-full px-3 py-1 text-xs font-bold ${STAGE_STYLE[stage] || "bg-slate-100 text-slate-600"}`}
        >
          {STAGE_LABEL[stage] || "Closed"}
        </span>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {flash && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {flash}
        </div>
      )}

      {/* Request details */}
      <section className="mb-5 rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-500">Request</h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-3">
          {(
            [
              ["Serial No.", req.serialNumber],
              ["Brand", req.brand],
              ["Mill", req.mill],
              ["Mill fabric no.", req.fabric],
              ["Tests", req.tests],
              ["Request date", day(req.requestDate)],
              ["PO number", req.poNumber],
              ["Est. cost", req.estimatedCost ? `$${req.estimatedCost}` : null],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-slate-400">{k}</dt>
              <dd className="font-semibold text-slate-800">{v || dash}</dd>
            </div>
          ))}
        </dl>
        {req.specialInstructions && (
          <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
            <span className="text-xs font-bold uppercase text-slate-400">Instructions </span>
            {req.specialInstructions}
          </div>
        )}
      </section>

      {/* Review decision */}
      {stage === "PENDING_APPROVAL" && (
        <section className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-amber-800">
            Review decision
          </h2>
          {!rejecting ? (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={approve}
                disabled={!!busy}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy === "approve" ? "Approving…" : "Approve"}
              </button>
              <button
                onClick={() => setRejecting(true)}
                disabled={!!busy}
                className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Reject
              </button>
            </div>
          ) : (
            <div>
              <label
                htmlFor="reject-reason"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Rejection reason (required)
              </label>
              <textarea
                id="reject-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                className={inputCls}
              />
              <div className="mt-2 flex gap-2">
                <button
                  onClick={reject}
                  disabled={!!busy || !reason.trim()}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {busy === "reject" ? "Rejecting…" : "Reject this request"}
                </button>
                <button
                  onClick={() => setRejecting(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm text-slate-600"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {stage === "REJECTED" && (
        <section className="mb-5 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900">
          <span className="font-bold">Rejected {day(req.rejectedAt)}.</span>{" "}
          {req.rejectionReason || ""}
        </section>
      )}

      {/* Lab entries */}
      <section className="mb-5 rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-500">
          Lab record
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label
              htmlFor="lab-received"
              className="mb-1 block text-xs font-semibold text-slate-600"
            >
              Lab Received Date
            </label>
            <input
              id="lab-received"
              type="date"
              value={received}
              disabled={!open}
              onChange={(e) => setReceived(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="lab-ready" className="mb-1 block text-xs font-semibold text-slate-600">
              Estimated Ready Date
            </label>
            <input
              id="lab-ready"
              type="date"
              value={ready}
              disabled={!open}
              onChange={(e) => setReady(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label
              htmlFor="lab-report-no"
              className="mb-1 block text-xs font-semibold text-slate-600"
            >
              Report No.
            </label>
            <input
              id="lab-report-no"
              type="text"
              value={reportNo}
              disabled={!open}
              onChange={(e) => setReportNo(e.target.value)}
              placeholder="Your lab's report number"
              className={inputCls}
            />
          </div>
        </div>
      </section>

      {/* Results */}
      <section className="mb-5 rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="mb-1 text-sm font-bold uppercase tracking-wide text-slate-500">
          Test results
        </h2>
        <p className="mb-3 text-xs text-slate-500">
          One row per result. A report with two organisms before and after washing is four rows. Use
          N/A for a test that only reports a value.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="pb-2 pr-2">Test method / standard</th>
                <th className="pb-2 pr-2">Condition / organism</th>
                <th className="pb-2 pr-2">Value</th>
                <th className="pb-2 pr-2">Unit</th>
                <th className="pb-2 pr-2">Verdict</th>
                <th className="pb-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="py-1 pr-2">
                    <input
                      id={`res-method-${i}`}
                      aria-label="Test method"
                      value={r.method}
                      disabled={!open}
                      onChange={(e) => setRow(i, "method", e.target.value)}
                      placeholder="AATCC 100, ISO 20743, ICP"
                      className={inputCls}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input
                      id={`res-condition-${i}`}
                      aria-label="Condition or organism"
                      value={r.condition}
                      disabled={!open}
                      onChange={(e) => setRow(i, "condition", e.target.value)}
                      placeholder="S. aureus, 50 washes"
                      className={inputCls}
                    />
                  </td>
                  <td className="w-28 py-1 pr-2">
                    <input
                      id={`res-value-${i}`}
                      aria-label="Value"
                      value={r.value}
                      disabled={!open}
                      onChange={(e) => setRow(i, "value", e.target.value)}
                      placeholder="99.9"
                      className={inputCls}
                    />
                  </td>
                  <td className="w-24 py-1 pr-2">
                    <input
                      id={`res-unit-${i}`}
                      aria-label="Unit"
                      value={r.unit}
                      disabled={!open}
                      onChange={(e) => setRow(i, "unit", e.target.value)}
                      placeholder="%, log, ppm"
                      className={inputCls}
                    />
                  </td>
                  <td className="w-28 py-1 pr-2">
                    <select
                      id={`res-verdict-${i}`}
                      aria-label="Verdict"
                      value={r.verdict}
                      disabled={!open}
                      onChange={(e) => setRow(i, "verdict", e.target.value)}
                      className={inputCls}
                    >
                      <option value="">{dash}</option>
                      <option value="PASS">Pass</option>
                      <option value="FAIL">Fail</option>
                      <option value="NA">N/A</option>
                    </select>
                  </td>
                  <td className="py-1 text-right">
                    {open && rows.length > 1 && (
                      <button
                        onClick={() => setRows((rs) => rs.filter((_, n) => n !== i))}
                        className="rounded px-2 py-1 text-xs text-slate-400 hover:text-red-600"
                        aria-label="Remove row"
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {open && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              onClick={() => setRows((rs) => [...rs, { ...BLANK }])}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              + Add row
            </button>
            <button
              onClick={() => setRows((rs) => [...rs, { ...rs[rs.length - 1] }])}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Duplicate previous row
            </button>
          </div>
        )}
      </section>

      {/* Report */}
      <section className="mb-5 rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-500">Report</h2>
        {req.reports?.length > 0 && (
          <ul className="mb-3 space-y-1 text-sm">
            {req.reports.map((d: any) => (
              <li key={d.id}>
                <a
                  href={`/api/documents/${d.id}/download`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#0092a0] underline"
                >
                  {d.filename}
                </a>{" "}
                <span className="text-xs text-slate-400">uploaded {day(d.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
        {open && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={save}
              disabled={!!busy}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-black disabled:opacity-50"
            >
              {busy === "save" ? "Saving…" : "Save"}
            </button>
            <input
              ref={fileRef}
              id="report-file"
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) upload(f);
              }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={!!busy || stage !== "IN_PROGRESS"}
              className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-700 disabled:opacity-50"
            >
              {busy === "upload" ? "Uploading…" : "Upload Report"}
            </button>
            <span className="text-xs text-slate-500">
              {stage !== "IN_PROGRESS"
                ? "Approve the request before uploading its report."
                : "PDF only. Needs the Report No. and at least one result row. Uploading marks the test Completed."}
            </span>
          </div>
        )}
        {!open && !req.reports?.length && (
          <p className="text-sm text-slate-500">No report is attached to this test.</p>
        )}
      </section>
    </div>
  );
}
