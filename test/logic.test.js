const assert = require('assert');
const L = require('../src/logic');
const now = new Date('2026-12-17T12:00:00Z');
const ID = '11111111-2222-4333-8444-555555555555';
const mk = (o, id = ID) => ({ ...L.newItem(o, now, id), status: 'open', closing: null });

const a = mk({ what: 'Post install-link test', owner: 'Builder', due: '2026-12-17' });
assert.equal(a.status, 'open');
assert.throws(() => L.newItem({ what: '', owner: 'x', due: '2026-12-17' }, now, ID), /required/);
assert.throws(() => L.newItem({ what: 'x', owner: 'x', due: 'soon' }, now, ID), /Due date/);
assert.equal(L.daysLate(a, '2026-12-17'), 0);
assert.equal(L.daysLate(a, '2026-12-20'), 3);
// planted case: closing without a real note must fail
assert.throws(() => L.closeItem(a, { outcome: 'dropped', note: 'ok' }), /closing note/);
assert.throws(() => L.closeItem(a, { outcome: 'maybe', note: 'long enough note here' }), /outcome/);
const c = L.closeItem(a, { outcome: 'moved-forward', note: 'Link installed cleanly on a second site.' }, now);
assert.equal(c.status, 'closed');
assert.equal(L.daysLate(c, '2027-01-01'), 0);
assert.throws(() => L.closeItem(c, { outcome: 'dropped', note: 'again, should fail' }), /already closed/);
const s = L.summarize([a, c, mk({ what: 'y', owner: 'z', due: '2026-12-01' })], '2026-12-18');
assert.deepEqual(s, { open: 2, overdue: 2, closed: 1, total: 3, nearLimit: false });
// planted audit cases (2026-12-16): impossible dates must not roll over silently
assert.throws(() => L.newItem({ what: 'x', owner: 'x', due: '2026-02-31' }, now, ID), /real date/);
assert.throws(() => L.newItem({ what: 'x', owner: 'x', due: '2026-02-29' }, now, ID), /real date/);
assert.equal(L.newItem({ what: 'x', owner: 'x', due: '2028-02-29' }, now, ID).due, '2028-02-29');
assert.throws(() => L.newItem(null, now, ID), /required/);

// ---- round-1 audit fixes (2026-12-17) ----
// reject, never truncate
assert.throws(() => L.newItem({ what: 'w'.repeat(301), owner: 'x', due: '2026-12-17' }, now, ID), /too long/);
assert.equal(L.newItem({ what: 'w'.repeat(300), owner: 'x', due: '2026-12-17' }, now, ID).what.length, 300);
assert.throws(() => L.newItem({ what: 'x', owner: 'o'.repeat(81), due: '2026-12-17' }, now, ID), /too long/);
assert.throws(() => L.closeItem(a, { outcome: 'dropped', note: 'n'.repeat(1001) }), /too long/);
// emoji counted as one character, never split: 300 emoji accepted intact
const emo = '🌲'.repeat(300);
assert.equal(L.newItem({ what: emo, owner: 'x', due: '2026-12-17' }, now, ID).what, emo);
assert.throws(() => L.newItem({ what: emo + '🌲', owner: 'x', due: '2026-12-17' }, now, ID), /too long/);
// huge payload refused before trim (cheap guard)
assert.throws(() => L.newItem({ what: ' '.repeat(5_000_000) + 'x', owner: 'x', due: '2026-12-17' }, now, ID), /too long/);
// type checks
assert.throws(() => L.newItem({ what: { x: 1 }, owner: 'x', due: '2026-12-17' }, now, ID), /must be text/);
assert.throws(() => L.newItem({ what: 'x', owner: 42, due: '2026-12-17' }, now, ID), /must be text/);
assert.throws(() => L.newItem({ what: 'x', owner: 'x', due: 20261217 }, now, ID), /real date/);
assert.throws(() => L.newItem('a string payload', now, ID), /Bad request/);
assert.throws(() => L.newItem([1, 2], now, ID), /Bad request/);
assert.throws(() => L.closeItem(a, { outcome: 'dropped', note: ['an', 'array', 'of', 'words'] }), /must be text/);
// ids: caller-supplied, validated
assert.throws(() => L.newItem({ what: 'x', owner: 'x', due: '2026-12-17' }, now), /item id/);
assert.equal(L.validId(ID), true);
assert.equal(L.validId('../../etc'), false);
assert.equal(L.validId(42), false);
// summarize: dead unclosedNoNote gone; nearLimit at 90
assert.equal('unclosedNoNote' in s, false);
const many = Array.from({ length: 90 }, (_, k) => mk({ what: 'x', owner: 'y', due: '2026-12-30' }, `id-${String(k).padStart(8, '0')}`));
assert.equal(L.summarize(many, '2026-12-18').nearLimit, true);
assert.equal(L.summarize(many.slice(0, 89), '2026-12-18').nearLimit, false);
// sort closed by closedAt, newest first; tolerates a corrupt closed item without closing
const c1 = { ...a, id: 'aaaaaaaa1', status: 'closed', closing: { outcome: 'dropped', note: 'n'.repeat(10), closedAt: '2026-12-10T00:00:00Z' } };
const c2 = { ...a, id: 'aaaaaaaa2', status: 'closed', closing: { outcome: 'deferred', note: 'n'.repeat(10), closedAt: '2026-12-15T00:00:00Z' } };
const bad = { ...a, id: 'aaaaaaaa3', status: 'closed', closing: null };
assert.deepEqual(L.sortClosed([c1, bad, c2, a]).map(i => i.id), ['aaaaaaaa2', 'aaaaaaaa1', 'aaaaaaaa3']);
// client-side validity mirrors server
assert.equal(L.draftProblem({ what: '', owner: '', due: '' }) !== null, true);
assert.equal(L.draftProblem({ what: 'x', owner: 'y', due: '2026-02-31' }), 'Pick a due date');
assert.equal(L.draftProblem({ what: 'x', owner: 'y', due: '2026-12-20' }), null);
assert.equal(L.closingProblem({ outcome: null, note: 'long enough note' }), 'Pick an outcome');
assert.match(L.closingProblem({ outcome: 'dropped', note: 'short' }), /10\+/);
assert.equal(L.closingProblem({ outcome: 'dropped', note: 'a real closing note' }), null);
// merge
const m = L.merge([{ id: 'x1aaaaaa', what: 'w', owner: 'o', due: '2026-12-01' }, { id: 'x2aaaaaa', what: 'w', owner: 'o', due: '2026-12-01' }],
  { x2aaaaaa: { outcome: 'dropped', note: 'n'.repeat(10), closedAt: 'z' } });
assert.deepEqual(m.map(i => i.status), ['open', 'closed']);
console.log('logic tests: all passed');
