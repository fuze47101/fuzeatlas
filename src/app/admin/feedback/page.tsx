// @ts-nocheck
"use client";

/**
 * /admin/feedback — triage page for user-submitted feedback.
 *
 * Filters by status + category. Inline edit of triage notes, resolution, and status.
 * Marking FIXED with a resolution note sends an email to the requester (server side).
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/i18n";

type Status =
  | "NEW"
  | "TRIAGED"
  | "ACCEPTED"
  | "IN_PROGRESS"
  | "FIXED"
  | "REJECTED"
  | "DUPLICATE"
  | "CLOSED";

const STATUS_ORDER: Status[] = [
  "NEW",
  "TRIAGED",
  "ACCEPTED",
  "IN_PROGRESS",
  "FIXED",
  "REJECTED",
  "DUPLICATE",
  "CLOSED",
];

const STATUS_STYLE: Record<Status, string> = {
  NEW: "bg-red-100 text-red-800 border-red-200",
  TRIAGED: "bg-amber-100 text-amber-800 border-amber-200",
  ACCEPTED: "bg-blue-100 text-blue-800 border-blue-200",
  IN_PROGRESS: "bg-cyan-100 text-cyan-800 border-cyan-200",
  FIXED: "bg-emerald-100 text-emerald-800 border-emerald-200",
  REJECTED: "bg-slate-200 text-slate-700 border-slate-300",
  DUPLICATE: "bg-slate-100 text-slate-600 border-slate-200",
  CLOSED: "bg-slate-100 text-slate-500 border-slate-200",
};

function getCategoryLabels(T: any): Record<string, { label: string; icon: string }> {
  return {
    PROBLEM: { label: T.catBroken, icon: "💥" },
    ERROR: { label: T.catError, icon: "⚠️" },
    BROKEN_LINK: { label: T.catBrokenLink, icon: "🔗" },
    CONFUSING: { label: T.catConfusing, icon: "❓" },
    MISSING: { label: T.catMissing, icon: "🧩" },
    SUGGESTION: { label: T.catSuggestion, icon: "💡" },
    OTHER: { label: T.catOther, icon: "💬" },
  };
}

interface FeedbackReport {
  id: string;
  createdAt: string;
  status: Status;
  category: string;
  title: string;
  description: string;
  url?: string;
  portal?: string;
  userName?: string;
  userEmail?: string;
  userRole?: string;
  userAgent?: string;
  viewport?: string;
  screenshotUrl?: string;
  triageNotes?: string;
  resolution?: string;
  resolutionUrl?: string;
  notifiedAt?: string;
  resolvedAt?: string;
  priority?: number;
}

export default function AdminFeedbackPage() {
  const { t } = useI18n();
  const T = t.feedbackTriagePage;
  const CATEGORY_LABELS = getCategoryLabels(T);
  const [reports, setReports] = useState<FeedbackReport[]>([]);
  const [byStatus, setByStatus] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  // Opens on what still needs work. Fixed and closed tickets are history,
  // one click away under their own chips or "All".
  const [statusFilter, setStatusFilter] = useState<string>("OPEN");
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  // Inline resolve modal — replaces the CLI step for the 90% case.
  const [resolveTarget, setResolveTarget] = useState<FeedbackReport | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (categoryFilter) params.set("category", categoryFilter);
    try {
      const res = await fetch(`/api/admin/feedback?${params.toString()}`);
      const j = await res.json();
      if (j.ok) {
        setReports(j.reports || []);
        setByStatus(j.byStatus || {});
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const updateReport = async (id: string, patch: any) => {
    setSaving(id);
    try {
      const res = await fetch(`/api/admin/feedback/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const j = await res.json();
      if (j.ok) {
        setReports((prev) => prev.map((r) => (r.id === id ? { ...r, ...j.report } : r)));
        if (j.notified) {
          // inline flash
          window.alert(T.fixedAlert);
        }
      } else {
        window.alert(T.failedPrefix + (j.error || T.failedUnknown));
      }
    } catch (err: any) {
      window.alert(T.failedPrefix + err.message);
    } finally {
      setSaving(null);
    }
  };

  const openCount =
    (byStatus.NEW || 0) +
    (byStatus.TRIAGED || 0) +
    (byStatus.ACCEPTED || 0) +
    (byStatus.IN_PROGRESS || 0);

  const totalCount = Object.values(byStatus).reduce((a, b) => a + (b || 0), 0);

  const statusChips = useMemo(
    () =>
      STATUS_ORDER.map((s) => ({
        status: s,
        count: byStatus[s] || 0,
      })),
    [byStatus],
  );

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-2 text-sm text-slate-500 mb-1">
          <Link href="/admin" className="hover:text-[#00b4c3]">
            {T.crumbAdmin}
          </Link>
          <span>/</span>
          <span>{T.crumbCurrent}</span>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black text-slate-900">{T.title}</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {T.statsTpl
                .replace("{open}", String(openCount))
                .replace("{fixed}", String(byStatus.FIXED || 0))
                .replace("{shown}", String(reports.length))}
            </p>
          </div>
          <button
            onClick={load}
            className="px-3 py-1.5 bg-slate-900 text-white text-xs font-bold rounded-lg hover:bg-black"
          >
            {T.refresh}
          </button>
        </div>
      </div>

      {/* Status filter chips */}
      <div className="flex flex-wrap gap-2 mb-3">
        <button
          onClick={() => setStatusFilter("OPEN")}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${
            statusFilter === "OPEN"
              ? "bg-slate-900 text-white border-slate-900"
              : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
          }`}
        >
          {((T as any).openCountTpl || "Open ({count})").replace("{count}", String(openCount))}
        </button>
        <button
          onClick={() => setStatusFilter("")}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${
            statusFilter === ""
              ? "bg-slate-900 text-white border-slate-900"
              : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
          }`}
        >
          {T.allCountTpl.replace("{count}", String(totalCount || reports.length))}
        </button>
        {statusChips.map((c) => (
          <button
            key={c.status}
            onClick={() => setStatusFilter(c.status)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${
              statusFilter === c.status
                ? `${STATUS_STYLE[c.status]} ring-2 ring-offset-1 ring-slate-900`
                : STATUS_STYLE[c.status]
            }`}
          >
            {c.status.replace("_", " ")} ({c.count})
          </button>
        ))}
      </div>

      {/* Category filter */}
      <div className="flex flex-wrap gap-2 mb-6">
        <button
          onClick={() => setCategoryFilter("")}
          className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${
            categoryFilter === ""
              ? "bg-slate-900 text-white border-slate-900"
              : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
          }`}
        >
          {T.allCategories}
        </button>
        {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
          <button
            key={k}
            onClick={() => setCategoryFilter(k)}
            className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${
              categoryFilter === k
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {v.icon} {v.label}
          </button>
        ))}
      </div>

      {/* List */}
      {loading ? (
        <div className="text-slate-400 text-center py-16">{T.loading}</div>
      ) : reports.length === 0 ? (
        <div className="text-center py-16 bg-slate-50 rounded-xl border border-dashed border-slate-300">
          <div className="text-4xl mb-2">{T.emptyEmoji}</div>
          <p className="text-slate-500">{T.emptyText}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {reports.map((r) => {
            const expanded = expandedId === r.id;
            const cat = CATEGORY_LABELS[r.category] || { label: r.category, icon: "💬" };
            return (
              <div
                key={r.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                {/* Row header — clickable region expands; the Resolve
                    button is a sibling that stops propagation. */}
                <div className="w-full px-4 py-3 flex items-center gap-3 hover:bg-slate-50 transition">
                  <button
                    onClick={() => setExpandedId(expanded ? null : r.id)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <span className="text-xl">{cat.icon}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold border ${STATUS_STYLE[r.status]}`}
                        >
                          {r.status.replace("_", " ")}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                          {cat.label}
                        </span>
                        {r.portal && <span className="text-[10px] text-slate-400">{r.portal}</span>}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                        {r.title}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {r.userName || r.userEmail || T.anonymous}
                        {r.userRole ? ` · ${r.userRole}` : ""} ·{" "}
                        {new Date(r.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {r.screenshotUrl && <span className="text-xs text-slate-400">📎</span>}
                    <span className="text-slate-400 text-sm">{expanded ? "▾" : "▸"}</span>
                  </button>
                  {r.status !== "FIXED" &&
                    r.status !== "CLOSED" &&
                    r.status !== "REJECTED" &&
                    r.status !== "DUPLICATE" && (
                      <button
                        onClick={() => setResolveTarget(r)}
                        disabled={saving === r.id}
                        className="shrink-0 px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {T.resolveBtn}
                      </button>
                    )}
                </div>

                {/* Expanded body */}
                {expanded && (
                  <div className="border-t border-slate-100 bg-slate-50 p-4 space-y-4">
                    {/* Description */}
                    <div>
                      <p className="text-[10px] font-bold text-slate-500 uppercase mb-1">
                        {T.expandWhatSaid}
                      </p>
                      <p className="text-sm text-slate-800 whitespace-pre-wrap bg-white border border-slate-200 rounded-lg p-3">
                        {r.description}
                      </p>
                    </div>

                    {/* Context */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                        <p className="text-[10px] font-bold text-slate-400 uppercase">
                          {T.ctxPageUrl}
                        </p>
                        <p className="text-slate-700 break-all mt-0.5">{r.url || "—"}</p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                        <p className="text-[10px] font-bold text-slate-400 uppercase">
                          {T.ctxReporter}
                        </p>
                        <p className="text-slate-700 mt-0.5">
                          {r.userName || "—"}
                          {r.userEmail ? ` · ${r.userEmail}` : ""}
                          {r.userRole ? ` · ${r.userRole}` : ""}
                        </p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                        <p className="text-[10px] font-bold text-slate-400 uppercase">
                          {T.ctxViewport}
                        </p>
                        <p className="text-slate-700 mt-0.5 truncate">
                          {r.viewport || "—"}
                          {r.userAgent ? ` · ${r.userAgent.slice(0, 60)}` : ""}
                        </p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                        <p className="text-[10px] font-bold text-slate-400 uppercase">
                          {T.ctxNotified}
                        </p>
                        <p className="text-slate-700 mt-0.5">
                          {r.notifiedAt
                            ? `✅ ${new Date(r.notifiedAt).toLocaleString()}`
                            : T.notifiedNo}
                        </p>
                      </div>
                    </div>

                    {/* Screenshot — routed through admin-gated proxy
                        so raw S3 URLs never leave the server. The
                        proxy short-lived-presigns reports that live
                        in the bucket+key shape. */}
                    {r.screenshotUrl && (
                      <div>
                        <p className="text-[10px] font-bold text-slate-500 uppercase mb-1">
                          {T.screenshotLabel}
                        </p>
                        <a
                          href={`/api/admin/feedback/${r.id}/screenshot`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <img
                            src={`/api/admin/feedback/${r.id}/screenshot`}
                            alt={T.screenshotAlt}
                            className="max-h-80 rounded-lg border border-slate-200 bg-white"
                          />
                        </a>
                      </div>
                    )}

                    {/* Triage notes */}
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 uppercase">
                        {T.triageNotesLabel}
                      </label>
                      <textarea
                        defaultValue={r.triageNotes || ""}
                        onBlur={(e) => {
                          const val = e.target.value;
                          if (val !== (r.triageNotes || "")) {
                            updateReport(r.id, { triageNotes: val });
                          }
                        }}
                        rows={2}
                        className="w-full mt-1 px-3 py-2 border border-slate-300 rounded-lg text-xs"
                        placeholder={T.triageNotesPlaceholder}
                      />
                    </div>

                    {/* Resolution (shown to user on FIXED) */}
                    <div>
                      <label className="text-[10px] font-bold text-emerald-700 uppercase">
                        {T.resolutionLabel}
                      </label>
                      <textarea
                        defaultValue={r.resolution || ""}
                        onBlur={(e) => {
                          const val = e.target.value;
                          if (val !== (r.resolution || "")) {
                            updateReport(r.id, { resolution: val });
                          }
                        }}
                        rows={2}
                        className="w-full mt-1 px-3 py-2 border border-emerald-300 bg-emerald-50/40 rounded-lg text-xs"
                        placeholder={T.resolutionPlaceholder}
                      />
                    </div>

                    {/* Status actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                      <span className="text-[10px] font-bold text-slate-500 uppercase">
                        {T.changeStatusLabel}
                      </span>
                      {STATUS_ORDER.filter((s) => s !== r.status).map((s) => {
                        const isFix = s === "FIXED";
                        return (
                          <button
                            key={s}
                            onClick={() => {
                              if (isFix && !r.resolution) {
                                const note = window.prompt(T.fixPromptMessage);
                                if (note === null) return;
                                updateReport(r.id, {
                                  status: s,
                                  resolution: note || r.resolution || "",
                                });
                              } else {
                                updateReport(r.id, { status: s });
                              }
                            }}
                            disabled={saving === r.id}
                            className={`px-3 py-1 rounded-md text-[11px] font-bold border ${STATUS_STYLE[s]} hover:opacity-80 disabled:opacity-40`}
                          >
                            {s.replace("_", " ")}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Inline Resolve modal — replaces the fzcron admin-resolve
          step for the 90% case. Reuses PATCH /api/admin/feedback/[id]
          which already handles the FIXED transition + email. */}
      {resolveTarget && (
        <ResolveModal
          report={resolveTarget}
          onClose={() => setResolveTarget(null)}
          onResolved={async (patch) => {
            await updateReport(resolveTarget.id, patch);
            setResolveTarget(null);
          }}
          saving={saving === resolveTarget.id}
        />
      )}
    </div>
  );
}

function ResolveModal({
  report,
  onClose,
  onResolved,
  saving,
}: {
  report: FeedbackReport;
  onClose: () => void;
  onResolved: (patch: any) => Promise<void> | void;
  saving: boolean;
}) {
  const { t } = useI18n();
  const T = t.feedbackTriagePage;
  const [status, setStatus] = useState<Status>("FIXED");
  const [resolution, setResolution] = useState<string>(report.resolution || "");
  const [notify, setNotify] = useState(true);

  // Email is only sent on FIXED transitions — disable the checkbox
  // for other terminal statuses so it can't look like it will fire.
  const willEmail = status === "FIXED" && !!report.userEmail && !report.notifiedAt;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl max-w-lg w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-slate-200">
          <p className="text-[10px] uppercase tracking-widest text-slate-500">{T.modalKicker}</p>
          <p className="text-sm font-bold text-slate-900 mt-1 line-clamp-2">{report.title}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {report.userName || report.userEmail || T.anonymous} ·{" "}
            {new Date(report.createdAt).toLocaleString()}
          </p>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
              {T.modalStatusLabel}
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as Status)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              disabled={saving}
            >
              <option value="FIXED">{T.modalStatusFixed}</option>
              <option value="REJECTED">{T.modalStatusRejected}</option>
              <option value="DUPLICATE">{T.modalStatusDuplicate}</option>
              <option value="CLOSED">{T.modalStatusClosed}</option>
              <option value="TRIAGED">{T.modalStatusTriaged}</option>
              <option value="ACCEPTED">{T.modalStatusAccepted}</option>
              <option value="IN_PROGRESS">{T.modalStatusInProgress}</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-emerald-700 uppercase tracking-wider mb-1">
              {T.modalResolutionLabel}
            </label>
            <textarea
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              rows={4}
              placeholder={T.resolutionPlaceholder}
              className="w-full px-3 py-2 border border-emerald-300 bg-emerald-50/40 rounded-lg text-sm"
              disabled={saving}
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={notify}
              onChange={(e) => setNotify(e.target.checked)}
              disabled={!willEmail || saving}
              className="w-4 h-4"
            />
            <span>
              {T.notifyReporter}
              {!willEmail && (
                <span className="text-[11px] text-slate-400 ml-2">
                  {report.notifiedAt
                    ? T.notifyAlreadyNotified
                    : !report.userEmail
                      ? T.notifyNoEmail
                      : status !== "FIXED"
                        ? T.notifyOnlyOnFixed
                        : ""}
                </span>
              )}
            </span>
          </label>
        </div>

        <div className="px-5 py-4 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-lg disabled:opacity-50"
          >
            {T.modalCancel}
          </button>
          <button
            onClick={() =>
              onResolved({
                status,
                resolution: resolution || report.resolution || "",
                notify,
              })
            }
            disabled={saving}
            className="px-5 py-2 bg-emerald-600 text-white text-sm font-bold rounded-lg hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? T.modalSaving : T.resolveBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
