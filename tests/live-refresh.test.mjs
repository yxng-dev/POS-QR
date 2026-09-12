import assert from "node:assert/strict";
import test from "node:test";
import { createLiveRefresh } from "../lib/live-refresh.ts";

const flush = async () => { for (let i=0;i<10;i++) await Promise.resolve(); };

test("Realtime bursts coalesce and a change during loading is never dropped", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  let calls=0, active=0, maximum=0;
  const releases=[];
  const query=createLiveRefresh(async()=>{
    calls++; active++; maximum=Math.max(maximum,active);
    await new Promise(resolve=>releases.push(resolve)); active--;
  },{isVisible:()=>true});
  t.after(()=>query.dispose());
  for(let i=0;i<50;i++)query.schedule();
  t.mock.timers.tick(150); await flush();
  assert.equal(calls,1);
  for(let i=0;i<50;i++)query.schedule();
  t.mock.timers.tick(150); await flush();
  assert.equal(calls,1);
  releases.shift()(); await flush();
  assert.equal(calls,2);
  releases.shift()(); await flush();
  assert.equal(maximum,1);
});

test("connected polling backs off, failures recover, and hidden views make no reads", async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let visible=true, calls=0;
  const query=createLiveRefresh(async()=>{calls++;if(calls===1)throw Error('offline');},{isVisible:()=>visible});
  t.after(()=>query.dispose());
  await query.refresh(); assert.equal(calls,1);
  t.mock.timers.tick(10_000);await flush();assert.equal(calls,2);
  query.setConnected(true);
  t.mock.timers.tick(150);await flush();assert.equal(calls,3);
  t.mock.timers.tick(59_999);await flush();assert.equal(calls,3);
  t.mock.timers.tick(1);await flush();assert.equal(calls,4);
  visible=false;
  query.schedule();t.mock.timers.tick(60_000);await flush();assert.equal(calls,4);
  visible=true;query.schedule();visible=false;
  t.mock.timers.tick(150);await flush();assert.equal(calls,4);
  visible=true;query.schedule();t.mock.timers.tick(150);await flush();assert.equal(calls,5);
  query.setConnected(false);t.mock.timers.tick(10_000);await flush();assert.equal(calls,6);
  query.dispose();query.schedule();t.mock.timers.tick(60_000);await flush();assert.equal(calls,6);
});
