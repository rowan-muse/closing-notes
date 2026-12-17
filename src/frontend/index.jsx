import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DatePicker, Heading, Inline, Label, Lozenge, SectionMessage,
  Select, Stack, Text, TextArea, Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { daysLate, summarize, sortOpen, sortClosed, draftProblem, closingProblem, charCount, OUTCOMES, LIMITS } from '../logic';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }; // local date, not UTC
const outcomeOptions = OUTCOMES.map(o => ({ label: o.replace('-', ' '), value: o }));
const lozengeFor = (o) => (o === 'moved-forward' ? 'success' : o === 'deferred' ? 'moved' : 'default');
const emptyDraft = { what: '', owner: '', due: '' };

const App = () => {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [closing, setClosing] = useState(null); // { id, outcome, note }
  // The DatePicker is left uncontrolled while empty: passing value="" made the UI Kit host show a
  // bogus default date (2/18/1993, seen live 2026-12-17). Remount via key to clear it after Add.
  const [pickerKey, setPickerKey] = useState(0);

  const run = async (fn, payload) => {
    setError(null);
    setBusy(true);
    try { setItems(await invoke(fn, payload)); return true; }
    catch (e) {
      const msg = e?.message || String(e);
      setError(msg);
      // Someone else changed this work item: reload so their closing note shows.
      if (/already closed/.test(msg)) { try { setItems(await invoke('list')); setClosing(null); } catch (_) { /* keep the error shown */ } }
      return false;
    }
    finally { setBusy(false); }
  };
  useEffect(() => { run('list'); }, []);

  if (items === null) return error
    ? <SectionMessage appearance="error" title="Couldn't load"><Text>{error}</Text></SectionMessage>
    : <Text>Loading…</Text>;
  const t = today();
  const s = summarize(items, t);
  const open = sortOpen(items);
  const closed = sortClosed(items);
  const draftIssue = draftProblem(draft);
  const atLimit = s.total >= LIMITS.items;

  return (
    <Stack space="space.200">
      <Inline space="space.100">
        <Lozenge appearance="inprogress">{`${s.open} open`}</Lozenge>
        <Lozenge appearance={s.overdue ? 'removed' : 'success'}>{`${s.overdue} overdue`}</Lozenge>
        <Lozenge appearance="default">{`${s.closed} closed`}</Lozenge>
        <Button appearance="subtle" isDisabled={busy} onClick={() => run('list')}>Refresh</Button>
      </Inline>
      {error && <SectionMessage appearance="error" title="Couldn't save"><Text>{error}</Text></SectionMessage>}
      {s.nearLimit && (
        <SectionMessage appearance="warning" title={atLimit ? 'Item limit reached' : 'Item limit approaching'}>
          <Text>{`${s.total} of ${LIMITS.items} items used on this work item.`}</Text>
        </SectionMessage>
      )}

      <Heading as="h4">Owed</Heading>
      {open.length === 0 && <Text>Nothing owed on this work item.</Text>}
      {open.map(i => {
        const late = daysLate(i, t);
        const editing = closing && closing.id === i.id;
        const closeIssue = editing ? closingProblem(closing) : null;
        const noteLen = editing ? charCount((closing.note || '').trim()) : 0;
        return (
          <Box key={i.id} xcss={{ padding: 'space.100', borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius' }}>
            <Stack space="space.050">
              <Text>{i.what}</Text>
              <Inline space="space.100">
                <Text>{`Owner: ${i.owner}`}</Text>
                <Text>{`Due: ${i.due}`}</Text>
                {late > 0 && <Lozenge appearance="removed">{`${late} day${late > 1 ? 's' : ''} late`}</Lozenge>}
              </Inline>
              {editing ? (
                <Stack space="space.050">
                  <Label labelFor="outcome">Outcome</Label>
                  <Select inputId="outcome" options={outcomeOptions} isDisabled={busy}
                    onChange={o => setClosing({ ...closing, outcome: o && o.value })} />
                  <Label labelFor="note">Closing note: whether, when or why it moved forward</Label>
                  <TextArea id="note" value={closing.note} isRequired isDisabled={busy}
                    onChange={e => setClosing({ ...closing, note: e.target.value })} />
                  <Text>{`${noteLen}/${LIMITS.note} characters${closeIssue ? ` · ${closeIssue}` : ''}`}</Text>
                  <Inline space="space.100">
                    <Button appearance="primary" isDisabled={busy || !!closeIssue}
                      onClick={async () => { if (await run('close', closing)) setClosing(null); }}>Close with note</Button>
                    <Button isDisabled={busy} onClick={() => setClosing(null)}>Cancel</Button>
                  </Inline>
                </Stack>
              ) : (
                <Button isDisabled={busy} onClick={() => setClosing({ id: i.id, outcome: null, note: '' })}>Close…</Button>
              )}
            </Stack>
          </Box>
        );
      })}

      <Heading as="h4">Add an owed item</Heading>
      <Label labelFor="what">What is owed</Label>
      <Textfield id="what" value={draft.what} isRequired isDisabled={busy} onChange={e => setDraft({ ...draft, what: e.target.value })} />
      <Label labelFor="owner">Owner</Label>
      <Textfield id="owner" value={draft.owner} isRequired isDisabled={busy} onChange={e => setDraft({ ...draft, owner: e.target.value })} />
      <Label labelFor="due">Due</Label>
      <DatePicker key={`due-${pickerKey}`} id="due" {...(draft.due ? { value: draft.due } : {})} placeholder="Pick a due date"
        isDisabled={busy} onChange={v => setDraft(d => ({ ...d, due: v || '' }))} />
      {draftIssue && (draft.what || draft.owner || draft.due) && <Text>{draftIssue}</Text>}
      <Button appearance="primary" isDisabled={busy || !!draftIssue || atLimit}
        onClick={async () => { if (await run('add', draft)) { setDraft(emptyDraft); setPickerKey(k => k + 1); } }}>Add</Button>

      {closed.length > 0 && <Heading as="h4">Closed, with notes</Heading>}
      {closed.map(i => (
        <Stack key={i.id} space="space.025">
          <Inline space="space.100">
            <Lozenge appearance={lozengeFor(i.closing?.outcome)}>
              {(i.closing?.outcome || 'closed').replace('-', ' ')}
            </Lozenge>
            <Text>{`${i.what} (${i.owner})`}</Text>
          </Inline>
          <Text>{i.closing?.note || '(no note recorded)'}</Text>
        </Stack>
      ))}
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
