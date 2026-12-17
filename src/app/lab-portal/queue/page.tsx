"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** The lab queue is now the Test Requests page (lab portal change request, Dec 2026). */
export default function LabQueueRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/lab-portal/requests");
  }, [router]);
  return <div className="p-8 text-sm text-slate-500">Opening Test Requests…</div>;
}
