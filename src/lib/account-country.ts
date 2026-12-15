/**
 * Country for an account, for sorting and filtering lists of leads.
 *
 * Mills carry a `country` column. Brands do not: their location came in from
 * HubSpot ("Taipei, TAIWAN"), from discovery ("Dubai, UAE") or was typed by a
 * person, all inside `researchData`. This reads whichever is present and
 * returns one consistent spelling per country.
 */

const ALIASES: Record<string, string> = {
  usa: "United States",
  "u.s.a.": "United States",
  us: "United States",
  "u.s.": "United States",
  america: "United States",
  "united states of america": "United States",
  uk: "United Kingdom",
  "u.k.": "United Kingdom",
  "great britain": "United Kingdom",
  england: "United Kingdom",
  scotland: "United Kingdom",
  wales: "United Kingdom",
  uae: "United Arab Emirates",
  "u.a.e.": "United Arab Emirates",
  prc: "China",
  "p.r. china": "China",
  "p.r.china": "China",
  "pr china": "China",
  "mainland china": "China",
  "people's republic of china": "China",
  roc: "Taiwan",
  "r.o.c.": "Taiwan",
  "taiwan, province of china": "Taiwan",
  "taiwan r.o.c.": "Taiwan",
  korea: "South Korea",
  "republic of korea": "South Korea",
  "korea, republic of": "South Korea",
  "viet nam": "Vietnam",
  "hong kong sar": "Hong Kong",
  türkiye: "Turkey",
  turkiye: "Turkey",
  "the netherlands": "Netherlands",
  holland: "Netherlands",
  "russian federation": "Russia",
  czechia: "Czech Republic",
  // Fragments left when "Korea, Republic of" style names are split on commas.
  "republic of": "South Korea",
  "province of china": "Taiwan",
  // Country codes and misspellings present in the imported data.
  gb: "United Kingdom",
  fr: "France",
  ph: "Philippines",
  "untied states": "United States",
  indoa: "India",
  // US states that arrived with no country after them.
  ny: "United States",
  pa: "United States",
  fl: "United States",
  nc: "United States",
  massachusetts: "United States",
};

const SMALL = new Set(["and", "of", "the"]);

/** One spelling per country: "TAIWAN" and "taiwan" → "Taiwan", "USA" → "United States". */
export function normalizeCountry(raw: unknown): string | null {
  const s = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;]+$/, "");
  if (!s) return null;
  const hit = ALIASES[s.toLowerCase()];
  if (hit) return hit;
  // Short codes we cannot place ("CA" is California or Canada) stay as codes.
  if (s.length <= 3 && /^[A-Za-z]+$/.test(s)) return s.toUpperCase();
  // Fix shouting or all-lowercase; leave mixed case as the person typed it.
  if (s === s.toUpperCase() || s === s.toLowerCase()) {
    return s
      .toLowerCase()
      .split(" ")
      .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(" ");
  }
  return s;
}

/** "Taipei, Taipei City, TAIWAN" → "Taiwan". */
export function countryFromLocation(loc: unknown): string | null {
  const s = String(loc ?? "").trim();
  if (!s) return null;
  const parts = s
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return normalizeCountry(parts[parts.length - 1]);
}

/** Country of a brand from its researchData (explicit country wins). */
export function brandCountry(researchData: any): string | null {
  if (!researchData || typeof researchData !== "object" || Array.isArray(researchData)) return null;
  return (
    normalizeCountry(researchData.country) ||
    countryFromLocation(researchData.hubspotLocation) ||
    countryFromLocation(researchData.headquarters)
  );
}
