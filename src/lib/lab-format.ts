/** Small display helpers shared by the lab portal pages. */
export const dash = "—";

/** A date for a table cell. Dates a lab types are stored at midnight UTC and shown as typed. */
export function day(v: string | null | undefined, dateOnly = false): string {
  if (!v) return dash;
  const d = new Date(v);
  if (isNaN(d.getTime())) return dash;
  return dateOnly ? d.toISOString().slice(0, 10) : d.toLocaleDateString("en-CA");
}

/** Value for an <input type="date">. */
export function dateInput(v: string | null | undefined): string {
  if (!v) return "";
  const d = new Date(v);
  return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}
