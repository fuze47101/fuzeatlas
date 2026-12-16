/**
 * Parsers for lab report layouts FUZE receives often enough to read exactly.
 *
 * The generic regex parser in /api/tests/upload scores these reports low
 * (no "ICP" keyword on the Formosa sheet, values on their own lines), so they
 * were stored and never became test records. Each parser here keys on the
 * lab's own letterhead and reads the fixed fields of that lab's template.
 *
 * Input is the text pdf-parse extracts. Output matches the shape the upload
 * route already returns as `parsed`, plus `meta` with the client-supplied
 * details (applicant, fabric code, color) a reviewer needs to assign the
 * report to a brand, mill and fabric.
 */

export interface KnownLabSample {
  sampleNo: string | null;
  name: string | null;
  ag: number | null;
  agRaw: string | null;
  au: number | null;
  auRaw: string | null;
}

export interface KnownLabParse {
  parser: "formosa-fpc" | "shanghai-wjzc" | "ctla-coa";
  testType: "ICP";
  testReportNumber: string | null;
  labName: string;
  testDate: string | null;
  testMethodStd: string | null;
  fabricInfo: string | null;
  washCount: number | null;
  organisms: { name: string; result: string; reduction: number | null }[];
  icpResults: { metal: string; value: number | null; unit: string }[];
  fungalResult: null;
  odorResult: null;
  overallPass: null;
  confidence: number;
  rawText: string;
  warnings: string[];
  meta: {
    applicant?: string | null;
    fabricCode?: string | null;
    sampleColor?: string | null;
    sampleId?: string | null;
    testNumber?: string | null;
    notDetected?: boolean;
    samples?: KnownLabSample[];
    /** CTLA: the sample name as the lab typed it, and what it names. */
    sampleName?: string | null;
    fuzeNumber?: number | null;
    outOfSpec?: boolean;
  };
}

const clean = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim() || null;

function isoDate(y: string, m: string, d: string): string {
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

function firstDate(text: string, label: RegExp): string | null {
  const m = text.match(
    new RegExp(label.source + "\\s*[:：]?\\s*(\\d{4})[./-](\\d{1,2})[./-](\\d{1,2})", "i"),
  );
  return m ? isoDate(m[1], m[2], m[3]) : null;
}

/** "16.4" → 16.4 · "N.D." / "ND" / "<0.1" → null with notDetected. */
function readAmount(raw: string | null): { value: number | null; notDetected: boolean } {
  const s = (raw || "").trim();
  if (!s) return { value: null, notDetected: false };
  if (/^n\.?\s?d\.?$/i.test(s) || /^[<＜]/.test(s) || /not\s+detected/i.test(s))
    return { value: null, notDetected: true };
  const n = parseFloat(s.replace(/,/g, ""));
  return { value: Number.isFinite(n) ? n : null, notDetected: false };
}

function score(fields: (string | number | null | undefined)[]): number {
  const got = fields.filter((f) => f !== null && f !== undefined && f !== "").length;
  return Math.round((got / fields.length) * 100);
}

/* ── Formosa Plastics Corporation — FPC Testing Center (Taiwan) ───────── */

export function isFormosaFpcReport(text: string): boolean {
  return /Formosa Plastics Corporation/i.test(text) && /FPC Testing Center/i.test(text);
}

export function parseFormosaFpc(text: string): KnownLabParse {
  const warnings: string[] = [];
  const reportNo = clean(text.match(/Report No\.?\s*[:：]\s*([A-Z0-9][\w-]+)/i)?.[1]);
  const testDate = firstDate(text, /Test Date/) || firstDate(text, /Report Date/);
  const applicant = clean(text.match(/Applicant\s*[:：]\s*(.+?)\s*$/im)?.[1]);
  const fabricCode = clean(text.match(/Fabric Code\s*[:：]\s*(.+?)\s*$/im)?.[1]);
  const sampleColor = clean(
    text.match(/Sample Color\s*[:：]\s*(.*?)(?:\s{2,}|\s*Test Number|\s*$)/im)?.[1],
  );
  const testNumber = clean(text.match(/Test Number\s*[:：]\s*(\S+)/i)?.[1]);
  const sampleId = clean(text.match(/Sample ID\s*[:：]\s*(\S+)/i)?.[1]);
  const method = clean(text.match(/\((NIEA\s*[\w.]+)\)/i)?.[1]);

  // "1 Total Silver (Ag) \n General Guidelines… \n (NIEA M103.02C) \n 16.4 - \n"
  const agRaw =
    clean(
      text.match(
        /Total Silver\s*\(Ag\)[\s\S]{0,240}?\(NIEA[^)]*\)\s*\n\s*(N\.?\s?D\.?|Not Detected|[<＜]?\s*[\d,]+(?:\.\d+)?)/i,
      )?.[1],
    ) ||
    clean(
      text.match(
        /Total Silver\s*\(Ag\)[^\n]*\n(?:[^\n]*\n){0,3}?\s*([<＜]?\s*[\d,]+(?:\.\d+)?)\s*(?:-|\d)/i,
      )?.[1],
    );
  const { value, notDetected } = readAmount(agRaw);
  if (!agRaw)
    warnings.push("Could not read the Total Silver (Ag) result. Enter it from the report.");
  if (notDetected)
    warnings.push(`Silver reported as "${agRaw}" (not detected). Enter the value to record.`);

  const fabricInfo =
    [
      fabricCode ? `Fabric code ${fabricCode}` : null,
      sampleColor ? `Color ${sampleColor}` : null,
      applicant ? `Applicant ${applicant}` : null,
      testNumber ? `Test no. ${testNumber}` : null,
      sampleId ? `Sample ID ${sampleId}` : null,
    ]
      .filter(Boolean)
      .join(" · ") || null;

  return {
    parser: "formosa-fpc",
    testType: "ICP",
    testReportNumber: reportNo,
    // Must equal the Lab row name in Atlas: /api/tests/confirm matches labs by
    // exact name and would otherwise create a second lab.
    labName: "Formosa plastics corporation",
    testDate,
    testMethodStd: method ? `ICP — ${method}` : "ICP",
    fabricInfo,
    washCount: null,
    organisms: [],
    icpResults: [{ metal: "Ag", value, unit: "ppm" }],
    fungalResult: null,
    odorResult: null,
    overallPass: null,
    confidence: score([reportNo, testDate, method, value, fabricCode]),
    rawText: text,
    warnings,
    meta: { applicant, fabricCode, sampleColor, sampleId, testNumber, notDetected },
  };
}

/* ── Shanghai Wei Jian Zhong Ce Testing Technology (VL reports) ───────── */
// Some of these PDFs extract with every space dropped ("ReportNo.：VL2026-…"),
// so each pattern tolerates missing whitespace.

export function isShanghaiWjzcReport(text: string): boolean {
  return /SHANGHAI\s*WEI\s*JIAN\s*ZHONG\s*CE\s*TESTING/i.test(text);
}

export function parseShanghaiWjzc(text: string): KnownLabParse {
  const warnings: string[] = [];
  const reportNo = clean(text.match(/Report\s*No\.?\s*[:：]\s*(VL[\w-]+)/i)?.[1]);
  const testDate = firstDate(text, /Report\s*Date/) || firstDate(text, /Sample\s*Receiving\s*Date/);
  const applicant = clean(text.match(/Client\s*Name[ \t]*\n?[ \t]*(.+?)\s*\n/i)?.[1]);
  const methodRaw = clean(text.match(/Testing\s*Method\s*(.+?)\s*\n/i)?.[1]);
  const method = methodRaw && /ICP-?MS/i.test(methodRaw) ? "ICP-MS" : methodRaw;

  // Sample table: "VL2026-000172-001 001 \n CRA-7718 / 88% POLY… \n SPAN KNIT…"
  const samples: KnownLabSample[] = [];
  const block = text.match(/Sample\s*Name\s*\n([\s\S]*?)\n\s*Test\s*Results/i)?.[1] || "";
  const parts = block.split(/(VL\d{4}-\d+-\d{3})\s*(\d{3})/);
  for (let i = 1; i + 2 <= parts.length; i += 3) {
    samples.push({
      sampleNo: parts[i] || null,
      name: clean(parts[i + 2]),
      ag: null,
      agRaw: null,
      au: null,
      auRaw: null,
    });
  }

  // Results: "Testing Item 001 [002 …] Unit \n Ag 0.47 [0.52 …] mg/kg" — the
  // metal is silver (Ag) on textiles and gold (Au) on down.
  let found = 0;
  for (const m of text.matchAll(
    /^[ \t]*(Ag|Au)[ \t]*(.+?)[ \t]*(mg\/kg|ppm|μg\/g|ug\/g)[ \t]*$/gim,
  )) {
    const metal = m[1].toLowerCase() === "au" ? "au" : "ag";
    const vals = m[2].trim().split(/\s+/);
    if (samples.length > 1 && vals.length !== samples.length)
      warnings.push(
        `Read ${vals.length} ${m[1]} value(s) for ${samples.length} samples. Check each against the report.`,
      );
    vals.forEach((raw, i) => {
      if (!samples[i])
        samples[i] = { sampleNo: null, name: null, ag: null, agRaw: null, au: null, auRaw: null };
      const { value } = readAmount(raw);
      if (metal === "ag") {
        samples[i].ag = value;
        samples[i].agRaw = raw;
      } else {
        samples[i].au = value;
        samples[i].auRaw = raw;
      }
      found++;
    });
  }
  const first = samples[0] || null;
  const notDetected =
    readAmount(first?.agRaw || null).notDetected || readAmount(first?.auRaw || null).notDetected;
  if (!found) warnings.push("Could not read the Ag or Au result. Enter it from the report.");
  if (notDetected)
    warnings.push("A result is reported as not detected. Enter the value to record.");
  if (samples.length > 1)
    warnings.push(
      `This report covers ${samples.length} samples. The first is filled in; record the others as separate tests.`,
    );

  const icpResults: { metal: string; value: number | null; unit: string }[] = [];
  if (first?.agRaw != null) icpResults.push({ metal: "Ag", value: first.ag, unit: "ppm" });
  if (first?.auRaw != null) icpResults.push({ metal: "Au", value: first.au, unit: "ppm" });

  const fabricInfo =
    [first?.name ? `Sample ${first.name}` : null, applicant ? `Client ${applicant}` : null]
      .filter(Boolean)
      .join(" · ") || null;

  return {
    parser: "shanghai-wjzc",
    testType: "ICP",
    testReportNumber: reportNo,
    // Must equal the Lab row name in Atlas (see the Formosa note above).
    labName: "Shanghai Wei Jian Zhong Ce Testing Technology CO., Ltd",
    testDate,
    testMethodStd: method || "ICP-MS",
    fabricInfo,
    washCount: null,
    organisms: [],
    icpResults,
    fungalResult: null,
    odorResult: null,
    overallPass: null,
    confidence: score([reportNo, testDate, method, first?.ag ?? first?.au ?? null, first?.name]),
    rawText: text,
    warnings,
    meta: {
      applicant,
      fabricCode: first?.name || null,
      sampleId: first?.sampleNo || null,
      notDetected,
      samples,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// CTLA (Spanish Fork, Utah) — "Certificate of Analysis", one sample per page:
//
//   CTLA ID:        189497
//   Date Received:  11/18/2026
//   Sample Name:    U-Long High Tech UL - 26R718-Fuze #2631 ICP Ag 0w
//   Mineral Analysis   ICP   .001 0.1-1   Silver 0.789   ppm
//   11/30/2026  (signed date, above "DATE … Quality Manager")
//
// The sample name is typed by FUZE when the sample is sent, so it usually
// carries the FUZE fabric number and the wash count ("0w", "ICP5W", "30W").
// An asterisk after the value means the result is outside the specification
// printed on the certificate.
// ─────────────────────────────────────────────────────────────────────────────
export function isCtlaCoa(text: string): boolean {
  return /CTLA ID\s*:/i.test(text) && /Certificate of Analysis/i.test(text);
}

export function parseCtlaCoa(text: string): KnownLabParse {
  const warnings: string[] = [];
  // Two text shapes reach this function. A layout-preserving extract keeps
  // "CTLA ID:   189497" on one line. The extractor Atlas runs on the server
  // (pdf-parse) emits the five labels first and then their values, one per
  // line, and glues the result to the detection limit: "ICPSilver 0.789.001".
  let ctlaId = clean(text.match(/CTLA ID\s*:[ \t]*(\d{4,})/i)?.[1]);
  let sampleName = clean(text.match(/Sample Name\s*:[ \t]*(\S.*?)\s*$/im)?.[1]);
  const lot = clean(text.match(/Lot Number\s*:[ \t]*(\S.*?)\s*$/im)?.[1]);
  let receivedRaw = text.match(/Date Received\s*:[ \t]*(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
  const block = text.match(
    /Customer\s*:\s*\n\s*(\d{4,})\s*\n\s*((\d{1,2})\/(\d{1,2})\/(\d{4}))\s*\n\s*([^\n]+)\n/i,
  );
  if (!ctlaId && block) {
    ctlaId = clean(block[1]);
    receivedRaw = [block[2], block[3], block[4], block[5]] as any;
    const third = clean(block[6]);
    // With no sample name the third line is already the customer address.
    sampleName = third && !/^Fuze Biotech\b/i.test(third) ? third : null;
  }

  const usDate = (m: RegExpMatchArray | null) => (m ? isoDate(m[3], m[1], m[2]) : null);
  const received = usDate(receivedRaw);
  // The signed date is the last date on the page that is not the received line.
  const afterHeader = text.replace(/Date Received\s*:.*$/im, "");
  const allDates = [...afterHeader.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)];
  const signed = allDates.length ? usDate(allDates[allDates.length - 1]) : null;
  const testDate = signed || received;

  const icpResults: { metal: string; value: number | null; unit: string }[] = [];
  let outOfSpec = false;
  for (const m of text.matchAll(
    // No word boundary before the metal: pdf-parse glues it to "ICP".
    /(Silver|Gold)\s+([<＜]?\s*\d*\.?\d+)\s*(\*)?\s*(ppm|ppb|mg\/kg)?/gi,
  )) {
    const { value } = readAmount(m[2]);
    if (m[3]) outOfSpec = true;
    if (/[<＜]/.test(m[2]))
      warnings.push(
        `${m[1]} is reported as "${m[2].replace(/\s+/g, "")}", below the detection limit. Enter the value to record.`,
      );
    icpResults.push({
      metal: /gold/i.test(m[1]) ? "Au" : "Ag",
      value,
      unit: (m[4] || text.match(/^\s*(ppm|ppb|mg\/kg)\s*$/im)?.[1] || "ppm").toLowerCase(),
    });
  }
  if (!icpResults.length)
    warnings.push("Could not read a Silver or Gold result. Enter it from the certificate.");
  if (outOfSpec)
    warnings.push(
      "The lab marked this result with an asterisk: it is outside the specification printed on the certificate.",
    );

  // Wash count and FUZE number from the sample name FUZE typed.
  let washCount: number | null = null;
  if (sampleName) {
    const w =
      sampleName.match(/ICP\s*(?:Ag|Au)?\s*(\d{1,3})\s*W/i) ||
      sampleName.match(/(\d{1,3})\s*W\s*(?:Fuze\s*)?ICP/i) ||
      sampleName.match(/(?:^|[\s\-_])(\d{1,3})\s*w(?:ash(?:es)?)?(?=$|[\s\-_,.)])/i);
    if (w) washCount = parseInt(w[1], 10);
  }
  // "Lot# 9075-0226" is a lot, not a FUZE number: drop it before looking.
  const nameNoLot = sampleName?.replace(/Lot\s*[:#]*\s*#?\s*[\w-]+/gi, " ") || "";
  const fz = nameNoLot.match(/Fuze\s*#\s*(\d{3,5})/i) || nameNoLot.match(/#\s*(\d{4})\b/);
  const fuzeNumber = fz ? parseInt(fz[1], 10) : null;
  if (washCount == null)
    warnings.push(
      "The sample name does not state a wash count. Enter it if this is a washed sample.",
    );

  const first = icpResults[0]?.value ?? null;
  return {
    parser: "ctla-coa",
    testType: "ICP",
    testReportNumber: ctlaId ? `COA_${ctlaId}` : null,
    // Must equal the Lab row name in Atlas (see the Formosa note above).
    labName: "CTLA",
    testDate,
    testMethodStd: "ICP",
    fabricInfo:
      [sampleName ? `Sample: ${sampleName}` : null, lot ? `Lot ${lot}` : null]
        .filter(Boolean)
        .join(" · ") || null,
    washCount,
    organisms: [],
    icpResults,
    fungalResult: null,
    odorResult: null,
    overallPass: null,
    confidence: score([ctlaId, testDate, first, sampleName, "ICP"]),
    rawText: text,
    warnings,
    meta: { sampleName, fuzeNumber, outOfSpec, applicant: null },
  };
}

/** Returns a parse when the text is one of the known lab layouts, else null. */
export function parseKnownLabReport(text: string): KnownLabParse | null {
  if (!text) return null;
  if (isFormosaFpcReport(text)) return parseFormosaFpc(text);
  if (isShanghaiWjzcReport(text)) return parseShanghaiWjzc(text);
  if (isCtlaCoa(text)) return parseCtlaCoa(text);
  return null;
}
