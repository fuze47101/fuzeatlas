/**
 * Home page per job (Dec 2026 review, step 2).
 *
 * A staff member lands on the five to seven links their job uses every day.
 * Everything else stays one click away under "Everything else" on the home
 * page and under "More" in each module's sidebar. A person can switch jobs
 * from the home page; the choice is saved on their user record (homeJob).
 */
export type HomeJobKey = "sales" | "lab" | "operations" | "executive" | "admin";

export type HomeLink = {
  label: string;
  href: string;
  icon: string;
  note: string;
  /** key into /api/admin/pending-counts for a live number on the tile */
  countKey?: "pendingReports" | "testRequests" | "accessRequests";
  /** shown only to ADMIN and EMPLOYEE */
  staffOnly?: boolean;
};

export type HomeJob = { key: HomeJobKey; label: string; blurb: string; links: HomeLink[] };

export const HOME_JOBS: HomeJob[] = [
  {
    key: "sales",
    label: "Sales",
    blurb: "Your accounts, this week's check-in, and what to send a customer.",
    links: [
      {
        label: "My Book",
        href: "/book",
        icon: "📒",
        note: "Your accounts and this week's check-in",
      },
      {
        label: "Team Board",
        href: "/book/team",
        icon: "🧭",
        note: "Everyone's book, help requests, changes",
      },
      {
        label: "Assign Accounts",
        href: "/admin/assign-accounts",
        icon: "🗂️",
        note: "Hand leads to an account manager",
        staffOnly: true,
      },
      {
        label: "Leads",
        href: "/admin/brand-pipeline",
        icon: "🔥",
        note: "Brands not yet in anyone's book",
      },
      {
        label: "Resources",
        href: "/compliance-library",
        icon: "📚",
        note: "TDS, SDS, certificates, marketing",
      },
      {
        label: "Test Results",
        href: "/tests",
        icon: "🧪",
        note: "Results by fabric, brand and mill",
      },
      {
        label: "Pricing Calculator",
        href: "/pricing",
        icon: "💰",
        note: "Cost per kg, per meter, per garment",
      },
    ],
  },
  {
    key: "lab",
    label: "Lab & Quality",
    blurb: "Reports coming in, tests going out, and bench work.",
    links: [
      {
        label: "Reports to Import",
        href: "/admin/pending-reports",
        icon: "📥",
        note: "Uploaded reports waiting for a brand and mill",
        countKey: "pendingReports",
        staffOnly: true,
      },
      {
        label: "Test Requests",
        href: "/test-requests",
        icon: "📋",
        note: "Requests to approve and send to a lab",
        countKey: "testRequests",
      },
      { label: "Test Results", href: "/tests", icon: "🧪", note: "Every result on file" },
      { label: "Fabrics", href: "/fabrics", icon: "🧵", note: "Fabric records and intake" },
      {
        label: "ICP Sample Prep",
        href: "/admin/icp-sample-prep",
        icon: "⚖️",
        note: "Weigh, digest, record",
      },
      {
        label: "Recipe Calculator",
        href: "/admin/recipe-calculator",
        icon: "🧮",
        note: "Bath and spray recipes",
      },
      { label: "Labs", href: "/labs", icon: "🔬", note: "Lab directory and contacts" },
    ],
  },
  {
    key: "operations",
    label: "Operations",
    blurb: "Orders, stock and what is on the water.",
    links: [
      {
        label: "Orders",
        href: "/admin/orders-dashboard",
        icon: "📦",
        note: "Quotes, confirmed orders, status",
      },
      {
        label: "Submissions",
        href: "/admin/orders",
        icon: "📨",
        note: "Fabric submissions from mills",
      },
      {
        label: "Worldwide Inventory",
        href: "/admin/worldwide-inventory",
        icon: "🌍",
        note: "Stock by location",
      },
      { label: "Sample Tracking", href: "/shipments", icon: "🚚", note: "Samples in transit" },
      {
        label: "Shipping Docs",
        href: "/shipping-docs",
        icon: "🧾",
        note: "Packing lists and declarations",
      },
      {
        label: "Distributors",
        href: "/admin/distributors",
        icon: "🤝",
        note: "Distributor records and pricing",
      },
    ],
  },
  {
    key: "executive",
    label: "Executive",
    blurb: "The week in one place: accounts, orders, and who is using Atlas.",
    links: [
      {
        label: "Weekly Exec Review",
        href: "/admin/weekly-review",
        icon: "🗓️",
        note: "This week's update for the exec meeting",
      },
      {
        label: "Team Board",
        href: "/book/team",
        icon: "🧭",
        note: "Every book and who touched what",
      },
      {
        label: "Usage",
        href: "/admin/usage",
        icon: "📈",
        note: "Who opened Atlas this week",
        staffOnly: true,
      },
      { label: "Orders", href: "/admin/orders-dashboard", icon: "📦", note: "Quotes and orders" },
      { label: "KPI Dashboard", href: "/dashboard", icon: "📊", note: "Pipeline and test numbers" },
      { label: "My Book", href: "/book", icon: "📒", note: "Your own accounts" },
    ],
  },
  {
    key: "admin",
    label: "System admin",
    blurb: "People, access and support.",
    links: [
      { label: "Users", href: "/settings/users", icon: "👥", note: "Accounts, roles, View As" },
      {
        label: "Access Requests",
        href: "/settings/access-requests",
        icon: "🔑",
        note: "People asking for a login",
        countKey: "accessRequests",
      },
      {
        label: "Support Tickets",
        href: "/admin/feedback",
        icon: "🐞",
        note: "What users reported",
      },
      {
        label: "Usage",
        href: "/admin/usage",
        icon: "📈",
        note: "Who opened Atlas this week",
        staffOnly: true,
      },
      { label: "Audit Log", href: "/settings/audit-log", icon: "📜", note: "Who changed what" },
    ],
  },
];

export const HOME_JOB_KEYS = HOME_JOBS.map((j) => j.key);

/** Where a person lands before they have chosen. */
export function defaultHomeJob(role: string | undefined | null): HomeJobKey {
  if (role === "TESTING_MANAGER" || role === "FABRIC_MANAGER") return "lab";
  return "sales";
}
