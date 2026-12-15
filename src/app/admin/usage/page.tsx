// @ts-nocheck
"use client";
import { useEffect, useMemo, useState } from "react";

/**
 * Usage — who opened Atlas, how many days, how many pages, and what they
 * worked in. The list to hold people to. Staff only.
 */

const GROUPS = ["Staff", "Distributor", "Brand", "Mill", "Lab"];
const PLURAL = {
  Staff: "Staff",
  Distributor: "Distributors",
  Brand: "Brands",
  Mill: "Mills",
  Lab: "Labs",
};

function ago(d) {
  if (!d) return null;
  const ms = Date.now() - new Date(d).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.floor(h / 24);
  if (days < 31) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(d).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function UsagePage() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [group, setGroup] = useState("Staff");
  const [show, setShow] = useState("all");
  const [sort, setSort] = useState({ col: "days", dir: -1 });

  useEffect(() => {
    setData(null);
    fetch(`/api/admin/usage?days=${days}`)
      .then((r) => r.json())
      .then((r) => (r.ok ? setData(r) : setError(r.error || "Could not load usage")))
      .catch((e) => setError(e.message));
  }, [days]);

  const rows = useMemo(() => {
    if (!data) return [];
    const list = data.people.filter((p) => {
      if (group !== "all" && p.group !== group) return false;
      if (show === "active" && !p.days) return false;
      if (show === "quiet" && (p.days || p.checkins)) return false;
      return true;
    });
    const val = (p) => {
      if (sort.col === "name") return p.name.toLowerCase();
      if (sort.col === "org") return (p.org || p.role || "").toLowerCase();
      if (sort.col === "seen") return p.lastSeenAt ? new Date(p.lastSeenAt).getTime() : 0;
      if (sort.col === "login") return p.lastLoginAt ? new Date(p.lastLoginAt).getTime() : 0;
      return p[sort.col] || 0;
    };
    return list.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x < y) return -sort.dir;
      if (x > y) return sort.dir;
      return b.views - a.views || a.name.localeCompare(b.name);
    });
  }, [data, group, show, sort]);

  const th = (col, label, cls = "") => (
    <th
      key={col}
      onClick={() =>
        setSort((s) => ({
          col,
          dir: s.col === col ? -s.dir : col === "name" || col === "org" ? 1 : -1,
        }))
      }
      className={`cursor-pointer select-none px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-slate-500 hover:text-slate-800 ${cls}`}
    >
      {label}
      {sort.col === col ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
    </th>
  );

  const partial = data?.trackingSince && new Date(data.trackingSince) > new Date(data.since);

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-800">Usage</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Who opened Atlas, on how many days, and what they worked in. A day counts when the
            person opened at least one page.
          </p>
        </div>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value={1}>Last 24 hours</option>
          <option value={7}>Last 7 days</option>
          <option value={14}>Last 14 days</option>
          <option value={30}>Last 30 days</option>
        </select>
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {!data && !error && (
        <div className="flex h-48 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-blue-600" />
        </div>
      )}

      {data && (
        <>
          {(partial || !data.trackingSince) && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {data.trackingSince
                ? `Page tracking began ${new Date(data.trackingSince).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}. Nothing earlier was recorded, so this period is partial. My Book check-ins go back further.`
                : "Page tracking has just been switched on. Figures fill in as people open Atlas. My Book check-ins are already counted."}
            </div>
          )}

          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {data.groups.map((g) => (
              <button
                key={g.group}
                onClick={() => setGroup(g.group)}
                className={`rounded-lg border px-3 py-2 text-left hover:shadow ${
                  group === g.group ? "border-cyan-400 bg-cyan-50" : "bg-white"
                }`}
              >
                <p className="text-xl font-black text-slate-800">
                  {g.active}
                  <span className="text-sm font-semibold text-slate-400"> of {g.total}</span>
                </p>
                <p className="text-[10px] font-semibold uppercase text-slate-500">
                  {PLURAL[g.group]} who opened Atlas
                </p>
              </button>
            ))}
          </div>

          <div className="mb-3 flex flex-wrap gap-2">
            <select
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="all">Everyone</option>
              {GROUPS.map((g) => (
                <option key={g} value={g}>
                  {PLURAL[g]}
                </option>
              ))}
            </select>
            <select
              value={show}
              onChange={(e) => setShow(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="all">Active and not</option>
              <option value="active">Opened Atlas in this period</option>
              <option value="quiet">Did not open Atlas or check in</option>
            </select>
            <span className="self-center text-sm text-slate-500">{rows.length} people</span>
          </div>

          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-sm">
              <thead className="border-b bg-slate-50">
                <tr>
                  {th("name", "Person")}
                  {th("org", "Company or role")}
                  {th("days", `Days active (of ${data.days})`)}
                  {th("views", "Pages opened")}
                  {th("checkins", "My Book check-ins")}
                  {th("accounts", "Accounts in book")}
                  <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    Mostly in
                  </th>
                  {th("seen", "Last seen")}
                  {th("login", "Last sign-in")}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-3 py-10 text-center text-slate-400">
                      Nobody matches.
                    </td>
                  </tr>
                )}
                {rows.map((p) => {
                  const quiet = !p.days && !p.checkins;
                  return (
                    <tr
                      key={p.id}
                      className={`border-b last:border-0 ${quiet ? "bg-amber-50/50" : ""}`}
                    >
                      <td className="px-3 py-2 font-semibold text-slate-800">{p.name}</td>
                      <td className="px-3 py-2 text-xs text-slate-600">
                        {p.org || p.role.replace(/_/g, " ").toLowerCase()}
                      </td>
                      <td className="px-3 py-2">
                        <span className={p.days ? "font-bold text-emerald-700" : "text-slate-400"}>
                          {p.days}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-700">{p.views || ""}</td>
                      <td className="px-3 py-2 text-slate-700">{p.checkins || ""}</td>
                      <td className="px-3 py-2 text-slate-700">{p.accounts || ""}</td>
                      <td className="px-3 py-2 text-xs text-slate-600">{p.topArea}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">
                        {ago(p.lastSeenAt) || (
                          <span className="text-slate-300">not yet recorded</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">
                        {ago(p.lastLoginAt) || (
                          <span className="text-slate-300">not yet recorded</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
