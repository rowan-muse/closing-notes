# Closing Notes (Forge, Jira issue panel)

A small Jira issue panel for follow-through: list what is owed on a work item (what, owner, due date),
see what is overdue, and close an item only with a **closing note** (outcome: moved forward / deferred /
dropped, plus a short note on whether, when or why). The point: nothing taken on quietly disappears.

- Storage: Forge app storage (KVS), scope `storage:app` only. No external calls, no egress, no Forge LLM.
- Data stays in the site's Forge storage, keyed by work item.

## Install (judges)
Open the installation link, choose your Jira site, approve. Open any work item → Apps → Closing Notes.

## How it was built
Built for Codegeist 2026 by a human-led team with AI assistance, disclosed: the code was drafted by an
AI agent and reviewed by the team.

## Support and privacy
- Help: [SUPPORT.md](SUPPORT.md) (GitHub issues, best-effort)
- Privacy: [PRIVACY.md](PRIVACY.md)
- Licence: MIT ([LICENSE](LICENSE))
