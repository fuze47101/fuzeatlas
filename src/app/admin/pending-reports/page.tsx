// @ts-nocheck
"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import SearchableSelect, { type SelectOption } from "@/components/SearchableSelect";

/**
 * Reports to Import — every report PDF that was uploaded to Atlas and is not a
 * test yet. A reviewer reads what the parser found, assigns the brand, mill
 * and fabric, and imports it; several reports for the same fabric can be
 * imported in one go. Duplicates and non-reports are dismissed with a reason.
 */

const DISMISS_REASONS = ["Duplicate upload", "Already in Atlas", "Not a test report", "Wrong file"];

function sourceOf(r) {
  return r.labName || r.uploaderName || "No uploader recorded";
}
function fmtDate(d) {
  return new Date(d).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
function resultText(p) {
  const v = (p?.icp || []).filter((x) => x.value != null);
  return v.length ? v.map((x) => `${x.metal} ${x.value} ${x.unit}`).join(" · ") : null;
}
/** Read well enough to import without opening the PDF. */
function readyToImport(r) {
  const p = r.parse;
  if (!p || !p.testType || r.existingTestId || r.repeatOf) return false;
  if (p.testType === "ICP") return (p.icp || []).some((x) => x.value != null);
  return false;
}

export default function PendingReportsPage() {
  const [reports, setReports] = useState([]);
  const [importedThisWeek, setImportedThisWeek] = useState(0);
  const [reviewers, setReviewers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [source, setSource] = useState("all");
  const [view, setView] = useState("all"); // all | ready | open | dupes
  const [q, setQ] = useState("");
  const [focusId, setFocusId] = useState("");
  const [sel, setSel] = useState(new Set());

  // Assignment for a bulk import
  const [brands, setBrands] = useState<SelectOption[]>([]);
  const [factories, setFactories] = useState<SelectOption[]>([]);
  const [fabrics, setFabrics] = useState<SelectOption[]>([]);
  const [brand, setBrand] = useState({ id: null, name: null });
  const [factory, setFactory] = useState({ id: null, name: null });
  const [fabric, setFabric] = useState({ id: null, name: null });
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [reason, setReason] = useState(DISMISS_REASONS[0]);
  // What became of the report an email link points at, when it is no longer waiting.
  const [focusInfo, setFocusInfo] = useState(null);

  const load = async () => {
    try {
      const doc =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("doc")
          : null;
      const r = await fetch(
        "/api/admin/pending-reports" + (doc ? `?doc=${encodeURIComponent(doc)}` : ""),
      ).then((x) => x.json());
      if (!r.ok) throw new Error(r.error || "Could not load the list");
      setReports(r.reports || []);
      setFocusInfo(r.focus || null);
      // The report from the email is not in the queue any more: show the whole list under the note.
      if (r.focus) setFocusId("");
      setImportedThisWeek(r.importedThisWeek || 0);
      setReviewers(r.reviewers || []);
      setError("");
    } catch (e) {
      setError(e.message || "Could not load the list");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("imported")) setFlash("Report imported.");
    if (p.get("dismissed")) setFlash("Report removed from the queue.");
    if (p.get("doc")) setFocusId(p.get("doc"));
    load();
    Promise.all([
      fetch("/api/brands")
        .then((r) => r.json())
        .catch(() => ({})),
      fetch("/api/factories")
        .then((r) => r.json())
        .catch(() => ({})),
      fetch("/api/fabrics")
        .then((r) => r.json())
        .catch(() => ({})),
    ]).then(([b, f, fa]) => {
      if (b.ok && b.grouped) {
        const all = [];
        for (const stage of Object.values(b.grouped))
          for (const x of stage) all.push({ id: x.id, name: x.name, detail: x.pipelineStage });
        setBrands(all.sort((a, c) => a.name.localeCompare(c.name)));
      }
      if (f.ok && f.factories)
        setFactories(
          f.factories.map((x) => ({ id: x.id, name: x.name, detail: x.country || undefined })),
        );
      if (fa.ok && fa.fabrics)
        setFabrics(
          fa.fabrics.map((x) => {
            const sub =
              Array.isArray(x.submissions) && x.submissions.length ? x.submissions[0] : null;
            const fuze = x.fuzeNumber ?? sub?.fuzeFabricNumber ?? null;
            const label = [
              fuze ? `FUZE ${fuze}` : null,
              x.customerCode || sub?.customerFabricCode,
              x.factoryCode || sub?.factoryFabricCode,
            ].filter(Boolean);
            return {
              id: x.id,
              name: label.length
                ? label.join(" · ")
                : [x.brand, x.factory].filter(Boolean).join(" · ") || x.id,
              detail:
                [x.brand, x.factory, x.construction, x.color].filter(Boolean).join(" · ") ||
                undefined,
            };
          }),
        );
    });
  }, []);

  const sources = useMemo(() => {
    const m = new Map();
    for (const r of reports) m.set(sourceOf(r), (m.get(sourceOf(r)) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [reports]);

  const counts = useMemo(
    () => ({
      total: reports.length,
      ready: reports.filter(readyToImport).length,
      dupes: reports.filter((r) => r.existingTestId || r.repeatOf).length,
      unread: reports.filter((r) => !r.parse).length,
      oldest: reports.reduce((m, r) => Math.max(m, r.daysWaiting), 0),
    }),
    [reports],
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return reports.filter((r) => {
      if (focusId && r.id !== focusId) return false;
      if (source !== "all" && sourceOf(r) !== source) return false;
      const dupe = !!(r.existingTestId || r.repeatOf);
      if (view === "ready" && !readyToImport(r)) return false;
      if (view === "open" && (readyToImport(r) || dupe)) return false;
      if (view === "dupes" && !dupe) return false;
      if (!needle) return true;
      const p = r.parse || {};
      return [
        r.filename,
        r.labName,
        r.uploaderName,
        p.testReportNumber,
        p.labName,
        p.meta?.applicant,
        p.meta?.fabricCode,
        p.meta?.sampleColor,
        p.fabricInfo,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [reports, source, view, q, focusId]);

  const selected = reports.filter((r) => sel.has(r.id));
  const importable = selected.filter(readyToImport);
  const selKey = selected.map((r) => r.id).join(",");
  useEffect(() => {
    if (!selected.length) return;
    if (selected.every((r) => r.existingTestId)) setReason("Already in Atlas");
    else if (selected.every((r) => r.existingTestId || r.repeatOf)) setReason("Duplicate upload");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);
  const toggle = (id) =>
    setSel((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const allShownSelected = shown.length > 0 && shown.every((r) => sel.has(r.id));
  const toggleAll = () =>
    setSel((s) => {
      const n = new Set(s);
      if (allShownSelected) shown.forEach((r) => n.delete(r.id));
      else shown.forEach((r) => n.add(r.id));
      return n;
    });

  const readAll = async () => {
    setBusy("read");
    setOutcome(null);
    try {
      let remaining = counts.unread;
      const start = remaining;
      while (remaining > 0) {
        const r = await fetch("/api/admin/pending-reports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "scan", limit: 8 }),
        }).then((x) => x.json());
        if (!r.ok) throw new Error(r.error || "Reading stopped");
        if (!r.scanned) break;
        remaining = r.remaining;
        setProgress({ done: start - remaining, total: start, label: "Reading reports" });
      }
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
      setProgress(null);
    }
  };

  const importSelected = async () => {
    if (!importable.length) return;
    if (!brand.id && !factory.id && !fabric.id) {
      setError("Pick at least a brand, a mill or a fabric before importing.");
      return;
    }
    setError("");
    setBusy("import");
    const done = [];
    const failed = [];
    for (let i = 0; i < importable.length; i++) {
      const r = importable[i];
      const p = r.parse;
      setProgress({ done: i, total: importable.length, label: "Importing" });
      const ag = (p.icp || []).find((x) => x.metal === "Ag");
      const au = (p.icp || []).find((x) => x.metal === "Au");
      try {
        const res = await fetch("/api/tests/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            documentId: r.id,
            testType: p.testType,
            testReportNumber: p.testReportNumber || null,
            labName: p.labName || null,
            testDate: p.testDate || null,
            testMethodStd: p.testMethodStd || null,
            fabricInfo: p.fabricInfo || null,
            washCount: null,
            overallPass: null,
            brandId: brand.id || null,
            factoryId: factory.id || null,
            fabricId: fabric.id || null,
            agValue: ag?.value ?? null,
            auValue: au?.value ?? null,
            agUnit: (ag || au)?.unit || "ppm",
            forceDuplicate: false,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.ok) done.push(r);
        else failed.push({ r, error: data.error || `HTTP ${res.status}` });
      } catch (e) {
        failed.push({ r, error: e.message });
      }
    }
    setProgress(null);
    setBusy("");
    setOutcome({ kind: "import", done: done.length, failed });
    setSel(new Set(failed.map((f) => f.r.id)));
    await load();
  };

  const dismiss = async (ids, why) => {
    if (!ids.length) return;
    setBusy("dismiss");
    try {
      const r = await fetch("/api/admin/pending-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "dismiss", ids, reason: why }),
      }).then((x) => x.json());
      if (!r.ok) throw new Error(r.error || "Could not dismiss");
      setOutcome({ kind: "dismiss", done: r.dismissed, ids, failed: [] });
      setSel((s) => {
        const n = new Set(s);
        ids.forEach((i) => n.delete(i));
        return n;
      });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const restore = async (ids) => {
    await fetch("/api/admin/pending-reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore", ids }),
    });
    setOutcome(null);
    await load();
  };

  const tile = (n, label, tone = "slate", onClick = null, active = false) => (
    <button
      type="button"
      onClick={onClick || undefined}
      className={`rounded-xl border p-4 text-left ${active ? "border-cyan-500 ring-2 ring-cyan-100" : "border-slate-200"} ${onClick ? "hover:border-cyan-400" : "cursor-default"} bg-white`}
    >
      <p
        className={`text-2xl font-black ${tone === "amber" ? "text-amber-700" : tone === "green" ? "text-emerald-700" : "text-slate-800"}`}
      >
        {n}
      </p>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    </button>
  );

  return (
    <div className="mx-auto max-w-7xl p-4 pb-40 md:p-6 md:pb-40">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-800">Reports to Import</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Every test report uploaded to Atlas that is not a test yet. Check what was read, assign
            the brand, mill and fabric, and import it. Nothing here is visible to customers until it
            is imported.
          </p>
          {reviewers.length > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              Told about each new upload and sent the daily list: {reviewers.join(", ")}
            </p>
          )}
        </div>
        <Link
          href="/tests/upload"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Upload a report
        </Link>
      </div>

      {flash && (
        <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {flash}
        </div>
      )}
      {error && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {outcome && (
        <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
          {outcome.kind === "import" ? (
            <>
              <b>{outcome.done}</b> imported
              {outcome.failed.length ? (
                <>
                  , <b>{outcome.failed.length}</b> not imported:
                </>
              ) : (
                "."
              )}
              {outcome.failed.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-xs text-slate-700">
                  {outcome.failed.slice(0, 12).map((f) => (
                    <li key={f.r.id}>
                      {f.r.filename}: {f.error}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <b>{outcome.done}</b> taken off the list.{" "}
              <button
                className="font-semibold text-cyan-700 underline"
                onClick={() => restore(outcome.ids)}
              >
                Undo
              </button>
            </>
          )}
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {tile(counts.total, "Waiting", "amber", () => setView("all"), view === "all")}
        {tile(
          counts.ready,
          "Read, need assigning",
          "green",
          () => setView("ready"),
          view === "ready",
        )}
        {tile(
          counts.total - counts.ready - counts.dupes,
          "Need a person to read",
          "slate",
          () => setView("open"),
          view === "open",
        )}
        {tile(
          counts.dupes,
          "Possible duplicates",
          "slate",
          () => setView("dupes"),
          view === "dupes",
        )}
        {tile(importedThisWeek, "Imported in the last 7 days", "green")}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button
          onClick={() => setSource("all")}
          className={`rounded-full border px-3 py-1 text-xs font-semibold ${source === "all" ? "border-slate-800 bg-slate-800 text-white" : "border-slate-300 bg-white text-slate-700"}`}
        >
          All sources · {counts.total}
        </button>
        {sources.map(([name, n]) => (
          <button
            key={name}
            onClick={() => setSource(name)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${source === name ? "border-slate-800 bg-slate-800 text-white" : "border-slate-300 bg-white text-slate-700"}`}
          >
            {name} · {n}
          </button>
        ))}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search file, report no., applicant, fabric"
          className="ml-auto w-72 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        {counts.unread > 0 && (
          <button
            onClick={readAll}
            disabled={!!busy}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            Read {counts.unread} unread report{counts.unread === 1 ? "" : "s"}
          </button>
        )}
      </div>
      {focusInfo && (
        <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-slate-800">
          {focusInfo.state === "imported" && (
            <>
              <span className="font-semibold">{focusInfo.filename}</span> is no longer waiting. It
              was saved as a test
              {focusInfo.labName ? ` by ${focusInfo.labName}` : ""}
              {focusInfo.testReportNumber ? `, report no. ${focusInfo.testReportNumber}` : ""}.{" "}
              <Link
                href={`/tests/${focusInfo.testRunId}`}
                className="font-semibold text-cyan-700 underline"
              >
                Open the test
              </Link>{" "}
              to check it and set the brand, mill and fabric.
            </>
          )}
          {focusInfo.state === "dismissed" && (
            <>
              <span className="font-semibold">{focusInfo.filename}</span> was taken out of the queue
              {focusInfo.by ? ` by ${focusInfo.by}` : ""}
              {focusInfo.reason ? ` (${focusInfo.reason})` : ""}.{" "}
              <button
                className="font-semibold text-cyan-700 underline"
                disabled={!!busy}
                onClick={async () => {
                  await fetch("/api/admin/pending-reports", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "restore", ids: [focusInfo.id] }),
                  });
                  setFocusInfo(null);
                  setFocusId(focusInfo.id);
                  load();
                }}
              >
                Put it back in the queue
              </button>
            </>
          )}
          {(focusInfo.state === "missing" || focusInfo.state === "elsewhere") && (
            <>
              The report from your email is not in this queue
              {focusInfo.filename ? ` (${focusInfo.filename})` : ""}. It may be attached to a fabric
              submission or statement of work. The whole list is below.
            </>
          )}
        </div>
      )}
      {focusId && (
        <div className="mb-3 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-sm text-slate-800">
          Showing the report from your email.{" "}
          <button className="font-semibold text-cyan-700 underline" onClick={() => setFocusId("")}>
            Show the whole list
          </button>
        </div>
      )}
      {progress && (
        <div className="mb-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
          {progress.label}: {progress.done} of {progress.total}
          <div className="mt-1 h-1.5 w-full rounded bg-slate-100">
            <div
              className="h-1.5 rounded bg-cyan-500"
              style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[980px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
              <th className="w-9 px-3 py-2">
                <input
                  type="checkbox"
                  checked={allShownSelected}
                  onChange={toggleAll}
                  aria-label="Select all shown"
                />
              </th>
              <th className="px-3 py-2">Uploaded</th>
              <th className="px-3 py-2">File and source</th>
              <th className="px-3 py-2">Read from the report</th>
              <th className="px-3 py-2">Client details on the report</th>
              <th className="px-3 py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
            {!loading && shown.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-slate-500">
                  {reports.length
                    ? "Nothing matches this filter."
                    : "Nothing is waiting. Every uploaded report is a test."}
                </td>
              </tr>
            )}
            {shown.map((r) => {
              const p = r.parse;
              const res = resultText(p);
              return (
                <tr
                  key={r.id}
                  className={`border-b border-slate-100 align-top ${sel.has(r.id) ? "bg-cyan-50" : "hover:bg-slate-50"}`}
                >
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={sel.has(r.id)}
                      onChange={() => toggle(r.id)}
                      aria-label={`Select ${r.filename}`}
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <div className="font-semibold text-slate-800">{fmtDate(r.createdAt)}</div>
                    <div
                      className={`text-xs ${r.daysWaiting > 14 ? "font-semibold text-red-600" : r.daysWaiting > 3 ? "text-amber-700" : "text-slate-500"}`}
                    >
                      {r.daysWaiting === 0
                        ? "today"
                        : `${r.daysWaiting} day${r.daysWaiting === 1 ? "" : "s"} waiting`}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <a
                      href={r.downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all font-semibold text-cyan-700 hover:underline"
                    >
                      {r.filename}
                    </a>
                    <div className="text-xs text-slate-500">
                      {[r.labName, r.uploaderName].filter(Boolean).join(" · ") ||
                        "No uploader recorded"}
                    </div>
                    {r.existingTestId && (
                      <Link
                        href={`/tests/${r.existingTestId}`}
                        className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800"
                      >
                        Already in Atlas, open the test
                      </Link>
                    )}
                    {!r.existingTestId && r.repeatOf && (
                      <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                        Same report uploaded more than once
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {!p && <span className="text-xs text-slate-400">Not read yet</span>}
                    {p && !p.testType && (
                      <span className="text-xs text-slate-500">
                        Layout not recognized. Open it to read and enter the values.
                      </span>
                    )}
                    {p && p.testType && (
                      <>
                        <div className="font-semibold text-slate-800">
                          {[p.testType, res].filter(Boolean).join(" · ")}
                        </div>
                        <div className="text-xs text-slate-500">
                          {[p.testReportNumber, p.testDate, p.testMethodStd]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                        {(p.warnings || []).slice(0, 1).map((w, i) => (
                          <div key={i} className="mt-0.5 text-xs text-amber-700">
                            {w}
                          </div>
                        ))}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-700">
                    {p?.meta?.applicant && <div>{p.meta.applicant}</div>}
                    {p?.meta?.fabricCode && (
                      <div className="font-semibold">{p.meta.fabricCode}</div>
                    )}
                    {p?.meta?.sampleColor && <div>{p.meta.sampleColor}</div>}
                    {!p?.meta?.applicant && !p?.meta?.fabricCode && (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Link
                      href={`/tests/upload?doc=${r.id}`}
                      className="inline-block rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-700"
                    >
                      Review and import
                    </Link>
                    <button
                      onClick={() =>
                        dismiss(
                          [r.id],
                          r.existingTestId
                            ? "Already in Atlas"
                            : r.repeatOf
                              ? "Duplicate upload"
                              : "Not a test report",
                        )
                      }
                      disabled={!!busy}
                      className={`ml-2 rounded-lg border px-2 py-1.5 text-xs font-semibold hover:bg-white disabled:opacity-50 ${r.existingTestId || r.repeatOf ? "border-amber-400 text-amber-800" : "border-slate-300 text-slate-600"}`}
                    >
                      {r.existingTestId || r.repeatOf ? "Remove duplicate" : "Dismiss"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {selected.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-300 bg-white shadow-[0_-4px_16px_rgba(0,0,0,0.08)]">
          {/* Tina ticket cmxqydwcl: the Dismiss control sat under the floating help and
              ticket buttons. The extra space at the foot keeps every control above them. */}
          <div className="mx-auto max-w-7xl p-3 pb-20 md:px-6">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-slate-800">
                {selected.length} selected · {importable.length} can be imported as read
                {selected.length - importable.length > 0 && (
                  <span className="font-normal text-slate-500">
                    {" "}
                    · the other {selected.length - importable.length} need Review and import, or
                    Dismiss
                  </span>
                )}
              </span>
              <button
                className="text-xs font-semibold text-slate-500 underline"
                onClick={() => setSel(new Set())}
              >
                Clear selection
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <SearchableSelect
                label="Brand"
                options={brands}
                value={brand.id}
                displayValue={brand.name}
                onChange={(id, name) => setBrand({ id, name })}
                placeholder="Search brands"
              />
              <SearchableSelect
                label="Mill"
                options={factories}
                value={factory.id}
                displayValue={factory.name}
                onChange={(id, name) => setFactory({ id, name })}
                placeholder="Search mills"
              />
              <SearchableSelect
                label="Fabric"
                options={fabrics}
                value={fabric.id}
                displayValue={fabric.name}
                onChange={(id, name) => setFabric({ id, name })}
                placeholder="Search by FUZE number or code"
              />
              <div className="flex flex-col justify-end gap-2">
                <button
                  onClick={importSelected}
                  disabled={!!busy || !importable.length}
                  className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busy === "import"
                    ? "Importing…"
                    : `Import ${importable.length} report${importable.length === 1 ? "" : "s"}`}
                </button>
                <div className="flex gap-2">
                  <select
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    {DISMISS_REASONS.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <button
                    onClick={() =>
                      dismiss(
                        selected.map((r) => r.id),
                        reason,
                      )
                    }
                    disabled={!!busy}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {selected.every((r) => r.existingTestId || r.repeatOf)
                      ? `Remove ${selected.length} duplicate${selected.length === 1 ? "" : "s"}`
                      : `Dismiss ${selected.length}`}
                  </button>
                </div>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              The brand, mill and fabric you pick are applied to every report imported in this
              batch. Select reports for one fabric at a time.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
