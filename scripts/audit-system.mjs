import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const username = process.env.AUDIT_USERNAME ?? "admin";
const password = process.env.AUDIT_PASSWORD;
if (!url || !key || !password) {
  throw new Error("Set Supabase public variables and AUDIT_PASSWORD before running the system audit.");
}

const client = createClient(url, key, { auth: { persistSession: false } });
const login = await client.auth.signInWithPassword({
  email: `${username}@staff.humami.de`,
  password,
});
if (login.error) throw login.error;

const [
  staffResult,
  menuResult,
  tablesResult,
  invoiceResult,
  printerResult,
  printJobResult,
  auditResult,
  securityResult,
] = await Promise.all([
  client.from("staff").select("id,username,name,role,is_active").eq("id", login.data.user.id).maybeSingle(),
  client.from("menu_items").select("id", { count: "exact", head: true }).not("source_item_id", "is", null),
  client.from("restaurant_tables").select("id", { count: "exact", head: true }),
  client.from("invoices").select("id", { count: "exact", head: true }),
  client.from("printers").select("id", { count: "exact", head: true }),
  client.from("print_jobs").select("id", { count: "exact", head: true }),
  client.from("audit_logs").select("id", { count: "exact", head: true }),
  client.from("app_settings").select("value").eq("key", "security").maybeSingle(),
]);

const checks = {
  adminProfile:
    !staffResult.error &&
    staffResult.data?.username === username &&
    staffResult.data?.role === "admin" &&
    staffResult.data?.is_active === true,
  importedMenu244: !menuResult.error && menuResult.count === 244,
  tablesReadable: !tablesResult.error,
  immutableInvoicesReadable: !invoiceResult.error,
  printersReadable: !printerResult.error,
  printQueueReadable: !printJobResult.error,
  auditSchemaInstalled: !auditResult.error,
  idleTimeoutConfigured:
    !securityResult.error &&
    Number(securityResult.data?.value?.idle_timeout_minutes) >= 5,
};

const errors = Object.fromEntries(
  Object.entries({
    staff: staffResult.error?.message,
    menu: menuResult.error?.message,
    tables: tablesResult.error?.message,
    invoices: invoiceResult.error?.message,
    printers: printerResult.error?.message,
    print_jobs: printJobResult.error?.message,
    audit_logs: auditResult.error?.message,
    security: securityResult.error?.message,
  }).filter(([, value]) => value),
);

const report = {
  project: new URL(url).hostname.split(".")[0],
  userId: login.data.user.id,
  checks,
  counts: {
    importedMenu: menuResult.count,
    tables: tablesResult.count,
    invoices: invoiceResult.count,
    printers: printerResult.count,
    printJobs: printJobResult.count,
    auditLogs: auditResult.count,
  },
  errors,
  passed: Object.values(checks).every(Boolean),
};

console.log(JSON.stringify(report, null, 2));
await client.auth.signOut();
if (!report.passed) process.exitCode = 1;
