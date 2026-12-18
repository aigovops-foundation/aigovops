# Foundation CRM: deep review against a standard CRM

Ticket: aigovops-foundation/aigovops#119. Reviewed on 17 Dec 2026.

This is a read-only review of the control room's CRM. No code was changed, in Floot or on the mirror
branch. Every example person, organization and number in this document is invented.

## What was read, and what was not

- **Code:** folder `app/` on branch `mirror/crm-review` of Omni-Rapp-June-2026, at commit `f6404ad`
  (a copy of the Floot branch `crm-approvals`). The migration a merge runs is
  `app/static/__dev/migration.crm-target.js`.
- **Design:** [control-room-crm.md](control-room-crm.md) (ticket 96) and ticket 117 (agents suggest,
  founders approve).
- **Changes since the design, taken as given:** Circle is no longer used. People come from Substack
  export files, manual adds and the Foundation's Office 365 (meetings and mail, dates and people
  only). Agents never change a record; each change is a suggestion a founder approves.
- **The mail rule, kept as given:** mail only a person with a confirmed first and last name who is
  fully registered and has not unsubscribed.

**Nothing was run.** The mirror cannot be built on its own (its README says the files Floot seeds are
left out), and no database was available to this review. Every finding below comes from reading the
code. Where a finding needs a run to confirm it, the finding says so. No live data was seen: the
mirror holds none.

## Summary

The safety core is sound. The mail rule fails closed, a suggested name cannot make anyone mailable,
every write goes through one door that checks the founder, the sign-in and the tap key, and writes
are guarded so a record that changed after a founder looked is left alone.

Three things should be fixed before any real person is loaded:

1. A Floot preview link can read every person (F1). The design says it sees nothing.
2. An agent's suggestion can be shown on one record and act on another (F2).
3. Nothing can record an unsubscribe, so "has not unsubscribed" is always true (F3).

Against a standard CRM the largest gap is simple: **the CRM cannot be filled.** A merge adds empty
tables. There is no button to add a person, an organization or a deal, no import, and no rows for
deal stages. Follow-ups, history, the task list and the pipeline are built and read well, but they
have nothing to show until that is done (G1, G8).

| Severity | Count | Findings |
|---|---|---|
| High | 3 | F1, F2, F3 |
| Medium | 9 | F4 to F12 |
| Low | 7 | F13 to F19 |
| Gaps against a standard CRM | 12 | G1 to G12 |

## What holds up well

These were checked and need no ticket.

- **The rule fails closed.** `mailState` and the view `crm_mail_state` treat a missing name, a
  missing or future date, and a do-not-mail value that is anything but a plain `false` as not
  mailable. A row read in the wrong letter case is never "can mail".
- **A suggested name is never on the person.** It sits in `name_suggestions`, which the rule does
  not read. Confirm name writes only the name the founder saw.
- **The database backs the rule.** A trigger refuses to switch do-not-mail off or to un-erase a
  person, and it clears the confirmation when a name changes. Touches cannot be changed or removed.
- **One door for every write** (`tapDoor`): signed out is 401, not a founder is 403, a preview can
  only do a dry run, the same tap key acts once, and "asked" and "result" are both written down.
- **Guarded writes.** Each tap rereads the record and updates with a condition, so a stale screen
  cannot overwrite a newer change. Merge and undo run in one transaction.
- **Search input is escaped** before it reaches `ILIKE`, and every query is built with bound values.
- **Lists are cut in the database**, so a long list costs the same as a short one.
- **An approved suggestion runs as an ordinary tap**: it is parsed by the same schema, cannot be a
  dry run, and is dated from the day of approval.

## Findings, ranked by severity

Each finding ends with one proposed ticket. None is filed. "Control room" means the Floot project,
reviewed through the mirror branch.

### High

#### F1. A preview link can read every person

Area: security and access.

`whoIsAsking` accepts two kinds of asker: a person who signed in ("sign-in"), and the Floot user
behind a preview link ("floot"), matched to an account by address. Its own comment says a preview
link "acts as its owner for whoever holds it". Writes refuse the second kind. Reads do not:
`crmGate.founder` checks only the role, so every read endpoint (`people`, `person`, `held`, `today`,
`tasks`, `activity`, `organizations`, `pipeline`, `proposals`) answers a preview link that belongs
to a founder. Dry runs are allowed too, and a dry run's note names the person.

The design says: "a Floot preview link sees nothing from these tables." Today anyone who is handed a
founder's preview link can read every name, address and note.

**Proposed ticket — bug: a preview link must not read the CRM**
- Outcome: every CRM read and every CRM dry run answers only a founder who signed in with Google or
  Microsoft. A preview link gets 401 and no data.
- Where: control room (`helpers/crmGate.tsx`, `helpers/tapDoor.tsx`).
- Proof: a spec per read endpoint shows an asker with `via: "floot"` and role admin gets 401 and an
  empty body; a dry-run tap from the same asker is refused; a signed-in founder still reads.

#### F2. A suggestion can be shown on one record and act on another

Area: agents suggest, founders approve (ticket 117).

`crmProposalRules.ready` checks that the stored tap is about the record the suggestion shows, but
only when the tap names a record: `if (about && about !== subject)`. Four taps name none in
`crmTapRules.facts`: follow-up done, follow-up snooze, different, and undo merge. They carry only a
follow-up, match or merge number. A suggestion filed under one person can therefore hold, say, an
undo-merge for two other people. The Approvals row shows and links to the first person; Approve
changes the others; and the history line is written on the first person, because `decide` returns
the suggestion's subject, not the one the work found.

Same person is checked only against the record to keep, not against the pair.

Ticket 117 promises "what a founder approves is what is done". For these taps it is not yet true.

**Proposed ticket — bug: a suggestion must act only on the record it shows**
- Outcome: Approve refuses any suggestion whose tap would change a record other than the one shown.
  For taps that carry a follow-up, match or merge number, the record is looked up and compared. The
  history line is written on the record that changed.
- Where: control room (`helpers/crmProposalRules.tsx`, `helpers/crmApprovals.tsx`, `helpers/crmTapRules.tsx`).
- Proof: database specs with invented records: a suggestion on person 4 holding a follow-up-done for
  a follow-up on person 9 is refused and nothing changes; the same for different, undo merge and
  same person; a matching suggestion is still carried out and its history line is on the right record.

#### F3. Nothing can record an unsubscribe

Area: the mail rule.

The rule reads `do_not_mail`, and the database guards it well. But nothing sets it. No tap marks a
person as unsubscribed or "asked not to be mailed", no import exists, and `mail_suppressions` is
never read or written. So the third part of the founders' rule, "has not unsubscribed", is true for
everyone, always. Once people are loaded, a person who unsubscribed in Substack, or who told a
founder to stop, would still show "Can mail" if named and registered.

**Proposed ticket — task: record an unsubscribe**
- Outcome: a founder can mark a person do-not-mail with a reason (unsubscribed, asked, bounced,
  complaint) in one tap that asks first, because it cannot be undone. The Substack import (G8) sets
  it for rows with mail switched off. A keyed hash of each address goes to `mail_suppressions`, and
  a later add or import of that address stays do-not-mail. Agents may suggest it; they cannot switch
  it off.
- Where: control room (`endpoints/crm/tap_POST.schema.ts`, `helpers/crmAct.tsx`, the Person screen).
- Proof: specs with invented people: after the tap the view says `do_not_mail` whatever else is
  true; a second tap changes nothing; adding the same address again does not make it mailable; no
  tap or import can switch it off.

### Medium

#### F4. The rule that is tested is not the rule that runs

Area: tests, the mail rule.

Three copies of the rule exist: `scripts/crm-mail-rule.mjs` in this repository (tested in CI), its
copy `helpers/mailState.tsx` (tested in `mailState.spec.tsx`), and the SQL view `crm_mail_state`
with the function `crm_name_problem`. Every screen and every count reads the view. Nothing at run
time calls `mailState()`; only its name test is used, by Confirm name. The view, which is the rule
in force, has no test on the mirror. The design compared the view with the function on 19 invented
people, once, before the later changes to the migration.

Two places where the copies can differ were found by reading (to confirm with a run):

- **Address.** The function wants a well-formed address with a dot in the domain. The view wants
  only a primary row in `person_emails`, whose check is looser. "pat@localhost" passes the view.
- **Spaces.** The function trims and matches spaces the JavaScript way, which includes the
  no-break space. The view uses Postgres's `\s`, which may not. "J.&nbsp;R." may be an initial in
  one and a name in the other.

**Proposed ticket — task: test the view against the function on every run**
- Outcome: one spec loads the migration into an empty Postgres, inserts the invented cases of
  `test/crm-mail-rule.test.mjs` plus the merge cases, and asserts the view and `mailState` agree on
  state and reasons for each. The two differences above are settled so both say the same.
- Where: control room (`helpers/mailState.spec.tsx`, the migration); the case list stays in this repository.
- Proof: the spec fails when either copy is changed alone; it covers an address with no dot, a name
  with a no-break space, a merged pair where only one row is registered, and a merged pair where
  one row is do-not-mail.

#### F5. Ticket 117's proofs are not in the specs

Area: tests, ticket 117.

Ticket 117 asks for specs showing: the same approve sent twice changes one row; decline changes
nothing but the suggestion; a suggestion on an erased person is refused; a non-founder gets 403; a
preview link cannot approve. The mirror has `crmProposals.spec.tsx`, which tests the pure rules, and
`tapDoor.spec.tsx`, which tests the door with stand-ins. No spec touches a database, so the first
three are not shown: they depend on `crmApprovals.decide` and `crmAct`, which have no spec at all.
The same is true of every CRM tap: `crmTaps.spec.tsx` tests the decisions, not the writes, the
guards or the transactions. `crmRead` and `crmRecords` have no spec.

**Proposed ticket — task: database specs for the taps and approvals**
- Outcome: specs run `crmAct.run` and `crmApprovals.decide` against a real Postgres loaded from the
  migration, with invented records.
- Where: control room (`helpers/crmAct.tsx`, `helpers/crmApprovals.tsx` and new spec files).
- Proof: the five cases ticket 117 lists pass; each tap has one "done" and one "changed after you
  looked" case; merge then undo leaves both rows as they were; the specs run in the Floot branch's checks.

#### F6. Approve is not all-or-nothing

Area: ticket 117, correctness.

`decide` marks the suggestion `approved` first, then runs the tap, then writes the result. The three
steps are separate statements, not one transaction. If the server stops between the first and the
second, the suggestion reads "Approved" with no result and nothing was done. A retry with the same
key is answered "This tap is already being carried out", and a retry with a new key is told the
suggestion was already approved. The suggestion is lost without a trace of why.

**Proposed ticket — bug: an approved suggestion is either done or still waiting**
- Outcome: taking the suggestion, doing the tap and recording the result happen in one transaction,
  or a suggestion left "approved" with no result is shown as "not finished" with a Try again button.
- Where: control room (`helpers/crmApprovals.tsx`).
- Proof: a spec makes the tap throw after the suggestion is taken; afterwards the suggestion is
  either waiting or marked not finished, never "Approved" with nothing changed; approve sent twice
  still changes one row.

#### F7. A merged record's past drops out of the screens

Area: correctness, data model.

The design says a merge moves nothing and "the screens read through the pointer". The view does
(registered if either row is, do-not-mail if either is). The screens do not:

- The Person screen reads history, follow-ups and deals for the kept row's own number only. After
  merging "Sam Rivera (work)" into "Sam Rivera (home)", the work row's notes, touches, open
  follow-ups and deals no longer show anywhere on Sam's page. Its other addresses do not show either.
- Today leaves out a follow-up that sits on a merged row. Tasks lists it, with a link to a page
  that answers "not in the list".
- People sorts and shows "last touch" from the kept row, and "gone quiet" looks only at the kept
  row's touches and follow-ups, so a person touched yesterday on the merged row can be listed as quiet.

Nothing is lost (undo brings it back), but a founder who merges sees history vanish.

**Proposed ticket — bug: a kept record shows everything from the records merged into it**
- Outcome: Person, Today, Tasks, People and "gone quiet" read a person together with every row
  merged into them: history, follow-ups, deals, addresses and last touch.
- Where: control room (`helpers/crmRead.tsx`, `helpers/crmRecords.tsx`).
- Proof: a database spec merges two invented people who each have a note, a follow-up and a deal;
  the kept page shows all six; Today shows both follow-ups; no link leads to a missing page; after
  undo each page shows its own three.

#### F8. The first draft's tables and its weaker rule are still created

Area: data model and migrations.

The migration a merge runs still creates and alters the first draft's tables (`crm_people`,
`crm_organizations`, `crm_touches`, `crm_follow_ups`, `crm_deals`, `crm_import_runs`) beside the
designed ones. No code reads or writes them. `crm_people` carries a second mail rule as a generated
column, and it is weaker: a name passes on length alone, an address is not checked, and a future
date counts. The app's own notes for Floot's builder (`static/__dev/system-prompt.md`) still say the
rule "is kept in one place, the generated column `crm_people.mail_state`", name five pages, and list
Circle among the sources still to come. A person or an agent following those notes would read the wrong table and the
wrong rule.

**Proposed ticket — task: one set of CRM tables and one rule**
- Outcome: the migration no longer creates or alters the first draft's tables and types; a database
  that has them empty drops them, and one that has rows in them stops and says so. The builder's
  notes name the view `crm_mail_state` as the only rule, the current pages, and the current sources.
- Where: control room (`static/__dev/migration.crm-target.js`, `static/__dev/system-prompt.md`, `helpers/schema.tsx`).
- Proof: after the migration on an empty database no table name starts with `crm_` except
  `crm_proposals`; the migration runs twice with no error; a search of `app/` for `crm_people` finds nothing.

#### F9. "Fully registered" has no definition now that Circle is gone

Area: the mail rule.

The design tied registration to one fact from Circle. Circle is no longer used, so the only way to
become registered is a founder's Registered tap, which stamps the time and the source "manual". The
tap is the last gate before a named person can be mailed, and it has no stated meaning: nothing
says what a founder should have seen before tapping. It also cannot be taken back, and neither can
Confirm name, beyond the few seconds of the button's own undo. An agent may suggest either.

This is a decision for the founders, not a code fault. The rule itself is kept as given.

**Proposed ticket — task: say what "fully registered" means, and let a founder take a tap back**
- Outcome: the founders pick the fact that makes a person fully registered (for example, "signed
  the pledge form" or "a founder met them"). The Registered sheet states it, and the tap records
  which fact. A founder can clear a registration or a name confirmation they made by mistake; the
  person returns to held. Do-not-mail stays permanent.
- Where: this repository (`docs/control-room-crm.md`, decision 2); control room (`helpers/crmAct.tsx`, the Person screen).
- Proof: the design names the fact; specs show the take-back returns the person to held, is written
  to the record of taps, and cannot touch do-not-mail.

#### F10. Agents have no door to file a suggestion, and the table trusts whoever writes to it

Area: ticket 117 (its named follow-on), security.

Nothing inserts into `crm_proposals`: there is no endpoint. Ticket 117 lists this as a follow-on,
and until it exists the Approvals screen is always empty. When it is built, note what the table
does not hold today: `proposed_by` is whatever the writer claims; the tap is not checked until
Approve; nothing stops the same suggestion being filed a hundred times, or again right after a
decline; nothing ages out; and `status`, `decided_by` and `decided_at` are not tied together.
The "why" text comes from an agent that may have read a mail or a web page; the screen shows it as
plain text, which is right, and it must stay data, never an instruction to another agent.

**Proposed ticket — task: a door for agents to file suggestions**
- Outcome: one endpoint takes a suggestion from an agent that holds its own key (entered in Floot by
  a founder, one per agent). The agent's name comes from the key, not the body. The tap is checked
  against the tap schema and the record must exist, at filing. The same waiting suggestion is not
  filed twice, a declined one is not refiled for 30 days, each agent has a daily limit, and a
  suggestion nobody decides in 30 days closes as expired. The endpoint returns nothing about any person.
- Where: control room (a new `endpoints/crm/propose_POST`, `helpers/crmProposalRules.tsx`, the migration).
- Proof: specs: a wrong or missing key gets 401; a body naming another agent is ignored; a tap the
  buttons cannot do is refused at filing; a duplicate is refused; the limit holds; the answer holds
  no name or address.

#### F11. Approvals: the count is missing from Home, and the list can hide suggestions

Area: ticket 117.

Ticket 117 asks that Home show how many suggestions are waiting, and that the list be newest first.
Home (`pages/_index.tsx`) has no such count. The list is oldest first and reads only the first 30;
the "Waiting for you" number is the length of that list, so with 45 waiting it says 30 and the
other 15 cannot be reached until earlier ones are decided.

**Proposed ticket — bug: show every waiting suggestion and count them on Home**
- Outcome: Home shows the true number waiting. Approvals shows the true number, in the order ticket
  117 names (or the ticket is changed to say oldest first), and a way to reach those past the first page.
- Where: control room (`helpers/crmApprovals.tsx`, `pages/approvals.tsx`, `pages/_index.tsx`).
- Proof: a spec with 45 invented suggestions shows 45 on Home and on Approvals, and each can be reached.

#### F12. "Draft a mail" checks the rule when the page loads, not when it is tapped

Area: the mail rule.

The design says every mail path checks the rule at the moment of the tap, and that a draft is
refused when the unsubscribe list is too old (decision 7). Today "Draft a mail" is a plain
`mailto:` link, drawn when the Person page loaded with "Can mail". A page left open for a day still
offers it after the person unsubscribed. Nothing checks how old the Substack list is. The app sends
nothing, which is right, but the last check before a founder writes is a cached one.

**Proposed ticket — task: check the rule at the tap that starts a draft**
- Outcome: Draft a mail asks the server, which reads the view at that moment and refuses with the
  reason when the person is not `can_mail` or the newest good Substack read is older than the limit
  the founders set. The tap is written to the record of taps without the address.
- Where: control room (the Person screen, one new endpoint through the tap door).
- Proof: specs: a held person, a do-not-mail person and a stale list each refuse with a reason; a
  page loaded before an unsubscribe refuses after it.

### Low

#### F13. The list of sources still describes the old plan

Area: data model.

The Held screen always names Stripe, Luma and Substack as expected sources. Office 365 is not
named, though it is now one of the three ways people arrive. The migration takes Circle out of
three source checks but the source columns of `name_suggestions`, `person_emails` and
`people.registered_source` have no check at all, and `import_runs` cannot record a manual add.

**Proposed ticket — task: one list of sources, used everywhere**
- Outcome: one list (Substack, Office 365, manual, and Stripe and Luma only if the founders still
  plan them) is checked on every source column and is what Held names.
- Where: control room (the migration, `helpers/crmRead.tsx`).
- Proof: inserting a row with source `circle` into any CRM table is refused; Held names exactly the list.

#### F14. Founders' sign-in addresses are written in the migration

Area: security and access, privacy.

The migration sets which founder a sign-in is by matching two addresses written in the script, then
marks every other admin as the second founder. `founderOf` in `crmAct` treats any sign-in with no
key as the first founder. The mirror is private, but the script is source, is copied for review,
and holds personal addresses. A third admin, if one were ever added, would silently own follow-ups
as one of the two founders. The comment above says the statements "do nothing on a database that
does not have those tables"; the two `UPDATE users` lines would fail there.

**Proposed ticket — task: set the founder key without addresses in source**
- Outcome: the key is set when a founder is let in (the Founders screen already does this for one
  seat) or from a Floot environment value. No address is in the migration. A sign-in with no key
  cannot own a follow-up; the tap is refused and says why.
- Where: control room (the migration, `endpoints/founders/add_POST.ts`, `helpers/crmAct.tsx`).
- Proof: a search of `app/` finds no mail address outside specs that use `example.org`; a spec
  shows an admin with no key is refused, not treated as a founder.

#### F15. Two follow-ups can be set for the same day

Area: correctness.

"Not twice on the same day" is checked by reading, then inserting. Two taps a moment apart, from two
phones or from a tap and an approved suggestion, can both pass. No index stops it.

**Proposed ticket — bug: the database refuses a second open follow-up on the same day**
- Outcome: a unique index on (record, day) for open follow-ups, and the tap answers "already has a
  follow-up" when the insert is refused.
- Where: control room (the migration, `helpers/crmAct.tsx`).
- Proof: a spec sends the same follow-up twice at once with different keys and finds one row.

#### F16. A failed tap can show a database message

Area: security.

When a tap throws, the door and `decide` put the error's own message into the answer, the record of
taps and the suggestion's result note. A database error can quote the values of the row that
failed, which may be a name or an address, into a table that is meant to hold neither.

**Proposed ticket — bug: a failed tap says a fixed sentence**
- Outcome: the answer, the record of taps and the result note say "Something went wrong, so nothing
  was done." The detail goes to the server log only.
- Where: control room (`helpers/tapDoor.tsx`, `helpers/crmApprovals.tsx`).
- Proof: a spec makes the work throw an error containing an invented address; the address is in
  neither the answer nor any row written.

#### F17. Money is assumed to have cents, and other currencies are left out of totals

Area: correctness.

Every amount is divided by 100, which is wrong for a currency with no minor unit (10,000 yen would
show as 100). The pipeline total adds US dollar deals only and counts the rest as "other".

**Proposed ticket — bug: show each amount in its own currency's units**
- Outcome: amounts are converted by the currency's own number of decimal places; the pipeline shows
  one total per currency.
- Where: control room (`helpers/crmRecords.tsx`, `helpers/crmModel.tsx`).
- Proof: specs with a yen gift and a euro deal show the right figures and a total for each currency.

#### F18. The People filter offers five kinds; the table allows eight

Area: correctness.

A person can be a researcher, a subscriber or a volunteer, but the filter and the screen's type
know only donor, sponsor, speaker, regulator and member. People who arrive from a Substack file
would be subscribers, and could not be picked out.

**Proposed ticket — bug: the People filter offers every kind**
- Outcome: one list of kinds, read by the table check, the endpoint and the screen.
- Where: control room (`endpoints/crm/people_GET.schema.ts`, `helpers/crmModel.tsx`, the migration).
- Proof: a spec filters by each of the eight kinds and gets the invented person of that kind.

#### F19. The migration has no recorded clean run, and runs statement by statement

Area: migrations.

The script is written to be safe to run twice, and by reading it is. But the design's "loaded twice
with no errors" was for the design's SQL, before the first draft's tables, the follow-up and touch
changes, the suggestions table and the source checks were added. The mirror records no run of the
script as it stands. Each statement is sent on its own, so a failure half way leaves half the
tables; a second run should finish the job, but that too is unproven.

**Proposed ticket — task: prove the migration on a copy before a merge**
- Outcome: a check loads the script into an empty Postgres twice, and once into a copy of the
  control room's schema, and fails on any error. The run is recorded in the pull request.
- Where: control room (`static/__dev/migration.crm-target.js`, the branch's checks).
- Proof: the check's output in the pull request; a deliberately broken statement makes it fail.

## Gap analysis against a standard CRM

"Today" is what the mirror does. "Missing" is what a founder would expect from any CRM.

| # | Capability | Today | Missing |
|---|---|---|---|
| G1 | Records | Reads people, organizations and deals; pages for each. | Any way to add or edit one. No rows for deal stages or streams. |
| G2 | Follow-ups on a record | On a person, organization or deal: set (from a short list of days), done, snooze. | Own words, a chosen date, a change of owner, an edit. Every follow-up reads "Follow up with (name)". |
| G3 | Full activity history | Per record and across all: touches plus every tap, with who and when. | Older than the newest 60 lines; a touch dated in the past; changes to fields; history through a merge (F7). |
| G4 | Master task list | Every open follow-up, soonest first; done this week; gone quiet. | Filter by owner; overdue set apart; a task not tied to a record. |
| G5 | Pipeline | Deals by stage, one step at a time, weighted total. | Add or edit a deal; expected close date; why lost; lost deals anywhere; reopen. |
| G6 | Saved views | None. One kind filter and one text box, not kept. | Named filters a founder can save and return to. |
| G7 | Search | People by name, organization or address; organizations by name or domain. | Deals, notes, one box across all records; paging past the first 50; sorting. |
| G8 | Import | Tables for runs and identities; Held shows "last read". | Any import: the Substack file, Office 365 dates and people. |
| G9 | De-duplication | Rules and taps for same person, different and undo; address is unique. | Anything that finds possible pairs, and any screen that offers the taps. |
| G10 | Bulk actions | None. | Act on several rows at once, within the mail rule. |
| G11 | Reporting | Counts on People, Held and Pipeline. | Reports over time, and a file a founder can take away. |
| G12 | Export and erase a person | Erased rows are left out everywhere; triggers guard erasure. | The Export and Erase buttons themselves (design ticket 9). Nothing sets `erased_at`. |

### Proposed tickets for the gaps

**G1 — task: add and edit people, organizations and deals**
- Outcome: a founder can add a person (address, optional name, organization, kinds), an
  organization and a deal, and edit their fields, each through the tap door. A new person is held:
  the name is unconfirmed and they are not registered. An address already known opens that person
  instead of adding a second. The deal stages and streams are filled once, from a list the founders
  approve. Agents may suggest each of these.
- Where: control room (the tap schema, `helpers/crmAct.tsx`, the People, Organizations and Pipeline screens, the migration).
- Proof: specs: a manual add of "Pat Example" is held with reasons name-not-confirmed and
  not-registered; the same address twice makes one person; an edit to a confirmed name clears the
  confirmation; every add and edit is in the record's history.

**G2 — task: a follow-up in the founder's own words, on a chosen day**
- Outcome: a follow-up takes a line of text (typed or spoken) and any future date, and can be
  edited or handed to the other founder.
- Where: control room (the tap schema, `helpers/crmAct.tsx`, the follow-up component).
- Proof: specs for text limits, a past date refused, a hand-over shown in history; the task list
  shows the text.

**G3 — task: the whole history of a record**
- Outcome: a record's page can load older lines until there are none; a founder can log a touch
  with a past date and a kind; an edit to a field is a history line saying what changed, without
  the old or new address.
- Where: control room (`helpers/crmRecords.tsx`, the record pages).
- Proof: a spec with 150 invented lines reaches all 150 in order; a back-dated touch sorts by its
  own date and updates "last touch" only if newer.

**G4 — task: the task list by owner, with overdue set apart**
- Outcome: Tasks can show one founder's or both; overdue, today and later are separate groups; a
  task can stand alone with no record.
- Where: control room (`helpers/crmRecords.tsx`, `pages/tasks.tsx`, the migration for a task with no record).
- Proof: specs with invented follow-ups for each founder and each group.

**G5 — task: a deal's close date, its loss, and its way back**
- Outcome: a deal has an expected close date; moving to lost asks for a reason; lost and won deals
  have their own list; a lost deal can be reopened by a founder.
- Where: control room (the migration, `helpers/crmTapRules.tsx`, `pages/pipeline.tsx`).
- Proof: specs: lost needs a reason; reopen returns the deal to its last open stage and is in history.

**G6 — task: saved views**
- Outcome: a founder can save a filter on People, Organizations or Pipeline under a name (kind,
  mail state, owner, last touch, organization) and open it again. Views are per founder.
- Where: control room (a new table, the list screens).
- Proof: specs: a saved view returns the same rows as the filter; one founder's views are not shown to the other.

**G7 — task: one search across the CRM, with paging**
- Outcome: one box finds people, organizations, deals and notes; every list can load its next page
  and be sorted by name or last touch.
- Where: control room (`helpers/crmRead.tsx`, `helpers/crmRecords.tsx`, the shell).
- Proof: specs: "example" finds an invented person, organization, deal and note; a list of 120
  reaches all 120; a search pattern character is treated as text.

**G8a — task: drop a Substack file**
- Outcome: as design ticket 5, with Circle removed: a founders-only upload reads the export, adds
  held people, marks mail-off rows do-not-mail (F3), lists people who left, and keeps only the
  file's hash. No row from a file can be `can_mail`.
- Where: control room.
- Proof: specs with invented files: a good file, an unknown header (refused), a much smaller file
  (asks first), the same file twice (no change). A founder checks one real export's column names first.

**G8b — task: Office 365 meetings and mail as touches, dates and people only**
- Outcome: as design ticket 8, for the Foundation's Office 365 only: a touch for people already in
  the CRM, holding the date, direction and provider id. No subject, title or body is read or kept.
- Where: control room. Waits on the branch that holds the founders' consent.
- Proof: a spec shows an address not in the CRM writes nothing; no column holds a subject or title;
  the consent screen lists only the scopes named.

**G9 — task: find possible duplicates and show them**
- Outcome: after an add or an import, two people with the same full name and different addresses
  become a row in `person_matches`. A Duplicates section shows each pair side by side with Same
  person and Different; a merged person's page offers Undo merge.
- Where: control room (`helpers/crmAct.tsx`, a new section on Held or its own page).
- Proof: specs: two invented "Lee Park" rows make one pair; Different is not asked again; the taps
  that exist today are reachable from a screen.

**G10 — task: bulk actions that keep the mail rule**
- Outcome: a founder can select rows and set a follow-up, add a kind, set an owner, or approve
  several suggestions of the same kind. Confirm name, Registered and do-not-mail stay one person at
  a time unless the founders decide otherwise. Each row is its own tap in the record.
- Where: control room (the list screens, the tap door).
- Proof: specs: a bulk follow-up on 20 invented people writes 20 history lines; a bulk request that
  includes confirm-name is refused.

**G11 — task: reports a founder can take away**
- Outcome: a Reports page shows, by month: people added and by source, held by reason, touches by
  founder, pipeline by stage and stream, and gifts. Each can be downloaded as a file of counts.
  A list of people can be downloaded only by a signed-in founder, and the download is recorded.
- Where: control room (a new page and endpoints behind the CRM gate).
- Proof: specs with invented data check each figure; a preview link gets nothing; the download is
  in the record of taps.

**G12 — task: export and erase a person**
- Outcome: as design ticket 9: Export gives one file for a person; Erase, after a confirm sheet,
  removes them as the design describes, including notes on their organizations and deals that name
  them, and stops a later add or import of the address.
- Where: control room.
- Proof: a spec erases an invented person, adds the address again and finds no new mailable row;
  the record of taps has the tap and no name.

## The order to build

Each step leaves the CRM safe to use with what came before.

1. **Before any real person is loaded:** F1 (preview link), F2 (suggestion acts on the record
   shown), F8 (one set of tables), F14 (no addresses in source), F19 (prove the migration).
2. **Make the rule whole:** F3 (unsubscribe), F9 (what registered means), F4 (view tested against
   the function), F12 (check at the tap).
3. **Fill it by hand:** G1 (add and edit). This is the first point at which a founder can use the CRM.
4. **Make it trustworthy to work in:** F5 (database specs), F6 (approve all-or-nothing), F7 (merge
   reads through), F15, F16.
5. **Privacy before volume:** G12 (export and erase).
6. **Fill it in bulk:** G8a (Substack file), then G9 (duplicates), F13 (sources).
7. **Let agents do the work:** F10 (the door for suggestions), F11 (count and list).
8. **Daily use:** G2 (follow-ups), G4 (task list), G3 (history), G5 (pipeline).
9. **Finding things:** G7 (search and paging), F18 (kinds), then G6 (saved views).
10. **Office 365:** G8b, when the consent branch has merged.
11. **Scale and insight:** G10 (bulk actions), G11 (reporting), F17 (currencies).
