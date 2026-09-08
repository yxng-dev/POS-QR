import assert from "node:assert/strict";
import test from "node:test";
import { activeOrderItems, draftMenuItems, initialPosTable } from "../lib/pos-domain.ts";
import { staffCreateSchema, staffUpdateSchema, isActiveStaffRole } from "../lib/staff-validation.ts";

test("initial POS selection handles a new browser, deleted table and empty floor", () => {
  const tables = [{ id: "free", status: "available" }, { id: "busy", status: "occupied" }];
  assert.equal(initialPosTable(tables, null, null)?.id, "busy");
  assert.equal(initialPosTable(tables, null, "deleted")?.id, "busy");
  assert.equal(initialPosTable(tables, "free", "busy")?.id, "free");
  assert.equal(initialPosTable(tables.slice(0, 1), null, null), null);
  assert.equal(initialPosTable([], null, null), null);
});

test("cancelled and paid lines cannot enter active totals or checkout", () => {
  const items = [
    { status: "served", quantity: 2, unit_price: 1250 },
    { status: "cancelled", quantity: 1, unit_price: 1500 },
    { status: "paid", quantity: 3, unit_price: 1000 },
    { status: "confirmed", quantity: 1, unit_price: 0 },
  ];
  const active = activeOrderItems(items);
  assert.equal(active.reduce((sum, item) => sum + item.quantity * item.unit_price, 0), 2500);
  assert.deepEqual(active.map(item => item.status), ["served", "confirmed"]);
});

test("menu cards only reuse plain drafts, keeping earlier rounds and notes separate", () => {
  const items = [
    { id: "draft", menu_item_id: "sushi", status: "confirmed", note: null },
    { id: "note", menu_item_id: "sushi", status: "confirmed", note: "No wasabi" },
    { id: "sent", menu_item_id: "sushi", status: "pending", note: null },
    { id: "ready", menu_item_id: "tea", status: "ready", note: null },
  ];
  assert.equal(draftMenuItems(items).get("sushi")?.id, "draft");
  assert.equal(draftMenuItems(items).has("tea"), false);
});

test("locked staff cannot pass role authorization", () => {
  for (const role of ["admin", "cashier", "waiter", "kitchen"]) {
    assert.equal(isActiveStaffRole({ role, is_active: false }, [role]), false);
  }
  assert.equal(isActiveStaffRole(null, ["admin"]), false);
  assert.equal(isActiveStaffRole({ role: "admin", is_active: true }, ["admin"]), true);
});

test("staff payloads reject unknown roles, malformed fields and empty changes", () => {
  const valid = { username: " Waiter.1 ", name: "Waiter", role: "waiter", password: "not-a-real-password" };
  assert.equal(staffCreateSchema.parse(valid).username, "waiter.1");
  assert.equal(staffCreateSchema.safeParse({ ...valid, role: "owner" }).success, false);
  assert.equal(staffCreateSchema.safeParse({ ...valid, username: "user+1" }).success, false);
  const id = "10000000-0000-4000-8000-000000000001";
  assert.equal(staffUpdateSchema.safeParse({ id }).success, false);
  assert.equal(staffUpdateSchema.safeParse({ id, is_active: "false" }).success, false);
  assert.equal(staffUpdateSchema.safeParse({ id, is_active: false }).success, true);
});
