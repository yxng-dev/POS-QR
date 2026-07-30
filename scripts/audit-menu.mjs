import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const sourcePath = process.argv[2] ?? "data/legacy-menu.json";
const source = JSON.parse(await readFile(sourcePath, "utf8"));
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const username = process.env.AUDIT_USERNAME ?? "admin";
const password = process.env.AUDIT_PASSWORD;

if (!url || !key || !password) {
  throw new Error("Set Supabase public variables and AUDIT_PASSWORD before running the audit.");
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const { error: loginError } = await supabase.auth.signInWithPassword({
  email: `${username}@staff.humami.de`,
  password,
});
if (loginError) throw loginError;

const { data, error } = await supabase
  .from("menu_items")
  .select("source_item_id,name,price,item_type,image_url")
  .not("source_item_id", "is", null)
  .order("source_item_id");
if (error) throw error;

const targetById = new Map(data.map((item) => [item.source_item_id, item]));
const sourceIds = new Set(source.map((item) => item.id));
const missing = source.filter((item) => !targetById.has(item.id)).map((item) => item.id);
const unexpected = data.filter((item) => !sourceIds.has(item.source_item_id)).map((item) => item.source_item_id);
const mismatches = source.flatMap((item) => {
  const target = targetById.get(item.id);
  if (!target) return [];
  const expectedPrice = Math.round(Number(item.price));
  const fields = [
    target.name !== item.name && `name: ${target.name} != ${item.name}`,
    target.price !== expectedPrice && `price: ${target.price} != ${expectedPrice}`,
    target.item_type !== item.type && `type: ${target.item_type} != ${item.type}`,
    (target.image_url || null) !== (item.image || null) && "image differs",
  ].filter(Boolean);
  return fields.length ? [{ id: item.id, fields }] : [];
});

const report = {
  source: sourcePath,
  sourceCount: source.length,
  importedCount: data.length,
  missing,
  unexpected,
  mismatches,
  passed: missing.length === 0 && unexpected.length === 0 && mismatches.length === 0,
};
console.log(JSON.stringify(report, null, 2));
await supabase.auth.signOut();
if (!report.passed) process.exitCode = 1;
