// @ts-nocheck
"use client";

import { useAuth } from "@/lib/AuthContext";
import { useI18n } from "@/i18n";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MODULES, type ModuleDef } from "@/lib/modules";
import { HOME_JOBS, defaultHomeJob, type HomeJobKey } from "@/lib/home-jobs";

/**
 * Home — a staff member lands on the links their job uses every day
 * (see src/lib/home-jobs.ts). The full set of module cards sits below
 * under "Everything else", closed until asked for. Clicking a module
 * card drops you into the module and scopes the left sidebar to it.
 *
 * Card data is imported from `@/lib/modules` (shared with Sidebar).
 * Add a new page in ONE place (modules.ts) and it appears in both
 * the card and the scoped sidebar — no drift.
 */

export default function HomePage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [time, setTime] = useState(new Date());

  useEffect(() => {
    const tick = setInterval(() => setTime(new Date()), 60_000);
    return () => clearInterval(tick);
  }, []);

  const isInternal =
    user?.role && ["ADMIN", "EMPLOYEE", "SALES_MANAGER", "SALES_REP"].includes(user.role);
  const isAdmin = ["ADMIN", "EMPLOYEE"].includes(user?.role || "");

  useEffect(() => {
    // Non-internal users get bounced to their role-specific dashboard
    if (user && !isInternal) {
      if (user.role === "FACTORY_USER" || user.role === "FACTORY_MANAGER")
        router.push("/factory-portal");
      else if (user.role === "BRAND_USER") router.push("/brand-portal");
      else if (user.role === "DISTRIBUTOR_USER") router.push("/distributor-portal");
      else if (user.role === "LAB_USER") router.push("/lab-portal");
    }
  }, [user]);

  // Which job's home page to show, any live counts for its tiles, and
  // whether the full module list is open.
  const [job, setJob] = useState<HomeJobKey>(defaultHomeJob(user?.role));
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!user || !isInternal) return;
    fetch("/api/me/home")
      .then((r) => r.json())
      .then((r) => r?.ok && setJob(r.job))
      .catch(() => {});
    if (isAdmin)
      fetch("/api/admin/pending-counts")
        .then((r) => r.json())
        .then((r) => r && setCounts(r.counts || r))
        .catch(() => {});
    try {
      setMoreOpen(window.localStorage.getItem("atlas-home-more") === "1");
    } catch {}
  }, [user?.id]);

  const chooseJob = (key: HomeJobKey) => {
    setJob(key);
    fetch("/api/me/home", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job: key }),
    }).catch(() => {});
  };
  const toggleMore = () => {
    setMoreOpen((v) => {
      try {
        window.localStorage.setItem("atlas-home-more", v ? "0" : "1");
      } catch {}
      return !v;
    });
  };

  const hour = time.getHours();
  const greeting =
    hour < 12 ? t.home.goodMorning : hour < 18 ? t.home.goodAfternoon : t.home.goodEvening;
  const firstName = user?.name?.split(" ")[0] || "";

  // Translate module labels/blurbs where we have strings; fall back to the
  // English ones baked into modules.ts.
  const translatedModules = MODULES.map((m) => {
    const tMap: Record<string, { label: string; blurb: string }> = {
      // Phase 13E — sales-pipeline replaces the old business-development
      // key. Fall back to bizDev translation if the new salesPipeline key
      // isn't in en.ts yet.
      "sales-pipeline": {
        label: (t.home as any).salesPipeline || t.home.bizDev,
        blurb: (t.home as any).salesPipelineBlurb || t.home.bizDevBlurb,
      },
      operations: { label: t.home.operations, blurb: t.home.operationsBlurb },
      "quality-labs": { label: t.home.qualityLabs, blurb: t.home.qualityLabsBlurb },
      partners: { label: t.home.partners, blurb: t.home.partnersBlurb },
      resources: { label: t.home.resources, blurb: t.home.resourcesBlurb },
      admin: { label: t.home.admin, blurb: t.home.adminBlurb },
    };
    const translated = tMap[m.key];
    return translated ? { ...m, label: translated.label, blurb: translated.blurb } : m;
  });

  const modules = translatedModules.filter((m) => !m.adminOnly || isAdmin);

  const jobDef = HOME_JOBS.find((j) => j.key === job) || HOME_JOBS[0];
  const links = jobDef.links.filter((l) => !l.staffOnly || isAdmin);

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto">
      {/* Greeting */}
      <div className="mb-6">
        <p className="text-sm text-slate-600">
          {time.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        </p>
        <h1 className="text-3xl sm:text-4xl font-black text-slate-900 mt-1">
          {greeting}
          {firstName ? (
            <>
              , <bdi>{firstName}</bdi>
            </>
          ) : (
            ""
          )}
        </h1>
      </div>

      {/* Home page per job (Dec 2026): the five to seven links this person
          uses, with everything else one click down. The choice is saved on
          the user, so it follows them to any device. */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-400">
          {(t.home as any).showMe || "Show me"}
        </span>
        {HOME_JOBS.filter((j) => j.key !== "admin" || isAdmin).map((j) => (
          <button
            key={j.key}
            onClick={() => chooseJob(j.key)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
              j.key === jobDef.key
                ? "bg-[#00b4c3] text-white shadow"
                : "bg-white border border-slate-200 text-slate-600 hover:border-[#00b4c3] hover:text-[#00b4c3]"
            }`}
          >
            {j.label}
          </button>
        ))}
      </div>
      <p className="mb-4 text-sm text-slate-600">{jobDef.blurb}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {links.map((l) => {
          const n = l.countKey ? counts[l.countKey] : 0;
          return (
            <Link
              key={l.href + l.label}
              href={l.href}
              className="group flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:border-[#00b4c3] hover:shadow-lg"
            >
              <span className="text-3xl leading-none">{l.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="text-lg font-black text-slate-900 group-hover:text-[#00b4c3]">
                    {l.label}
                  </span>
                  {n > 0 && (
                    <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-white">
                      {n}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-sm text-slate-500">{l.note}</span>
              </span>
            </Link>
          );
        })}
      </div>

      {/* Everything else: the full set of modules, closed until asked for. */}
      <div className="mt-10 border-t border-slate-200 pt-5">
        <button
          onClick={toggleMore}
          className="flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-[#00b4c3]"
        >
          <span>{moreOpen ? "▼" : "▶"}</span>
          {(t.home as any).everythingElse || "Everything else"}
          <span className="font-normal text-slate-400">
            {modules.length} {(t.home as any).areasWord || "areas"}
          </span>
        </button>
        {moreOpen && (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {modules.map((m) => (
              <ModuleCard key={m.key} module={m} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ModuleCard({ module: m }: { module: ModuleDef }) {
  // Pulled in scope here so the inline tile labels translate too.
  // `t.modules[item.labelKey]` falls back to the English `item.label`
  // when a labelKey is missing or the locale doesn't yet have a value.
  // deepFallback handles language files that haven't been translated.
  const { t } = useI18n();
  const mods = (t as any).modules || {};
  const visibleItems = m.items.filter((it) => !it.hideInCard && !it.more);
  return (
    <Link
      href={m.landing}
      className="group relative overflow-hidden bg-white rounded-2xl border border-slate-200 hover:border-transparent hover:shadow-xl transition-all"
    >
      {/* Gradient header */}
      <div className={`bg-gradient-to-br ${m.accent} p-5 text-white`}>
        <div className="flex items-center justify-between">
          <span className="text-4xl">{m.icon}</span>
          <span className="opacity-0 group-hover:opacity-100 transition-opacity text-xl">→</span>
        </div>
        <h3 className="text-xl font-black mt-3">{m.label}</h3>
        <p className="text-sm text-white/80 mt-1">{m.blurb}</p>
      </div>
      {/* Items */}
      <div className="p-4 grid grid-cols-1 gap-1">
        {visibleItems.slice(0, 7).map((item) => (
          <span key={item.href} className="text-xs text-slate-600 truncate">
            {item.icon ? `${item.icon} ` : "· "}
            {(item.labelKey && mods[item.labelKey]) || item.label}
          </span>
        ))}
        {visibleItems.length > 7 && (
          <span className="text-xs text-slate-400">+ {visibleItems.length - 7} more</span>
        )}
      </div>
    </Link>
  );
}
