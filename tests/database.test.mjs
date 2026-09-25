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
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key, bucket_id text);
    alter table storage.objects enable row level security;
    create publication supabase_realtime;
  `);
  const root = new URL("../supabase/migrations/", import.meta.url);
  // Verify the historical deployment first, then exercise the tablet-only cutover below.
  for (const file of (await readdir(root)).filter(file => file.endsWith(".sql") && file < "202609090001").sort()) {
    try { await db.exec(await readFile(new URL(file, root), "utf8")); }
    catch (error) { throw new Error(`Migration ${file}: ${error.message}`, { cause: error }); }
  }
  const scalar = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const admin = "10000000-0000-4000-8000-000000000001";
  await db.query("insert into auth.users(id) values ($1)", [admin]);
  await db.query("insert into public.staff(id,name,username,role) values ($1,'Test admin','test-admin','admin')", [admin]);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [admin]);
  let { id: category } = await scalar("insert into public.categories(name) values ('Test menu') returning id");
  let { id: menu } = await scalar("insert into public.menu_items(category_id,name,price) values ($1,'Test sushi',1250) returning id", [category]);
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
  await t.test("tablet-only cutover deletes the old menu, preserves bills, and revokes QR entry points", async () => {
    const before = await scalar("select (select count(*)::int from public.invoices) invoices,(select count(*)::int from public.order_items) items");
    const historicalLines = await scalar("select (select count(*)::int from public.order_items where menu_item_id=$1) orders,(select count(*)::int from public.invoice_items where menu_item_id=$1) invoices", [menu]);
    assert.ok(historicalLines.orders > 0);
    assert.ok(historicalLines.invoices > 0);
    await db.exec(await readFile(new URL("202609090001_tablet_ordering.sql", root), "utf8"));
    await db.exec(await readFile(new URL("202609090002_retire_guest_codes.sql", root), "utf8"));
    for (const file of (await readdir(root)).filter(file => file.endsWith(".sql") && file >= "202609100001").sort()) {
      try { await db.exec(await readFile(new URL(file, root), "utf8")); }
      catch (error) { throw new Error(`Migration ${file}: ${error.message}`, { cause: error }); }
    }
    assert.equal((await scalar("select count(*)::int as n from public.menu_items where id=$1", [menu])).n, 0);
    assert.equal((await scalar("select count(*)::int as n from public.menu_items")).n, 310);
    assert.equal((await scalar("select count(*)::int as n from public.categories")).n, 14);
    assert.equal((await scalar("select count(*)::int as n from public.order_items where menu_item_id is null and custom_name='Test sushi'")).n, historicalLines.orders);
    assert.equal((await scalar("select count(*)::int as n from public.invoice_items where menu_item_id is null and item_name='Test sushi'")).n, historicalLines.invoices);
    ({ id: menu, category_id: category } = await scalar("select id,category_id from public.menu_items where archived_at is null and buffet_availability='BOTH' order by sort_order limit 1"));
    assert.deepEqual(await scalar("select (select count(*)::int from public.invoices) invoices,(select count(*)::int from public.order_items) items"), before);
    assert.equal((await scalar("select count(*)::int n from information_schema.columns where table_schema='public' and column_name='guest_access_code'")).n, 0);
    const endpoints = (await db.query("select p.oid::regprocedure::text signature,has_function_privilege('anon',p.oid,'EXECUTE') a,has_function_privilege('authenticated',p.oid,'EXECUTE') b from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('get_guest_qr_state','place_guest_qr_order','get_guest_order_status','request_guest_session_payment','request_guest_service')")).rows;
    assert.ok(endpoints.length >= 6);
    assert.ok(endpoints.every(row => !row.a && !row.b));
  });
  await t.test("BA BAO lunch menu rejects dinner dishes and charges half-price sashimi", async () => {
    const { id: guestType } = await scalar("select id from public.buffet_guest_types where is_active order by sort_order limit 1");
    const { id: lunchSlot } = await scalar("select id from public.buffet_time_slots where name_de='Mittag' limit 1");
    const { id: table } = await scalar("insert into public.restaurant_tables(number) values (gen_random_uuid()::text) returning id");
    const order = await scalar("select * from public.open_buffet_table_order($1,$2::jsonb,$3)",
      [table, JSON.stringify([{ guest_type_id: guestType, quantity: 1 }]), lunchSlot]);
    const { id: dinnerOnly } = await scalar("select id from public.menu_items where archived_at is null and buffet_availability='DINNER' limit 1");
    await assert.rejects(db.query("select public.edit_pos_draft_item($1,null,$2,1,null)", [order.id, dinnerOnly]), /dinner buffet only/);
    const { id: sashimi } = await scalar("select id from public.menu_items where name like '177.%' and archived_at is null");
    const line = await scalar("select * from public.edit_pos_draft_item($1,null,$2,1,null)", [order.id, sashimi]);
    assert.equal(line.unit_price, 500);
  });
  await t.test("reapplying the menu migration preserves later catalog edits", async () => {
    const { id: custom } = await scalar("insert into public.menu_items(category_id,name,price) values ($1,'Later special',900) returning id", [category]);
    await db.exec(await readFile(new URL("202609250001_ba_bao_menu.sql", root), "utf8"));
    assert.deepEqual(await scalar("select is_available,archived_at from public.menu_items where id=$1", [custom]),
      { is_available: true, archived_at: null });
    await db.query("delete from public.menu_items where id=$1", [custom]);
  });
  const token = "ab".repeat(32);
  let tabletId, tabletOrder, tabletSession;
  const operate = (action = "state", expected = tabletSession, extras = {}) => scalar(
    "select public.tablet_operation($1,$2,$3,$4,$5::jsonb,$6,$7) result",
    [token,action,expected?.id ?? null,expected?.session_nonce ?? null,extras.items ? JSON.stringify(extras.items) : null,extras.key ?? null,extras.message ?? ""],
  );
  await t.test("tablet registration requires active staff and secrets are not readable", async () => {
    tabletOrder = await openOrder();
    tabletSession = await scalar("select * from public.dining_sessions where id=$1",[tabletOrder.session_id]);
    await asGuest(async () => {
      await assert.rejects(db.query("select public.configure_ordering_tablet($1,$2,'Tablet 01')",[token,tabletOrder.table_id]), /permission denied/);
      await assert.rejects(operate(), /TABLET_NOT_AUTHORIZED/);
    });
    tabletId = (await scalar("select public.configure_ordering_tablet($1,$2,'Tablet 01') id",[token,tabletOrder.table_id])).id;
    await db.exec("set role authenticated");
    try { await assert.rejects(db.query("select token_hash from public.ordering_tablets"), /permission denied/); }
    finally { await db.exec("reset role"); }
    await db.query("update public.staff set is_active=false where id=$1",[admin]);
    await assert.rejects(db.query("select public.configure_ordering_tablet($1,$2,'Locked')",[token,tabletOrder.table_id]), /Staff access required/);
    await db.query("update public.staff set is_active=true where id=$1",[admin]);
  });
  await t.test("registered tablets order without codes and duplicate sends do not duplicate items", async () => {
    const key = "70000000-0000-4000-8000-000000000001";
    await asGuest(async () => {
      const { result } = await operate();
      assert.equal(result.state,"open");
      assert.equal(result.session_id,tabletSession.id);
      assert.deepEqual(result.items,[]);
      assert.equal(result.guest_access_code,undefined);
      const first = await operate("order",tabletSession,{items:[{menu_item_id:menu,quantity:1}],key});
      assert.deepEqual(await operate("order",tabletSession,{items:[{menu_item_id:menu,quantity:1}],key}),first);
      const next = await operate();
      assert.equal(next.result.items.reduce((sum,row)=>sum+row.quantity,0),1);
      await assert.rejects(db.query("select public.tablet_operation($1,'state')",["cd".repeat(32)]), /TABLET_NOT_AUTHORIZED/);
    });
  });
  await t.test("tablet state succeeds in a read-only transaction and expiration does not write or lock", async () => {
    const before = await scalar("select to_jsonb(s) data from public.dining_sessions s where id=$1", [tabletSession.id]);
    await asGuest(async () => {
      await db.exec("begin read only");
      try {
        assert.equal((await operate()).result.session_id, tabletSession.id);
        assert.equal((await scalar("select count(*)::int n from pg_locks where locktype='advisory' and pid=pg_backend_pid()")).n, 0);
      } finally { await db.exec("rollback"); }
      await assert.rejects(db.query("select public.get_tablet_state($1)", [token]), /permission denied/);
    });
    assert.deepEqual(await scalar("select to_jsonb(s) data from public.dining_sessions s where id=$1", [tabletSession.id]), before);
    await db.query("update public.dining_sessions set expires_at=now()-interval '1 second' where id=$1", [tabletSession.id]);
    await asGuest(async () => {
      await db.exec("begin read only");
      try { assert.equal((await operate()).result.state, "ordering_locked"); }
      finally { await db.exec("rollback"); }
    });
    assert.equal((await scalar("select ordering_locked_at from public.dining_sessions where id=$1", [tabletSession.id])).ordering_locked_at, null);
    await db.query("update public.dining_sessions set expires_at=$2 where id=$1", [tabletSession.id, before.data.expires_at]);
  });
  await t.test("tablet calls staff without locking ordering, rate limits and acknowledges safely", async () => {
    let request;
    await asGuest(async () => {
      request=(await operate("service",tabletSession,{message:"More water"})).result;
      await assert.rejects(operate("service",tabletSession,{message:"Again"}), /RATE_LIMITED/);
      await assert.rejects(operate("service",tabletSession,{message:"x".repeat(301)}), /Message is too long/);
      await assert.rejects(db.query("select * from public.guest_service_requests"), /permission denied/);
    });
    assert.equal((await scalar("select status from public.dining_sessions where id=$1",[tabletSession.id])).status,"open");
    assert.equal((await scalar("select public.resolve_guest_service_request($1,now()-interval '1 day') done",[request.request_id])).done,false);
    assert.equal((await scalar("select public.resolve_guest_service_request($1,$2) done",[request.request_id,request.requested_at])).done,true);
  });
  await t.test("tablets can request payment after ordering expires and retries do not duplicate requests", async () => {
    await db.query("update public.dining_sessions set expires_at=now()-interval '1 second' where id=$1",[tabletSession.id]);
    await asGuest(async () => {
      assert.equal((await operate()).result.state,"ordering_locked");
      await assert.rejects(operate("order",tabletSession,{items:[{menu_item_id:menu,quantity:1}],key:"70000000-0000-4000-8000-000000000002"}), /locked|expired|time/i);
      const first=(await operate("payment")).result;
      const second=(await operate("payment")).result;
      assert.equal(first.request_id,second.request_id);
      assert.equal(second.already_requested,true);
      assert.equal((await operate()).result.state,"payment_pending");
    });
  });
  await t.test("tablet automatically uses a new visit but old cart and reassigned/revoked devices are rejected", async () => {
    await db.query("select public.cancel_session_payment($1)",[tabletSession.id]);
    const items=(await db.query("select id as order_item_id,quantity from public.order_items where order_id=$1 and status not in ('paid','cancelled')",[tabletOrder.id])).rows;
    await db.query("select public.checkout_order_items_safe($1,$2::jsonb,'card')",[tabletOrder.id,JSON.stringify(items)]);
    await db.query("select public.release_restaurant_table($1)",[tabletOrder.table_id]);
    const fresh=await scalar("select * from public.open_staff_table_order($1,2)",[tabletOrder.table_id]);
    await asGuest(async () => {
      const state=(await operate()).result;
      assert.equal(state.session_id,fresh.session_id);
      assert.deepEqual(state.items,[]);
      for (const action of ["order","payment","service"]) await assert.rejects(operate(action,tabletSession), /STALE_TABLE_SESSION/);
    });
    const other=await openOrder();
    await db.query("select public.configure_ordering_tablet($1,$2,'Moved tablet')",[token,other.table_id]);
    await asGuest(async () => {
      assert.equal((await operate()).result.session_id,other.session_id);
      await assert.rejects(operate("payment",{id:fresh.session_id,session_nonce:tabletSession.session_nonce}), /STALE_TABLE_SESSION/);
    });
    await db.query("select public.revoke_ordering_tablet($1)",[tabletId]);
    await asGuest(async () => { for(const action of ["state","order","service","payment"]) await assert.rejects(operate(action), /TABLET_NOT_AUTHORIZED/); });
  });

  await t.test("sales report includes more than 1000 invoices, excludes voids, and respects local date boundaries", async () => {
    const order = await openOrder();
    await db.query(`with bills as (
      insert into public.invoices(order_id,session_id,table_id,subtotal,total,payment_method,created_by,paid_at)
      select $1,$2,$3,100,100,case when n % 2=0 then 'cash'::public.payment_method else 'card'::public.payment_method end,
        $4,'2025-06-01 22:30:00+00'::timestamptz from generate_series(1,1005) n returning id
    ) insert into public.invoice_items(invoice_id,item_name,quantity,unit_price,line_total)
      select id,'Report item',1,100,100 from bills`, [order.id,order.session_id,order.table_id,admin]);
    await db.query("update public.invoices set voided_at=now() where id=(select id from public.invoices where order_id=$1 and payment_method='card' limit 1)", [order.id]);
    const args = ['2025-06-01T22:00:00Z', '2025-06-02T22:00:00Z', 'Europe/Berlin'];
    const { report } = await scalar("select public.get_sales_report($1,$2,$3,false) report", args);
    assert.equal(report.invoice_count,1004);
    assert.equal(report.revenue,100400);
    assert.equal(report.cash,50200);
    assert.equal(report.card,50200);
    assert.equal(report.average,100);
    assert.deepEqual(report.buckets,[{label:'02.06',value:100400}]);
    assert.deepEqual(report.topItems,[{name:'Report item',quantity:1004,revenue:100400}]);
    const hourly = (await scalar("select public.get_sales_report($1,$2,$3,true) report",args)).report;
    assert.deepEqual(hourly.buckets,[{label:'00',value:100400}]);
    const empty=(await scalar("select public.get_sales_report('2025-06-01','2025-06-01 22:00+00','UTC',false) report")).report;
    assert.equal(empty.invoice_count,0); assert.deepEqual(empty.topItems,[]);
    await asGuest(() => assert.rejects(db.query("select public.get_sales_report($1,$2,$3,false)",args), /permission denied/));
    await db.query("update public.staff set is_active=false where id=$1",[admin]);
    try { await assert.rejects(db.query("select public.get_sales_report($1,$2,$3,false)",args), /Staff access required/); }
    finally { await db.query("update public.staff set is_active=true where id=$1",[admin]); }
  });
  await t.test("cached guest catalog keeps every assignment beyond REST row caps and excludes unavailable dishes", async () => {
    const { id: guestType } = await scalar("select id from public.buffet_guest_types where is_active order by sort_order limit 1");
    await db.query(`with dishes as (
      insert into public.menu_items(category_id,name,price)
      select $1,'Bulk dish ' || n,100 from generate_series(1,1005) n returning id
    ) insert into public.buffet_guest_type_menu_items(guest_type_id,menu_item_id) select $2,id from dishes`,[category,guestType]);
    const hidden = await scalar("insert into public.menu_items(category_id,name,price,is_available) values ($1,'Hidden dish',100,false) returning id",[category]);
    await asGuest(async () => {
      const { catalog } = await scalar("select public.get_guest_menu() catalog");
      const bulk = catalog.menu.filter(item => item.name.startsWith('Bulk dish '));
      assert.equal(bulk.length,1005);
      assert.ok(bulk.every(item=>item.buffet_guest_type_ids.includes(guestType)));
      assert.ok(!catalog.menu.some(item=>item.id===hidden.id));
      assert.equal(catalog.menu[0].created_at,undefined);
    });
  });
});
