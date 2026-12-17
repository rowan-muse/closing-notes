// Storage handlers, written against an injected kvs so they can be tested with a mock.
// Layout (no shared array, so concurrent writes cannot overwrite each other):
//   item-<issueId>-<itemId>   item record, written once (FAIL_IF_EXISTS)
//   close-<issueId>-<itemId>  closing record, written once (FAIL_IF_EXISTS): first close wins
const L = require('./logic');

const ISSUE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PAGE = 100; // TODO verify max page size at first real run; loop follows nextCursor anyway

function issueOf(context) {
  const id = context?.extension?.issue?.id;
  if (id === undefined || id === null || !ISSUE_RE.test(String(id))) throw new Error('No work item in context');
  return String(id);
}
const itemKey = (issue, id) => `item-${issue}-${id}`;
const closeKey = (issue, id) => `close-${issue}-${id}`;

function makeHandlers({ kvs, WhereConditions, uuid, now = () => new Date() }) {
  async function all(prefix) {
    const out = [];
    let cursor;
    do {
      let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(PAGE);
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      out.push(...(page.results || []));
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  }

  async function list(context) {
    const issue = issueOf(context);
    const [items, closings] = await Promise.all([all(`item-${issue}-`), all(`close-${issue}-`)]);
    const byId = {};
    const cp = `close-${issue}-`.length;
    for (const r of closings) byId[r.key.slice(cp)] = r.value;
    return L.merge(items.map(r => r.value).filter(Boolean), byId);
  }

  async function add(payload, context) {
    const issue = issueOf(context);
    const item = L.newItem(payload, now(), uuid()); // validates before any storage call
    const existing = await all(`item-${issue}-`);
    if (existing.length >= L.LIMITS.items) throw new Error(`Limit of ${L.LIMITS.items} items per work item`);
    await kvs.set(itemKey(issue, item.id), item, { keyPolicy: 'FAIL_IF_EXISTS' });
    // Concurrent adds can each pass the count check. Re-count; if over the cap, the adds
    // ranked past the limit (by createdAt, then id: same order for every caller) undo themselves.
    const after = (await all(`item-${issue}-`)).map(r => r.value).filter(Boolean)
      .sort((x, y) => (x.createdAt || '').localeCompare(y.createdAt || '') || x.id.localeCompare(y.id));
    if (after.findIndex(v => v.id === item.id) >= L.LIMITS.items) {
      await kvs.delete(itemKey(issue, item.id));
      throw new Error(`Limit of ${L.LIMITS.items} items per work item`);
    }
    return list(context);
  }

  async function close(payload, context) {
    const issue = issueOf(context);
    const p = payload && typeof payload === 'object' ? payload : {};
    if (!L.validId(p.id)) throw new Error('Item not found');
    const item = await kvs.get(itemKey(issue, p.id));
    if (!item) throw new Error('Item not found');
    const prior = await kvs.get(closeKey(issue, p.id));
    const closing = L.closingFor(prior ? { ...item, closing: prior } : item, p, now());
    try {
      await kvs.set(closeKey(issue, p.id), closing, { keyPolicy: 'FAIL_IF_EXISTS' });
    } catch (e) {
      // Whatever error code the platform uses, re-read: if a closing exists, someone else won.
      if (await kvs.get(closeKey(issue, p.id))) throw new Error('Item was already closed by someone else; their note is shown below');
      throw e;
    }
    return list(context);
  }

  return { list, add, close };
}

module.exports = { makeHandlers, issueOf, itemKey, closeKey };
