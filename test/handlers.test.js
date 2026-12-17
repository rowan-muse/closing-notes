// Storage tests with an in-memory KVS mock that yields between awaits, so concurrent
// requests interleave the way two Jira users clicking at once would.
const assert = require('assert');
const { makeHandlers } = require('../src/handlers');
const L = require('../src/logic');

const tick = () => new Promise(r => setImmediate(r));
function mockKvs({ pageSize = 3 } = {}) {
  const m = new Map();
  const kvs = {
    store: m,
    async delete(k) { await tick(); m.delete(k); },
    async get(k) { await tick(); const v = m.get(k); return v === undefined ? undefined : JSON.parse(v); },
    async set(k, v, opts) {
      await tick();
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && m.has(k)) { const e = new Error('Key already exists'); e.code = 'KEY_ALREADY_EXISTS'; throw e; }
      m.set(k, JSON.stringify(v));
    },
    query() {
      let prefix = '', cursor = 0, limit = 10;
      const b = {
        where(prop, cond) { assert.equal(prop, 'key'); assert.equal(cond.condition, 'BEGINS_WITH'); prefix = cond.values[0]; return b; },
        limit(n) { limit = Math.min(n, pageSize); return b; }, // mock enforces a small page to exercise the cursor loop
        cursor(c) { cursor = Number(c); return b; },
        async getMany() {
          await tick();
          const keys = [...m.keys()].filter(k => k.startsWith(prefix)).sort();
          const slice = keys.slice(cursor, cursor + limit);
          const next = cursor + limit < keys.length ? String(cursor + limit) : undefined;
          return { results: slice.map(k => ({ key: k, value: JSON.parse(m.get(k)) })), nextCursor: next };
        },
      };
      return b;
    },
  };
  return kvs;
}
const WhereConditions = { beginsWith: (v) => ({ condition: 'BEGINS_WITH', values: [v] }) };
let n = 0;
const uuid = () => `0000000${++n}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`.slice(-36);
const ctx = { extension: { issue: { id: '10042' } } };
const otherCtx = { extension: { issue: { id: '10043' } } };
const item = (what) => ({ what, owner: 'Builder', due: '2026-12-20' });
const note = (s) => ({ outcome: 'moved-forward', note: s });

// The OLD design: one array under one key, read-modify-write. Used only to prove the
// concurrency test can see a lost update (a planted failure the new design must not have).
async function oldAdd(kvs, payload) {
  const k = 'items-10042';
  const items = (await kvs.get(k)) || [];
  items.push(L.newItem(payload, new Date(), uuid()));
  await kvs.set(k, items);
}

(async () => {
  // Planted: old design loses one of two concurrent adds.
  {
    const kvs = mockKvs();
    await Promise.all([oldAdd(kvs, item('A')), oldAdd(kvs, item('B'))]);
    assert.equal((await kvs.get('items-10042')).length, 1, 'planted: old design should lose an item');
  }
  // New design: concurrent adds all survive.
  {
    const kvs = mockKvs();
    const h = makeHandlers({ kvs, WhereConditions, uuid });
    await Promise.all(['A', 'B', 'C', 'D', 'E'].map(w => h.add(item(w), ctx)));
    const list = await h.list(ctx);
    assert.deepEqual(list.map(i => i.what).sort(), ['A', 'B', 'C', 'D', 'E']); // also crosses 2 page boundaries (page 3)
    assert.equal(new Set(list.map(i => i.id)).size, 5);
    // Concurrent closes of DIFFERENT items both stick (old design lost one).
    const [x, y] = list;
    await Promise.all([h.close({ id: x.id, ...note('closed by user one') }, ctx), h.close({ id: y.id, ...note('closed by user two') }, ctx)]);
    const after = await h.list(ctx);
    assert.equal(after.filter(i => i.status === 'closed').length, 2);
    // Concurrent closes of the SAME item: exactly one wins, the loser gets a clear error, winner's note kept.
    const z = after.find(i => i.status === 'open');
    const res = await Promise.allSettled([h.close({ id: z.id, ...note('first closing note') }, ctx), h.close({ id: z.id, ...note('second closing note') }, ctx)]);
    assert.equal(res.filter(r => r.status === 'fulfilled').length, 1);
    const loser = res.find(r => r.status === 'rejected');
    assert.match(loser.reason.message, /already closed/);
    const final = (await h.list(ctx)).find(i => i.id === z.id);
    assert.equal(final.status, 'closed');
    assert.ok(['first closing note', 'second closing note'].includes(final.closing.note));
    // Closing again later: refused.
    await assert.rejects(h.close({ id: z.id, ...note('third closing note') }, ctx), /already closed/);
    // Items are per work item.
    assert.equal((await h.list(otherCtx)).length, 0);
    // Short note refused through the handler too; nothing written.
    const open1 = (await h.list(ctx)).find(i => i.status === 'open');
    await assert.rejects(h.close({ id: open1.id, outcome: 'dropped', note: 'too short' }, ctx), /closing note/);
    assert.equal(kvs.store.has(`close-10042-${open1.id}`), false);
    // Bad / hostile ids and payloads.
    await assert.rejects(h.close({ id: '../x', ...note('a fine closing note') }, ctx), /not found/);
    await assert.rejects(h.close({ id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', ...note('a fine closing note') }, ctx), /not found/);
    await assert.rejects(h.close(null, ctx), /not found/);
    await assert.rejects(h.add({ what: 'x'.repeat(301), owner: 'o', due: '2026-12-20' }, ctx), /too long/);
    await assert.rejects(h.add(item('A'), { extension: {} }), /No work item/);
    await assert.rejects(h.add(item('A'), { extension: { issue: { id: '10042-x/../y' } } }), /No work item/);
  }
  // Limit: 100 items, 101st refused.
  {
    const kvs = mockKvs({ pageSize: 100 });
    const h = makeHandlers({ kvs, WhereConditions, uuid });
    for (let k = 0; k < 100; k++) await h.add(item(`i${k}`), ctx);
    await assert.rejects(h.add(item('one too many'), ctx), /Limit of 100/);
    assert.equal(L.summarize(await h.list(ctx), '2026-12-18').nearLimit, true);
  }
  // Concurrent adds at 98 items: cap must hold at exactly 100 (round-2 finding), and the
  // test must be able to see an overshoot (planted: the same race without the re-count).
  {
    const kvs = mockKvs({ pageSize: 100 });
    const h = makeHandlers({ kvs, WhereConditions, uuid });
    for (let k = 0; k < 98; k++) await h.add(item(`i${k}`), ctx);
    const res = await Promise.allSettled(['x1', 'x2', 'x3', 'x4'].map(w => h.add(item(w), ctx)));
    const count = [...kvs.store.keys()].filter(k => k.startsWith('item-10042-')).length;
    assert.equal(count, 100, `cap breached or under-filled: ${count}`);
    assert.equal(res.filter(r => r.status === 'fulfilled').length, 2);
    assert.ok(res.filter(r => r.status === 'rejected').every(r => /Limit of 100/.test(r.reason.message)));
    // planted overshoot: same race without the re-count would exceed the cap
    const raw = mockKvs({ pageSize: 100 });
    const hr = makeHandlers({ kvs: { ...raw, delete: async () => {} }, WhereConditions, uuid });
    for (let k = 0; k < 98; k++) await hr.add(item(`i${k}`), ctx);
    await Promise.allSettled(['x1', 'x2', 'x3', 'x4'].map(w => hr.add(item(w), ctx)));
    assert.ok([...raw.store.keys()].filter(k => k.startsWith('item-10042-')).length > 100, 'planted: overshoot should be visible without undo');
  }
  // A non-"exists" storage failure on close is rethrown, not misreported as "already closed".
  {
    const kvs = mockKvs();
    const h = makeHandlers({ kvs, WhereConditions, uuid });
    const [it] = await h.add(item('A'), ctx);
    const realSet = kvs.set;
    kvs.set = async () => { throw new Error('storage unavailable'); };
    await assert.rejects(h.close({ id: it.id, ...note('a fine closing note') }, ctx), /storage unavailable/);
    kvs.set = realSet;
  }
  console.log('handler tests: all passed');
})().catch(e => { console.error(e); process.exit(1); });
