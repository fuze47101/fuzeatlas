"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * The stand-alone Upload Reports page is retired (lab portal change request,
 * Dec 2026). A report is uploaded from its test request, so every report is
 * linked to a test. Old links land on Test Requests.
 */
export default function LabUploadRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/lab-portal/requests?from=upload");
  }, [router]);
  return <div className="p-8 text-sm text-slate-500">Opening Test Requests…</div>;
}
