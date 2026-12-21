"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useI18n } from "@/i18n";
import PortalActivityFeed from "@/components/PortalActivityFeed";
import OnboardingChecklist from "@/components/OnboardingChecklist";
import { ONBOARDING_CHECKLISTS } from "@/lib/onboarding-checklists";
import { dash, day } from "@/lib/lab-format";

export default function LabPortalDashboard() {
  const router = useRouter();
  const { t } = useI18n();
  const tx = t.labPortal.landing;
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/lab-portal")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) setData(j);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading)
    return <div className="flex items-center justify-center h-64 text-slate-400">{tx.loading}</div>;
  if (!data)
    return (
      <div className="flex items-center justify-center h-64 text-red-400">{tx.unableToLoad}</div>
    );

  const { lab, stats } = data;
  const recent: any[] = data.recent || [];

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-0 pb-40 xl:pr-24">
      <OnboardingChecklist surface="lab-portal" items={ONBOARDING_CHECKLISTS["lab-portal"]} />
      <div className="mb-6">
        <h1 className="text-2xl font-black text-slate-900">{tx.pageTitle}</h1>
        <p className="text-sm text-slate-600 mt-1">{tx.pageSubtitle.replace("{lab}", lab.name)}</p>
      </div>

      {/* Stats: the four statuses a lab works with */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        {[
          {
            n: stats.pendingApproval,
            label: tx.statPendingApproval,
            color: "text-amber-500",
            href: "/lab-portal/requests",
          },
          {
            n: stats.inProgress,
            label: tx.statActiveRequests,
            color: "text-blue-600",
            href: "/lab-portal/requests?tab=in-progress",
          },
          {
            n: stats.completed,
            label: tx.statCompletedRequests,
            color: "text-emerald-600",
            href: "/lab-portal/uploads",
          },
          {
            n: stats.rejected,
            label: tx.statRejected,
            color: "text-red-600",
            href: "/lab-portal/uploads?filter=rejected",
          },
        ].map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="bg-white rounded-xl p-4 shadow-sm border text-center hover:border-[#00b4c3] transition-colors"
          >
            <div className={`text-2xl font-black ${c.color}`}>{c.n ?? 0}</div>
            <div className="text-xs text-slate-600">{c.label}</div>
          </Link>
        ))}
      </div>

      {/* Phase 8A — universal activity feed before quick actions. */}
      <PortalActivityFeed />

      {/* Quick Actions, in the order of the menu */}
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-8">
        {[
          {
            href: "/lab-portal/requests",
            icon: "📬",
            label: tx.quickRequestsLabel,
            desc: tx.quickRequestsDescOpen
              .replace("{pending}", String(stats.pendingApproval ?? 0))
              .replace("{active}", String(stats.inProgress ?? 0)),
          },
          {
            href: "/lab-portal/uploads",
            icon: "📋",
            label: tx.quickUploadsLabel,
            desc: tx.quickUploadsDescNew,
          },
          {
            href: "/lab-portal/catalog",
            icon: "🧪",
            label: tx.quickCatalogLabel,
            desc: tx.quickCatalogDesc,
          },
          {
            href: "/lab-portal/profile",
            icon: "🏢",
            label: tx.quickProfileLabel,
            desc: tx.quickProfileDesc,
          },
          {
            href: "/lab-portal/forms",
            icon: "📄",
            label: tx.quickFormsLabel,
            desc: tx.quickFormsDesc,
          },
        ].map((card) => (
          <button
            key={card.href}
            onClick={() => router.push(card.href)}
            className="bg-white rounded-xl border border-slate-200 hover:border-[#00b4c3] hover:shadow-md transition-all p-5 text-left"
          >
            <div className="text-2xl mb-2">{card.icon}</div>
            <div className="font-bold text-slate-900 text-sm">{card.label}</div>
            <div className="text-xs text-slate-600 mt-1">{card.desc}</div>
          </button>
        ))}
      </div>

      {/* Recent Requests, in the Test Requests columns */}
      <div className="bg-white rounded-xl shadow-sm border overflow-x-auto">
        <div className="px-5 py-4 border-b bg-slate-50">
          <h2 className="font-bold text-slate-900">{tx.recentRequestsHeader}</h2>
        </div>
        {recent.length === 0 ? (
          <div className="text-center py-12 text-slate-400">
            <div className="text-4xl mb-2">📋</div>
            <p className="text-sm">{tx.noRequests}</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-600 uppercase tracking-wider border-b">
                <th className="px-5 py-3">{tx.colSerial}</th>
                <th className="px-5 py-3">{tx.colBrand}</th>
                <th className="px-5 py-3">{tx.colFabric}</th>
                <th className="px-5 py-3">{tx.colTests}</th>
                <th className="px-5 py-3">{tx.colEstReady}</th>
                <th className="px-5 py-3">{tx.colReportNo}</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((r: any) => (
                <tr
                  key={r.id}
                  className="border-t border-slate-100 align-top hover:bg-cyan-50/40 transition-colors"
                >
                  <td className="px-5 py-3 whitespace-nowrap">
                    <Link
                      href={`/lab-portal/requests/${r.id}`}
                      className="font-mono font-bold text-[#0092a0] text-sm underline-offset-2 hover:underline"
                    >
                      {r.serialNumber || r.poNumber}
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-slate-700">{r.brand || dash}</td>
                  <td className="px-5 py-3 text-slate-700">
                    <div className="font-semibold">{r.fabric || dash}</div>
                    {r.mill && <div className="text-xs text-slate-500">{r.mill}</div>}
                  </td>
                  <td className="px-5 py-3 text-slate-700">{r.tests || dash}</td>
                  <td className="px-5 py-3 whitespace-nowrap text-slate-700">
                    {day(r.estimatedReadyAt, true)}
                  </td>
                  <td className="px-5 py-3 text-slate-700">{r.labReportNumber || dash}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
