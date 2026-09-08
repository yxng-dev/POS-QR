import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

test("database migrations and transactional POS regressions", async t => {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
    grant usage on schema auth to authenticated;
    create table storage.buckets (id text primary key, name text, public boolean);
    create table storage.objects (id uuid primary key, bucket_id text);
    alter table storage.objects enable row level security;
    create publication supabase_realtime;
  `);
  const root = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(root)).filter(file => file.endsWith(".sql")).sort()) {
    try { await db.exec(await readFile(new URL(file, root), "utf8")); }
    catch (error) { throw new Error(`Migration ${file}: ${error.message}`, { cause: error }); }
  }
  const scalar = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const admin = "10000000-0000-4000-8000-000000000001";
  await db.query("insert into auth.users(id) values ($1)", [admin]);
  await db.query("insert into public.staff(id,name,username,role) values ($1,'Test admin','test-admin','admin')", [admin]);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [admin]);
  const { id: category } = await scalar("insert into public.categories(name) values ('Test menu') returning id");
  const { id: menu } = await scalar("insert into public.menu_items(category_id,name,price) values ($1,'Test sushi',1250) returning id", [category]);
  async function openOrder() {
    const { id: table } = await scalar("insert into public.restaurant_tables(number) values (gen_random_uuid()::text) returning id");
    return scalar("select * from public.open_staff_table_order($1, 2)", [table]);
  }
  async function draft(order, qty = 2) {
    return scalar("select * from public.edit_pos_draft_item($1,null,$2,$3,null)", [order.id, menu, qty]);
  }
  async function asGuest(action) {
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    await db.exec("set role anon");
    try { return await action(); }
    finally {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [admin]);
    }
  }
  await t.test("locked staff are rejected by legacy and current role checks", async () => {
    const order = await openOrder();
    await draft(order);
    await db.exec("grant select on public.dining_sessions,public.orders,public.order_items to authenticated");
    await db.query("update public.staff set is_active = false where id=$1", [admin]);
    assert.equal((await scalar("select public.has_staff_role(array['admin']::public.staff_role[]) as allowed")).allowed, false);
    await assert.rejects(openOrder(), /POS access required/);
    await db.exec("set role authenticated");
    try {
      for (const table of ["dining_sessions", "orders", "order_items"]) {
        assert.equal((await scalar(`select count(*)::int as n from public.${table}`)).n,0,`locked staff can read ${table}`);
      }
    } finally {
      await db.exec("reset role");
      await db.query("update public.staff set is_active = true where id=$1", [admin]);
    }
  });
  await t.test("note edits keep the same draft row; submitted rows cannot change", async () => {
    const order = await openOrder();
    const item = await draft(order);
    await db.query("select public.edit_pos_draft_item($1,$2,$3,2,'No wasabi')", [order.id,item.id,menu]);
    assert.equal((await scalar("select count(*)::int as n from public.order_items where order_id=$1",[order.id])).n, 1);
    await db.query("select public.submit_pos_order_safe($1,gen_random_uuid())", [order.id]);
    await assert.rejects(db.query("select public.edit_pos_draft_item($1,$2,$3,3,null)", [order.id,item.id,menu]), /Submitted items cannot be edited/);
    await db.query("select public.set_pos_order_item_quantity($1,$2,1,null)",[order.id,menu]);
    assert.equal((await scalar("select quantity from public.order_items where id=$1",[item.id])).quantity, 2);
    assert.equal((await scalar("select count(*)::int as n from public.order_items where order_id=$1",[order.id])).n, 2);
  });
  await t.test("cancelled items stay in history but do not block paying active items", async () => {
    const order = await openOrder();
    const cancelled = await draft(order, 1);
    const active = await draft(order, 2);
    await db.query("select public.void_order_item($1,1,'Customer changed mind')",[cancelled.id]);
    const invoice = await scalar("select * from public.checkout_order_items_safe($1,$2::jsonb,'card')",[order.id,JSON.stringify([{ order_item_id:active.id, quantity:2 }])]);
    assert.equal(invoice.total,2500);
    assert.equal((await scalar("select status from public.order_items where id=$1",[cancelled.id])).status,"cancelled");
    assert.equal((await scalar("select status from public.orders where id=$1",[order.id])).status,"paid");
    const receipt = await scalar("select payload from public.print_jobs where invoice_id=$1 and job_type='receipt'", [invoice.id]);
    assert.equal(receipt.payload.items?.length,1,"receipt must be queued after invoice lines exist");
    assert.equal(receipt.payload.items[0].quantity,2);
  });
  await t.test("invalid second split line leaves both source and destination unchanged", async () => {
    const order = await openOrder();
    const first = await draft(order,2);
    const second = await draft(order,1);
    const { id: target } = await scalar("insert into public.restaurant_tables(number) values (gen_random_uuid()::text) returning id");
    await assert.rejects(db.query("select public.split_order_items_to_table($1,$2::jsonb,$3)", [order.id, JSON.stringify([
      { order_item_id:first.id, quantity:1 },{ order_item_id:second.id, quantity:99 },
    ]),target]),/Invalid item selection/);
    assert.equal((await scalar("select quantity from public.order_items where id=$1",[first.id])).quantity,2);
    assert.equal((await scalar("select status from public.restaurant_tables where id=$1",[target])).status,"available");
    const { id: destination } = await scalar("select public.split_order_items_to_table($1,$2::jsonb,$3) as id", [order.id,JSON.stringify([
      { order_item_id:first.id, quantity:1 },{ order_item_id:second.id, quantity:1 },
    ]),target]);
    assert.equal((await scalar("select sum(quantity)::int as n from public.order_items where order_id=$1",[destination])).n,2);
    assert.equal((await scalar("select sum(quantity)::int as n from public.order_items where order_id=$1",[order.id])).n,1);
  });
  await t.test("invalid price rolls back slot deactivation and renamed guest types", async () => {
    const guests = (await db.query("select id,name_vi,name_de,sort_order,is_active from public.buffet_guest_types order by id")).rows;
    const slots = (await db.query("select id,name_vi,name_de,start_time,end_time,sort_order,is_active from public.buffet_time_slots order by id")).rows;
    const prices = (await db.query("select guest_type_id,time_slot_id,price from public.buffet_prices order by guest_type_id,time_slot_id")).rows;
    const args = [JSON.stringify(guests.map(g=>({...g,name_vi:'Changed name'}))),JSON.stringify(slots),JSON.stringify(prices.map((p,i)=>({...p,price:i===0?-1:p.price}))),"[]"];
    await assert.rejects(db.query("select public.save_buffet_configuration($1::jsonb,$2::jsonb,$3::jsonb,$4::jsonb)",args),/check constraint/);
    assert.deepEqual((await db.query("select id,name_vi,name_de,sort_order,is_active from public.buffet_guest_types order by id")).rows,guests);
    assert.deepEqual((await db.query("select id,name_vi,name_de,start_time,end_time,sort_order,is_active from public.buffet_time_slots order by id")).rows,slots);
    await db.query("select public.save_buffet_configuration($1::jsonb,$2::jsonb,$3::jsonb,$4::jsonb)",[JSON.stringify(guests),JSON.stringify(slots),JSON.stringify(prices),"[]"]);
  });
  await t.test("anonymous readers cannot enumerate QR tokens or bypass the visit code", async () => {
    const order = await openOrder();
    const session = await scalar("select s.*,t.qr_token from public.dining_sessions s join public.restaurant_tables t on t.id=s.table_id where s.id=$1", [order.session_id]);
    // Supabase grants table access by default; RLS must still hide these rows.
    await db.exec("grant select on public.restaurant_tables,public.dining_sessions to anon");
    await asGuest(async () => {
      assert.equal((await scalar("select count(*)::int as n from public.restaurant_tables")).n, 0);
      assert.equal((await scalar("select count(*)::int as n from public.dining_sessions")).n, 0);
      await assert.rejects(db.query("select public.get_guest_qr_state($1,null)", [session.qr_token]), /permission denied/);
      const { state } = await scalar("select public.get_guest_qr_state($1,null,null,null) as state", [session.qr_token]);
      assert.equal(state.state, "code_required");
      assert.equal(state.session_nonce, undefined);
      assert.equal(state.session_id, undefined);
      assert.equal(state.guest_access_code, undefined);
      const missingNonce = await scalar("select public.get_guest_qr_state($1,null,$2,null) as state", [session.qr_token, session.id]);
      assert.equal(missingNonce.state.state, "stale_session");
      assert.equal(missingNonce.state.session_nonce, undefined);
      await assert.rejects(db.query("select public.edit_pos_draft_item($1,null,$2,1,null)", [order.id,menu]), /permission denied/);
    });
  });
  await t.test("buffet splits preserve surcharges and leave covers on the original bill", async () => {
    const { id: guestType } = await scalar("select id from public.buffet_guest_types where is_active order by sort_order limit 1");
    const { id: slot } = await scalar("select id from public.buffet_time_slots where is_active order by sort_order limit 1");
    await db.query("update public.buffet_prices set price=2500 where guest_type_id=$1 and time_slot_id=$2", [guestType,slot]);
    const { id: table } = await scalar("insert into public.restaurant_tables(number) values (gen_random_uuid()::text) returning id");
    const order = await scalar("select * from public.open_buffet_table_order($1,$2::jsonb,$3)", [table,JSON.stringify([{guest_type_id:guestType,quantity:2}]),slot]);
    const cover = await scalar("select * from public.order_items where order_id=$1 and custom_item_type='BUFFET'",[order.id]);
    const included = await draft(order,2);
    assert.equal(included.unit_price,0);
    const { id: extraMenu } = await scalar("insert into public.menu_items(category_id,name,price,included_in_buffet,extra_price) values ($1,'Extra dish',1250,false,300) returning id",[category]);
    const extra = await scalar("select * from public.edit_pos_draft_item($1,null,$2,2,null)",[order.id,extraMenu]);
    assert.equal(extra.unit_price,300);
    await db.query("select public.submit_pos_order_safe($1,gen_random_uuid())",[order.id]);
    const { id: target } = await scalar("insert into public.restaurant_tables(number) values (gen_random_uuid()::text) returning id");
    await assert.rejects(db.query("select public.split_order_items_to_table($1,$2::jsonb,$3)",[order.id,JSON.stringify([{order_item_id:cover.id,quantity:1}]),target]),/Invalid item selection/);
    const { id: splitOrder } = await scalar("select public.split_order_items_to_table($1,$2::jsonb,$3) as id",[order.id,JSON.stringify([{order_item_id:extra.id,quantity:1},{order_item_id:included.id,quantity:1}]),target]);
    const moved = (await db.query("select unit_price,status,submission_batch_id from public.order_items where order_id=$1 order by unit_price",[splitOrder])).rows;
    assert.deepEqual(moved.map(row=>row.unit_price),[0,300]);
    assert.ok(moved.every(row=>row.status === "pending" && row.submission_batch_id));
    assert.equal((await scalar("select order_id from public.order_items where id=$1",[cover.id])).order_id,order.id);
    const items = (await db.query("select id as order_item_id,quantity from public.order_items where order_id=$1",[order.id])).rows;
    const invoice = await scalar("select * from public.checkout_order_items_safe($1,$2::jsonb,'card')",[order.id,JSON.stringify(items)]);
    assert.equal(invoice.total,5300);
    const receipt = await scalar("select payload from public.print_jobs where invoice_id=$1 and job_type='receipt'",[invoice.id]);
    assert.equal(receipt.payload.items.length,3);
  });
  await t.test("visit codes are rate limited in the database and correct codes enable guest ordering", async () => {
    const order = await openOrder();
    const session = await scalar("select s.*,t.qr_token from public.dining_sessions s join public.restaurant_tables t on t.id=s.table_id where s.id=$1", [order.session_id]);
    assert.match(session.guest_access_code, /^\d{6}$/);
    const guest = "20000000-0000-4000-8000-000000000001";
    const wrongCode = session.guest_access_code === "000000" ? "111111" : "000000";
    const bind = code => scalar("select public.bind_guest_qr_session($1,$2,$3) as state", [session.qr_token,guest,code]);
    await asGuest(async () => {
      for (let i = 0; i < 5; i++) {
        const { state } = await bind(wrongCode);
        assert.equal(state.error, "INVALID_ACCESS_CODE");
        assert.equal(state.session_nonce, undefined);
      }
      assert.equal((await bind(session.guest_access_code)).state.error, "TOO_MANY_ATTEMPTS");
    });
    assert.equal((await scalar("select guest_access_failures from public.dining_sessions where id=$1",[session.id])).guest_access_failures,5);
    await db.query("update public.dining_sessions set guest_access_retry_at=now()-interval '1 second' where id=$1", [session.id]);
    await asGuest(async () => {
      const { state } = await bind(session.guest_access_code);
      assert.equal(state.state, "open");
      assert.equal(state.session_id, session.id);
      assert.equal(state.session_nonce, session.session_nonce);
      assert.equal(state.guest_access_code, undefined);
      await db.query("select public.place_guest_qr_order($1,$2,$3::jsonb,gen_random_uuid(),$4,$5)", [session.qr_token,guest,JSON.stringify([{menu_item_id:menu,quantity:1}]),state.session_id,state.session_nonce]);
      await assert.rejects(db.query("select public.place_guest_qr_order($1,$2,$3::jsonb,gen_random_uuid())", [session.qr_token,guest,JSON.stringify([{menu_item_id:menu,quantity:1}])]), /permission denied/);
    });
  });
  await t.test("old visit bindings cannot read or order during a later visit on the same printed QR", async () => {
    const order = await openOrder();
    const old = await scalar("select s.*,t.qr_token from public.dining_sessions s join public.restaurant_tables t on t.id=s.table_id where s.id=$1", [order.session_id]);
    await db.query("update public.restaurant_tables set status='available' where id=$1", [order.table_id]);
    const next = await scalar("select * from public.open_staff_table_order($1,2)", [order.table_id]);
    assert.notEqual(next.session_id, old.id);
    await asGuest(async () => {
      const args = [old.qr_token,null,old.id,old.session_nonce];
      const { state } = await scalar("select public.get_guest_qr_state($1,$2,$3,$4) as state",args);
      assert.equal(state.state, "stale_session");
      assert.equal(state.session_nonce, undefined);
      const history = await scalar("select public.get_guest_order_status($1,$2,$3,$4) as state",args);
      assert.deepEqual(history.state.items, []);
      await assert.rejects(db.query("select public.place_guest_qr_order($1,gen_random_uuid(),'[]'::jsonb,gen_random_uuid(),$2,$3)", [old.qr_token,old.id,old.session_nonce]), /STALE_TABLE_SESSION/);
    });
    const current = await scalar("select * from public.dining_sessions where id=$1", [next.session_id]);
    // First-time guests can still authenticate to a locked session to ask for payment.
    await db.query("update public.dining_sessions set expires_at=now()-interval '1 second' where id=$1", [current.id]);
    await asGuest(async () => {
      const { state } = await scalar("select public.bind_guest_qr_session($1,gen_random_uuid(),$2) as state", [old.qr_token,current.guest_access_code]);
      assert.equal(state.state, "ordering_locked");
      assert.equal(state.session_nonce, current.session_nonce);
      await db.query("select public.request_guest_session_payment($1,null,$2,$3)",[old.qr_token,current.id,current.session_nonce]);
      const pending = await scalar("select public.bind_guest_qr_session($1,gen_random_uuid(),$2) as state", [old.qr_token,current.guest_access_code]);
      assert.equal(pending.state.state, "payment_pending");
      assert.equal(pending.state.session_nonce, current.session_nonce);
    });
  });
});
