// @ts-nocheck
import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

import { outsideScope } from "@/lib/outside-scope";
const prisma = new PrismaClient();

export async function GET(req: Request) {
  try {
    // Outside accounts: their own mills only, name and place only. A
    // distributor may also find a mill by name (2+ letters) to add it to the
    // roster. This endpoint used to return every mill to any signed-in caller.
    const scope = await outsideScope();
    if (scope) {
      const q = (new URL(req.url).searchParams.get("q") || "").trim();
      const or: any[] = [];
      if (scope.factoryIds.length) or.push({ id: { in: scope.factoryIds } });
      if (scope.kind === "distributor" && q.length >= 2)
        or.push({ name: { contains: q, mode: "insensitive" } });
      const mine = or.length
        ? await prisma.factory.findMany({
            where: { OR: or },
            select: { id: true, name: true, chineseName: true, country: true, city: true },
            orderBy: { name: "asc" },
            take: 50,
          })
        : [];
      return NextResponse.json({ ok: true, factories: mine, total: mine.length, byCountry: {} });
    }

    const factories = await prisma.factory.findMany({
      include: {
        _count: { select: { brands: true, submissions: true, fabrics: true, contacts: true } },
      },
      orderBy: { name: "asc" },
    });

    const list = factories.map((f) => ({
      id: f.id,
      name: f.name,
      chineseName: f.chineseName,
      millType: f.millType,
      specialty: f.specialty,
      country: f.country,
      city: f.city,
      brandCount: f._count.brands,
      submissionCount: f._count.submissions,
      fabricCount: f._count.fabrics,
      contactCount: f._count.contacts,
      // Discovery fields
      productTypes: f.productTypes,
      capabilities: f.capabilities,
      certifications: f.certifications,
      fabricTypes: f.fabricTypes,
      fuzeEnabled: f.fuzeEnabled,
      fuzeApplications: f.fuzeApplications,
      moqMeters: f.moqMeters,
      leadTimeDays: f.leadTimeDays,
      capacityMtMonth: f.capacityMtMonth,
      yearEstablished: f.yearEstablished,
      employeeCount: f.employeeCount,
      website: f.website,
      description: f.description,
      profileComplete: f.profileComplete,
    }));

    const byCountry: Record<string, number> = {};
    for (const f of factories) {
      const c = f.country || "Unknown";
      byCountry[c] = (byCountry[c] || 0) + 1;
    }

    return NextResponse.json({ ok: true, factories: list, total: factories.length, byCountry });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      name,
      chineseName,
      millType,
      specialty,
      purchasing,
      annualSales,
      email,
      address,
      city,
      state,
      country,
      secondaryCountry,
      development,
      customerType,
      brandNominated,
      salesRepId,
      productTypes,
      capabilities,
      certifications,
      fabricTypes,
      fuzeEnabled,
      fuzeApplications,
      moqMeters,
      leadTimeDays,
      capacityMtMonth,
      yearEstablished,
      employeeCount,
      website,
      description,
    } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ ok: false, error: "Factory name is required" }, { status: 400 });
    }

    // capabilities may arrive as a string[] (new registration form) or an
    // already-serialized JSON string — store as JSON string either way.
    const capabilitiesStr = Array.isArray(capabilities)
      ? JSON.stringify(capabilities)
      : capabilities || null;

    const factory = await prisma.factory.create({
      data: {
        name: name.trim(),
        chineseName: chineseName || null,
        millType: millType || null,
        specialty: specialty || null,
        purchasing: purchasing || null,
        annualSales: annualSales || null,
        email: email || null,
        address: address || null,
        city: city || null,
        state: state || null,
        country: country || null,
        secondaryCountry: secondaryCountry || null,
        development: development || null,
        customerType: customerType || null,
        brandNominated: brandNominated || null,
        salesRepId: salesRepId || null,
        productTypes: productTypes || null,
        capabilities: capabilitiesStr,
        certifications: certifications || null,
        fabricTypes: fabricTypes || null,
        fuzeEnabled: fuzeEnabled ?? null,
        fuzeApplications: fuzeApplications || null,
        moqMeters: moqMeters ? parseInt(moqMeters) : null,
        leadTimeDays: leadTimeDays ? parseInt(leadTimeDays) : null,
        capacityMtMonth: capacityMtMonth ? parseInt(capacityMtMonth) : null,
        yearEstablished: yearEstablished ? parseInt(yearEstablished) : null,
        employeeCount: employeeCount ? parseInt(employeeCount) : null,
        website: website || null,
        description: description || null,
      },
    });

    return NextResponse.json({ ok: true, factory });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
