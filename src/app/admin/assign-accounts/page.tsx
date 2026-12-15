// @ts-nocheck
"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

/**
 * Assign Accounts — every brand and mill in one sortable list with its
 * country and account manager. Built for going through the leads with a
 * regional manager: filter to a country, tick the accounts, hand them to a
 * person, add the ones that are missing, and combine the duplicates.
 */

const PAGE = 150;
const STAGE_LABEL = {
  LEAD: "Lead",
  PRESENTATION: "Presentation",
  BRAND_EXPANSION: "Re-connect",
  BRAND_TESTING: "Brand testing",
  FACTORY_ONBOARDING: "Factory onboarding",
  FACTORY_TESTING: "Factory testing",
  PRODUCTION: "Production",
  CUSTOMER_WON: "Won",
};
const isLead = (a) => !a.stage || a.stage === "LEAD";
const key = (a) => `${a.t}:${a.id}`;
const fmtDate = (d) =>
  new Date(d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

export default function AssignAccountsPage() {
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState([]);
  const [people, setPeople] = useState([]);
  const [viewer, setViewer] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [stage, setStage] = useState("lead");
  const [country, setCountry] = useState("all");
  const [mgr, setMgr] = useState("all");
  const [sort, setSort] = useState({ col: "country", dir: 1 });
  const [shown, setShown] = useState(PAGE);
  const [sel, setSel] = useState(new Set());

  const [bulkUser, setBulkUser] = useState("");
  const [replace, setReplace] = useState(false);
  const [bulkCountry, setBulkCountry] = useState("");

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ type: "BRAND", name: "", country: "", userId: "" });

  const [merge, setMerge] = useState(null); // { keeper, preview }

  const load = async () => {
    try {
      const r = await fetch("/api/admin/assign-accounts").then((x) => x.json());
      if (!r.ok) throw new Error(r.error || "Could not load accounts");
      setAccounts(r.accounts);
      setPeople(r.people);
      setViewer(r.viewer);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("type")) setType(p.get("type"));
    if (p.get("stage")) setStage(p.get("stage"));
    if (p.get("q")) setQ(p.get("q"));
    load();
  }, []);

  const personName = useMemo(() => {
    const m = new Map();
    for (const p of people) m.set(p.id, p.name);
    return m;
  }, [people]);
  const personLabel = (p) => (p.distributor ? `${p.name} · ${p.distributor}` : p.name);
  const peopleOptions = useMemo(
    () =>
      people.map((p) => (
        <option key={p.id} value={p.id}>
          {personLabel(p)}
        </option>
      )),
    [people],
  );
  const ownerNames = (a) => a.owners.map((id) => personName.get(id) || "Former user").join(", ");

  // Everything but the country and manager filters: the base for their counts.
  const base = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return accounts.filter((a) => {
      if (type === "brand" && a.t !== "B") return false;
      if (type === "mill" && a.t !== "F") return false;
      if (stage === "lead" && !isLead(a)) return false;
      if (stage === "active" && isLead(a)) return false;
      if (needle && !a.name.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [accounts, q, type, stage]);

  const countries = useMemo(() => {
    const m = new Map();
    for (const a of base) if (a.country) m.set(a.country, (m.get(a.country) || 0) + 1);
    return [...m.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  }, [base]);
  const allCountries = useMemo(
    () => [...new Set(accounts.map((a) => a.country).filter(Boolean))].sort(),
    [accounts],
  );
  const mgrCounts = useMemo(() => {
    const m = new Map();
    for (const a of base) for (const id of a.owners) m.set(id, (m.get(id) || 0) + 1);
    return m;
  }, [base]);

  const rows = useMemo(() => {
    const list = base.filter((a) => {
      if (country === "none" ? a.country : country !== "all" && a.country !== country) return false;
      if (mgr === "none" ? a.owners.length : mgr !== "all" && !a.owners.includes(mgr)) return false;
      return true;
    });
    const val = (a) => {
      switch (sort.col) {
        case "name":
          return a.name.toLowerCase();
        case "type":
          return a.t;
        case "stage":
          return a.stage || "";
        case "country":
          return a.country ? a.country.toLowerCase() : "￿";
        case "mgr":
          return a.owners.length ? ownerNames(a).toLowerCase() : "￿";
        case "contacts":
          return a.contacts;
        case "created":
          return new Date(a.created).getTime();
      }
    };
    return list.sort((x, y) => {
      const a = val(x);
      const b = val(y);
      if (a < b) return -sort.dir;
      if (a > b) return sort.dir;
      return x.name.localeCompare(y.name);
    });
  }, [base, country, mgr, sort, personName]);

  useEffect(() => setShown(PAGE), [q, type, stage, country, mgr, sort]);

  const unassigned = useMemo(() => base.filter((a) => !a.owners.length).length, [base]);
  const noCountry = useMemo(() => base.filter((a) => !a.country).length, [base]);
  const selected = useMemo(() => accounts.filter((a) => sel.has(key(a))), [accounts, sel]);
  const visible = rows.slice(0, shown);
  const allVisibleTicked = visible.length > 0 && visible.every((a) => sel.has(key(a)));

  const post = async (body) => {
    const r = await fetch("/api/admin/assign-accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then((x) => x.json());
    if (!r.ok) throw new Error(r.error || "That did not save");
    return r;
  };
  const run = async (label, fn) => {
    setError("");
    setNotice("");
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const assignOne = (a, userId) =>
    run("row", async () => {
      await post({
        action: "assign",
        items: [{ t: a.t, id: a.id }],
        userId: userId || null,
        replace: true,
      });
      setAccounts((list) =>
        list.map((x) => (key(x) === key(a) ? { ...x, owners: userId ? [userId] : [] } : x)),
      );
    });

  const assignSelected = () =>
    run("assign", async () => {
      if (!bulkUser) throw new Error("Pick who to assign them to.");
      const userId = bulkUser === "none" ? null : bulkUser;
      const r = await post({
        action: "assign",
        items: selected.map((a) => ({ t: a.t, id: a.id })),
        userId,
        replace,
      });
      const who = userId ? personName.get(userId) : "nobody";
      setNotice(
        `${r.changed} account${r.changed === 1 ? "" : "s"} now assigned to ${who}.` +
          (r.skipped
            ? ` ${r.skipped} already had an account manager and were left alone. Tick "also reassign" to move them.`
            : ""),
      );
      setSel(new Set());
      await load();
    });

  const setCountrySelected = () =>
    run("country", async () => {
      const r = await post({
        action: "country",
        items: selected.map((a) => ({ t: a.t, id: a.id })),
        country: bulkCountry,
      });
      setNotice(
        `Country set to ${r.country} on ${r.changed} account${r.changed === 1 ? "" : "s"}.`,
      );
      setBulkCountry("");
      await load();
    });

  const similar = useMemo(() => {
    const n = form.name.trim().toLowerCase();
    if (n.length < 3) return [];
    return accounts.filter((a) => a.name.toLowerCase().includes(n)).slice(0, 8);
  }, [form.name, accounts]);

  const addAccount = () =>
    run("add", async () => {
      const r = await post({ action: "create", ...form, userId: form.userId || null });
      if (r.existed) {
        setNotice(`${r.name} is already in Atlas. It is shown below.`);
        setStage("all");
        setType("all");
        setCountry("all");
        setMgr("all");
        setQ(r.name);
      } else {
        setNotice(`${r.name} added.`);
        setForm({ ...form, name: "" });
      }
      await load();
    });

  // ── Combine duplicates ─────────────────────────────────────────────
  const sameType = selected.length >= 2 && selected.every((a) => a.t === selected[0].t);
  const openMerge = () => {
    const best = [...selected].sort(
      (a, b) => b.contacts - a.contacts || b.owners.length - a.owners.length,
    )[0];
    setMerge({ keeper: best.id, preview: null });
  };
  const mergeCall = async (dryRun) => {
    const r = await fetch("/api/admin/dedupe/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entityType: selected[0].t === "B" ? "BRAND" : "FACTORY",
        keeperId: merge.keeper,
        loserIds: selected.filter((a) => a.id !== merge.keeper).map((a) => a.id),
        dryRun,
      }),
    }).then((x) => x.json());
    if (!r.ok) throw new Error(r.error || "Could not combine these accounts");
    return r;
  };
  const previewMerge = () =>
    run("merge", async () => {
      const r = await mergeCall(true);
      setMerge((m) => ({ ...m, preview: r }));
    });
  const commitMerge = () =>
    run("merge", async () => {
      const r = await mergeCall(false);
      setNotice(
        `Combined ${selected.length} accounts into ${r.keeperName}. Contacts, notes and history moved onto it.`,
      );
      setMerge(null);
      setSel(new Set());
      await load();
    });

  const th = (col, children, className = "") => (
    <th
      key={col}
      onClick={() => setSort((s) => ({ col, dir: s.col === col ? -s.dir : 1 }))}
      className={`cursor-pointer select-none px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-slate-500 hover:text-slate-800 ${className}`}
    >
      {children}
      {sort.col === col ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
    </th>
  );
  if (loading)
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-blue-600" />
      </div>
    );

  return (
    <div className="mx-auto max-w-[1300px] px-4 py-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-800">Assign Accounts</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Every brand and mill in Atlas with its country and account manager. Sort or filter the
            list, tick the accounts and hand them to a person. An assigned account shows up in that
            person&apos;s book.
          </p>
        </div>
        <button
          onClick={() => setAdding((v) => !v)}
          className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white hover:bg-blue-700"
        >
          {adding ? "Close" : "Add an account"}
        </button>
      </div>

      {adding && (
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
            <label className="text-xs font-semibold text-slate-600">
              Type
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                <option value="BRAND">Brand</option>
                <option value="FACTORY">Mill</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600 md:col-span-2">
              Name
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Company name"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Country
              <input
                list="aa-countries"
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                placeholder="Taiwan"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Account manager
              <select
                value={form.userId}
                onChange={(e) => setForm({ ...form, userId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                <option value="">Nobody yet</option>
                {peopleOptions}
              </select>
            </label>
          </div>
          {similar.length > 0 && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span className="font-bold">Already in Atlas with a similar name: </span>
              {similar.map((a, i) => (
                <span key={key(a)}>
                  {i > 0 && " · "}
                  <Link
                    href={a.t === "B" ? `/brands/${a.id}` : `/factories/${a.id}`}
                    target="_blank"
                    className="underline"
                  >
                    {a.name}
                  </Link>{" "}
                  ({a.t === "B" ? "brand" : "mill"}
                  {a.owners.length ? `, ${ownerNames(a)}` : ", no account manager"})
                </span>
              ))}
            </div>
          )}
          <div className="mt-3">
            <button
              onClick={addAccount}
              disabled={!!busy || form.name.trim().length < 2}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {busy === "add" ? "Adding…" : "Add to Atlas"}
            </button>
          </div>
        </div>
      )}
      <datalist id="aa-countries">
        {allCountries.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border bg-white px-3 py-2">
          <p className="text-xl font-black text-slate-800">{base.length.toLocaleString()}</p>
          <p className="text-[10px] font-semibold uppercase text-slate-500">
            Accounts in this view
          </p>
        </div>
        <button
          onClick={() => setMgr("none")}
          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left hover:shadow"
        >
          <p className="text-xl font-black text-amber-700">{unassigned.toLocaleString()}</p>
          <p className="text-[10px] font-semibold uppercase text-amber-700">No account manager</p>
        </button>
        <button
          onClick={() => setCountry("none")}
          className="rounded-lg border bg-white px-3 py-2 text-left hover:shadow"
        >
          <p className="text-xl font-black text-slate-800">{noCountry.toLocaleString()}</p>
          <p className="text-[10px] font-semibold uppercase text-slate-500">No country recorded</p>
        </button>
        <div className="rounded-lg border bg-white px-3 py-2">
          <p className="text-xl font-black text-slate-800">{rows.length.toLocaleString()}</p>
          <p className="text-[10px] font-semibold uppercase text-slate-500">Match the filters</p>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-1 gap-2 md:grid-cols-6">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by name"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm md:col-span-2"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
        >
          <option value="all">Brands and mills</option>
          <option value="brand">Brands only</option>
          <option value="mill">Mills only</option>
        </select>
        <select
          value={stage}
          onChange={(e) => setStage(e.target.value)}
          className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
        >
          <option value="lead">Leads</option>
          <option value="active">Past lead stage</option>
          <option value="all">All stages</option>
        </select>
        <select
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
        >
          <option value="all">All countries</option>
          <option value="none">No country recorded ({noCountry})</option>
          {countries.map(([c, n]) => (
            <option key={c} value={c}>
              {c} ({n})
            </option>
          ))}
        </select>
        <select
          value={mgr}
          onChange={(e) => setMgr(e.target.value)}
          className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
        >
          <option value="all">Any account manager</option>
          <option value="none">No account manager ({unassigned})</option>
          {people
            .filter((p) => mgrCounts.get(p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {personLabel(p)} ({mgrCounts.get(p.id)})
              </option>
            ))}
        </select>
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="border-b bg-slate-50">
            <tr>
              <th className="w-8 px-3 py-2">
                <input
                  type="checkbox"
                  checked={allVisibleTicked}
                  onChange={() =>
                    setSel((s) => {
                      const n = new Set(s);
                      visible.forEach((a) => (allVisibleTicked ? n.delete(key(a)) : n.add(key(a))));
                      return n;
                    })
                  }
                  title="Tick every account shown"
                />
              </th>
              {th("name", "Account")}
              {th("type", "Type")}
              {th("stage", "Stage")}
              {th("country", "Country")}
              {th("mgr", "Account manager")}
              {th("contacts", "Contacts", "text-right")}
              {th("created", "Added")}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-12 text-center text-slate-400">
                  No accounts match these filters.
                </td>
              </tr>
            )}
            {visible.map((a) => (
              <tr
                key={key(a)}
                className={`border-b last:border-0 ${sel.has(key(a)) ? "bg-blue-50" : ""}`}
              >
                <td className="px-3 py-2">
                  <input
                    type="checkbox"
                    checked={sel.has(key(a))}
                    onChange={() =>
                      setSel((s) => {
                        const n = new Set(s);
                        n.has(key(a)) ? n.delete(key(a)) : n.add(key(a));
                        return n;
                      })
                    }
                  />
                </td>
                <td className="px-3 py-2">
                  <Link
                    href={a.t === "B" ? `/brands/${a.id}` : `/factories/${a.id}`}
                    target="_blank"
                    className="font-semibold text-blue-700 hover:underline"
                  >
                    {a.name}
                  </Link>
                </td>
                <td className="px-3 py-2 text-xs text-slate-600">
                  {a.t === "B" ? "Brand" : "Mill"}
                </td>
                <td className="px-3 py-2 text-xs text-slate-600">
                  {a.stage ? STAGE_LABEL[a.stage] || a.stage : "Lead"}
                </td>
                <td className="px-3 py-2 text-xs" title={a.loc || ""}>
                  {a.country || <span className="text-slate-300">not recorded</span>}
                </td>
                <td className="px-3 py-2">
                  <select
                    value={a.owners[0] || ""}
                    disabled={!!busy}
                    onChange={(e) => assignOne(a, e.target.value)}
                    className={`w-full max-w-[220px] rounded-md border px-2 py-1 text-xs ${
                      a.owners.length
                        ? "border-slate-300 text-slate-800"
                        : "border-amber-300 bg-amber-50 text-amber-800"
                    }`}
                  >
                    <option value="">No account manager</option>
                    {a.owners[0] && !personName.has(a.owners[0]) && (
                      <option value={a.owners[0]}>Former user</option>
                    )}
                    {peopleOptions}
                  </select>
                  {a.owners.length > 1 && (
                    <span className="ml-1 text-[10px] text-slate-500" title={ownerNames(a)}>
                      +{a.owners.length - 1} co-owner{a.owners.length > 2 ? "s" : ""}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right text-xs text-slate-600">{a.contacts || ""}</td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">
                  {fmtDate(a.created)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > shown && (
        <div className="mt-3 text-center">
          <button
            onClick={() => setShown((n) => n + PAGE)}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Show {Math.min(PAGE, rows.length - shown)} more (
            {(rows.length - shown).toLocaleString()} not shown)
          </button>
        </div>
      )}

      {selected.length > 0 && (
        <div className="sticky bottom-0 z-30 mt-4 rounded-t-xl border border-slate-300 bg-white shadow-[0_-4px_16px_rgba(0,0,0,0.08)]">
          <div className="px-4 py-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-bold text-slate-800">
                {selected.length} account{selected.length === 1 ? "" : "s"} ticked
              </p>
              <button
                onClick={() => setSel(new Set())}
                className="text-xs text-slate-500 underline"
              >
                Clear
              </button>
            </div>
            {merge ? (
              <div className="rounded-lg border border-violet-200 bg-violet-50 p-3">
                <p className="mb-2 text-sm font-bold text-violet-900">
                  Combine into one account. Pick the one to keep:
                </p>
                <div className="mb-2 flex flex-wrap gap-x-5 gap-y-1">
                  {selected.map((a) => (
                    <label key={a.id} className="flex items-center gap-1.5 text-sm">
                      <input
                        type="radio"
                        checked={merge.keeper === a.id}
                        onChange={() => setMerge({ keeper: a.id, preview: null })}
                      />
                      {a.name}
                      <span className="text-xs text-slate-500">
                        ({a.contacts} contact{a.contacts === 1 ? "" : "s"}
                        {a.owners.length ? `, ${ownerNames(a)}` : ""})
                      </span>
                    </label>
                  ))}
                </div>
                {merge.preview && (
                  <p className="mb-2 text-xs text-violet-900">
                    {Object.keys(merge.preview.moved || {}).length
                      ? "Moves onto the kept account: " +
                        Object.entries(merge.preview.moved)
                          .map(([k, v]) => `${v} ${k}`)
                          .join(", ") +
                        ". "
                      : "The other accounts hold nothing to move. "}
                    The other {selected.length - 1} account{selected.length > 2 ? "s are" : " is"}{" "}
                    then removed. This cannot be undone.
                  </p>
                )}
                <div className="flex gap-2">
                  {!merge.preview ? (
                    <button
                      onClick={previewMerge}
                      disabled={!!busy}
                      className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-violet-700 disabled:opacity-50"
                    >
                      {busy === "merge" ? "Checking…" : "Check what will move"}
                    </button>
                  ) : (
                    <button
                      onClick={commitMerge}
                      disabled={!!busy}
                      className="rounded-lg bg-violet-700 px-3 py-1.5 text-sm font-bold text-white hover:bg-violet-800 disabled:opacity-50"
                    >
                      {busy === "merge" ? "Combining…" : "Combine now"}
                    </button>
                  )}
                  <button
                    onClick={() => setMerge(null)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={bulkUser}
                    onChange={(e) => setBulkUser(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
                  >
                    <option value="">Assign to…</option>
                    {peopleOptions}
                    <option value="none">Nobody (clear the account manager)</option>
                  </select>
                  <button
                    onClick={assignSelected}
                    disabled={!!busy || !bulkUser}
                    className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {busy === "assign" ? "Assigning…" : "Assign"}
                  </button>
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={replace}
                      onChange={(e) => setReplace(e.target.checked)}
                    />
                    also reassign ones that already have an account manager
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    list="aa-countries"
                    value={bulkCountry}
                    onChange={(e) => setBulkCountry(e.target.value)}
                    placeholder="Set country…"
                    className="w-36 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                  />
                  <button
                    onClick={setCountrySelected}
                    disabled={!!busy || !bulkCountry.trim()}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Set
                  </button>
                </div>
                {selected.length >= 2 && (
                  <button
                    onClick={openMerge}
                    disabled={!sameType || viewer?.role !== "ADMIN"}
                    title={
                      viewer?.role !== "ADMIN"
                        ? "Only an admin can combine accounts"
                        : sameType
                          ? "Fold these into one account"
                          : "Tick only brands or only mills to combine them"
                    }
                    className="rounded-lg border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-700 hover:bg-violet-50 disabled:opacity-40"
                  >
                    Combine duplicates
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
