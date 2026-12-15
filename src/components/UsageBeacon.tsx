"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/AuthContext";

/**
 * Tells Atlas which page a signed-in person just opened (see /api/usage).
 * Renders nothing. One beacon per page change; repeats of the same page inside
 * 30 seconds are dropped.
 */
export default function UsageBeacon() {
  const pathname = usePathname();
  const { user } = useAuth() as any;
  const last = useRef<{ path: string; at: number }>({ path: "", at: 0 });

  useEffect(() => {
    if (!user?.id || !pathname) return;
    if (/^\/(login|signup|forgot-password|reset-password|verify-email)/.test(pathname)) return;
    const now = Date.now();
    if (last.current.path === pathname && now - last.current.at < 30_000) return;
    last.current = { path: pathname, at: now };
    const body = JSON.stringify({ path: pathname });
    try {
      if (navigator.sendBeacon) navigator.sendBeacon("/api/usage", body);
      else fetch("/api/usage", { method: "POST", body, keepalive: true }).catch(() => {});
    } catch {}
  }, [pathname, user?.id]);

  return null;
}
