// @ts-nocheck
/** GET → { job, chosen }   POST { job } → saves the person's home page. */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { HOME_JOB_KEYS, defaultHomeJob } from "@/lib/home-jobs";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { homeJob: true } });
  const chosen = HOME_JOB_KEYS.includes(row?.homeJob) ? row.homeJob : null;
  return NextResponse.json({
    ok: true,
    job: chosen || defaultHomeJob(user.role),
    chosen: !!chosen,
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (!HOME_JOB_KEYS.includes(body?.job))
    return NextResponse.json({ ok: false, error: "Unknown job" }, { status: 400 });
  await prisma.user.update({ where: { id: user.id }, data: { homeJob: body.job } });
  return NextResponse.json({ ok: true, job: body.job });
}
