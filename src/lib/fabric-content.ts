/**
 * Fabric content typed as one line ("92% polyester / 8% spandex",
 * "Cotton 60, Poly 40", "100% nylon") into the rows FabricContent stores.
 * Anything that cannot be split is kept whole as one material, so nothing
 * a person typed is dropped.
 */
export type FabricContentRow = { material: string; percent: number | null; rawText: string };

export function parseFabricContent(text: string | null | undefined): FabricContentRow[] {
  const whole = String(text || "").trim();
  if (!whole) return [];
  const parts = whole
    .split(/\s*(?:\/|,|;|\+|\band\b|&)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const rows: FabricContentRow[] = [];
  for (const part of parts) {
    const m = part.match(/(\d+(?:\.\d+)?)\s*%?/);
    const percent = m ? parseFloat(m[1]) : null;
    const material = part
      .replace(/(\d+(?:\.\d+)?)\s*%?/, "")
      .replace(/^[\s:\-]+|[\s:\-]+$/g, "")
      .trim();
    if (!material) continue;
    rows.push({
      material: material.charAt(0).toUpperCase() + material.slice(1),
      percent: percent != null && percent > 0 && percent <= 100 ? percent : null,
      rawText: part,
    });
  }
  if (!rows.length) return [{ material: whole, percent: null, rawText: whole }];
  return rows;
}
