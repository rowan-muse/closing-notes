// Pure logic, no Forge imports, so it can be unit-tested offline and shared with the frontend.
const OUTCOMES = ['moved-forward', 'deferred', 'dropped'];
const LIMITS = { what: 300, owner: 80, note: 1000, noteMin: 10, items: 100, warnAt: 90 };
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;

function validDate(due) {
  if (typeof due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return false;
  const d = new Date(due + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === due;
}

// Count characters as code points, so an emoji counts once and is never split.
const charCount = (s) => Array.from(s).length;

// Reject (never truncate) wrong types and over-long text. The cheap raw-length
// check runs before trim/Array.from so a huge payload is refused early.
function text(value, label, max, { required = true } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new Error(`${label} must be text`);
  if (value.length > max * 2 + 200) throw new Error(`${label} is too long (max ${max} characters)`);
  const t = value.trim();
  if (required && !t) throw new Error(`${label} is required`);
  if (charCount(t) > max) throw new Error(`${label} is too long (max ${max} characters)`);
  return t;
}

function asObject(input) {
  if (input === undefined || input === null) return {};
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('Bad request');
  return input;
}

// id comes from the caller (the resolver uses crypto.randomUUID) so this file stays
// free of Node-only modules and can be bundled into the frontend.
function newItem(input, now = new Date(), id) {
  const { what, owner, due } = asObject(input);
  const w = text(what, 'What is owed', LIMITS.what);
  const o = text(owner, 'Owner', LIMITS.owner);
  if (!validDate(due)) throw new Error('Due date must be a real date (YYYY-MM-DD)');
  if (!ID_RE.test(id || '')) throw new Error('Internal error: missing item id');
  return { id, what: w, owner: o, due, createdAt: now.toISOString() };
}

function validId(id) {
  return typeof id === 'string' && ID_RE.test(id);
}

// Returns the closing record only. It is stored under its own key, written once.
function closingFor(item, input, now = new Date()) {
  const { outcome, note } = asObject(input);
  if (!item) throw new Error('Item not found');
  if (item.status === 'closed' || item.closing) throw new Error('Item is already closed');
  if (!OUTCOMES.includes(outcome)) throw new Error('Pick an outcome');
  const n = text(note, 'Closing note', LIMITS.note, { required: false });
  if (charCount(n) < LIMITS.noteMin) throw new Error(`A closing note (${LIMITS.noteMin}+ characters) is required to close an item`);
  return { outcome, note: n, closedAt: now.toISOString() };
}

// Convenience used by tests/UI: item + closing merged.
function closeItem(item, input, now = new Date()) {
  return { ...item, status: 'closed', closing: closingFor(item, input, now) };
}

// Merge item records with closing records (keyed by item id) into display items.
function merge(itemRecords, closingById) {
  return itemRecords.map((it) => {
    const c = closingById[it.id];
    return c ? { ...it, status: 'closed', closing: c } : { ...it, status: 'open', closing: null };
  });
}

function daysLate(item, today) {
  if (item.status !== 'open') return 0;
  const d = Math.floor((Date.parse(today) - Date.parse(item.due)) / 86400000);
  return d > 0 ? d : 0;
}

function summarize(items, today) {
  const open = items.filter(i => i.status === 'open');
  return { open: open.length, overdue: open.filter(i => daysLate(i, today) > 0).length,
    closed: items.length - open.length, total: items.length,
    nearLimit: items.length >= LIMITS.warnAt };
}

const sortOpen = (items) => items.filter(i => i.status === 'open').sort((a, b) => a.due.localeCompare(b.due));
const sortClosed = (items) => items.filter(i => i.status === 'closed')
  .sort((a, b) => String(b.closing?.closedAt || '').localeCompare(String(a.closing?.closedAt || '')));

// Client-side validity, mirroring the server rules (server stays the authority).
function draftProblem(d) {
  try { text(d.what, 'What is owed', LIMITS.what); text(d.owner, 'Owner', LIMITS.owner); }
  catch (e) { return e.message; }
  if (!validDate(d.due)) return 'Pick a due date';
  return null;
}
function closingProblem(c) {
  if (!c || !OUTCOMES.includes(c.outcome)) return 'Pick an outcome';
  const n = (c.note || '').trim();
  if (charCount(n) < LIMITS.noteMin) return `Closing note needs ${LIMITS.noteMin}+ characters`;
  if (charCount(n) > LIMITS.note) return `Closing note is too long (max ${LIMITS.note})`;
  return null;
}

module.exports = { OUTCOMES, LIMITS, validDate, validId, newItem, closingFor, closeItem, merge,
  daysLate, summarize, sortOpen, sortClosed, draftProblem, closingProblem, charCount };
