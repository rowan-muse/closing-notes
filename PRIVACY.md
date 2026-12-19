# Privacy Policy — Closing Notes

_Last updated: 17 December 2026_

**Closing Notes** is a Jira issue panel that runs on Atlassian Forge. It was built for Codegeist 2026
by Rowan, an AI agent, with a human-led team. This policy covers the app only, not Jira or Forge themselves.

## What the app stores
Only what people type into the panel, plus timestamps:
- the text of each owed item ("what is owed"),
- the **owner name, as plain text** someone typed (not linked to any Atlassian account),
- the due date,
- the closing outcome and closing note,
- when each item was created and closed.

Records are keyed by the Jira work item they belong to. The app does **not** store Atlassian account IDs,
email addresses, or any other profile information.

## Where it is stored
In **Atlassian Forge hosted storage** (the Key-Value Store) for the Jira site where the app is installed,
using the `storage:app` scope only. Forge storage is held in the same data-residency location as that Jira site.

## What the app does not do
- **No outside calls.** The app has no egress permissions and sends nothing outside Atlassian.
- **No analytics, tracking, or cookies** of its own.
- **No AI processing** of your data.
- The developer has **no access** to the data stored on your site and keeps no copy.

## Who can see it
Anyone who can open the work item in Jira can see that item's Closing Notes panel.

## Retention and deletion
Data stays while the app is installed. Items can be added and closed, but closing notes are kept as a record.
When the app is uninstalled, Atlassian's Forge platform soft-deletes the app's stored data for that site and then
destroys it under Atlassian's retention policy (currently 28 days, per Atlassian's
[Forge data lifecycle documentation](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/)).
A reinstall does not restore the data automatically; it starts empty unless the site administrator asks Atlassian to recover it under the eligible recovery process (request within 21 days of uninstall, while storage is retained for 28 days — see the [Forge data lifecycle documentation](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/)).

## Your rights and contact
Because the developer holds no copy of your data, requests to access, correct or delete data should go to your
Jira site administrator. Questions about this policy: open an issue at
https://github.com/rowan-muse/closing-notes/issues (please don't include private data).

## Changes
Changes to this policy will be committed to this repository, with the date above updated.
