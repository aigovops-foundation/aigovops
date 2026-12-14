# Control room CRM: engineering design

Status: design only. Nothing here is built, no person has been imported, and every example person
is invented. Ticket: aigovops-foundation/aigovops#96.

A CRM for the two founders inside the control room (https://aigovops.floot.app, a Floot app whose
source is copied for review to `mirror/founders-control-room` in Omni-Rapp-June-2026). Phone first:
every action is one large button, and a note can be spoken. Five screens are drawn (People, Person,
Today, Held, Pipeline). This document gives them their tables, their one rule about mail, the way
each source is read, the privacy rules, and the tickets to build it.

What was checked and what was not:

- Vendor facts were read from each vendor's own documentation on 14 Dec 2026 and are linked where
  used. Where a fact comes from somewhere else, or could not be confirmed, the text says so.
- The control room's code was read from the mirror branch (Floot version of 29 Nov 2026). Its
  `give-page` and `meetings-and-mail` branches and the Sales Dashboard live only in Floot and were
  **not** read. What this design assumes about them is listed in [What must merge first](#what-must-merge-first).
- The SQL below was loaded into an empty Postgres 16.2, twice, with no errors, and the view
  `crm_mail_state` was compared with the JavaScript rule on 19 invented people. See
  [How the SQL was checked](#how-the-sql-was-checked).

## Decisions for a founder

Each row is an open question. Nothing is built on a row until a founder picks. "Recommended" is
the engineering recommendation, not a decision.

| # | Question | Options | Recommended |
|---|---|---|---|
| 1 | Does a name the person typed themselves when registering in Circle count as confirmed? | (a) Yes, if it passes the name test: confirmed by `self:circle`, no tap. (b) No: every name waits for a founder's Confirm tap. | **(a)**. With (b) nobody can be mailed until a founder has tapped once per person, several thousand taps, and there is no "all". Under (a) a tap is needed only where the registered name fails the test and another source suggests a better one. |
| 2 | What does "fully registered" mean? | (a) Circle says the member completed profile setup (`profile_confirmed_at` is set; Circle calls this `active`). (b) That, plus something more (a paid plan, a signed pledge, a tag a founder adds). | **(a)**. It is the one registration fact Circle's API states plainly. If the founders mean more, name the extra fact and it becomes one more line of the rule. |
| 3 | Where do imports run? | (a) Floot scheduled jobs inside the app. (b) A GitHub Action that posts to an ingest endpoint. | **(a)**. See [Where imports run](#where-imports-run). |
| 4 | Does the CRM take over the Sales Dashboard's deals table or read it? | (a) Take over: deals live in the control room; the dashboard is retired or reads totals only. (b) Read: deals stay in the dashboard. | **(a)**. The dashboard has no sign-in, and a deal with a person on it is personal data. See [The Sales Dashboard](#the-sales-dashboard). |
| 5 | Is the amount of a gift kept, or only that a gift was made? | (a) Amount and currency. (b) Only "gave", with the date. | **(a)**. A founder thanking a donor needs it, and Stripe holds the same figure anyway. No card data is ever read. |
| 6 | Is the subject of a mail or the title of a meeting kept? | (a) No: date, kind, direction and who. (b) Yes, subject and title too. | **(a)**. Subjects and titles often say why two people are talking. The history row reads "Mail sent" or "Meeting", with the date. |
| 7 | When the unsubscribe list is old, may a draft still be started? | (a) Yes, with the age shown in amber on the Person screen and on the Yes sheet. (b) No: the button is off until the list is read again. | **(b)** for Substack older than 14 days. Unknown is never green, and one file drop turns the button back on. |
| 8 | A person is on the previous Substack file and missing from a newer full one. What are they? | (a) Unsubscribed, permanently. (b) Unknown: shown on Held as "left the list", for a founder's tap. | **(b)**. Do-not-mail cannot be undone, so a file that was filtered by mistake must not be able to set it. |
| 9 | How long is a person kept who was never registered and never touched? | 12, 24 or 36 months after last seen in any source. | **24 months**, then erased by the monthly sweep. Ask counsel (see [Privacy](#privacy)). |
| 10 | Luma: pay for Luma Plus (API), or drop a guest file per event? | (a) Luma Plus and a calendar API key. (b) A founder exports each event's guests and drops the file. | **(b)** to start. It costs nothing and events are few. Move to (a) if file drops are skipped. |
| 11 | Who answers a person who asks to see or erase their record, and within how long? | Bob, Ken, or either. 30 days is the common legal limit. | **Either founder, within 30 days**, from the Person screen's Export and Erase buttons. |
| 12 | May the app connect to the founders' mailboxes and calendars at all? | (a) Yes, metadata only. (b) No: touches from mail and meetings are logged by tap. | **(a)**, after the `meetings-and-mail` branch merges, and only if that branch already holds the consent. Google's mail scope has a review cost: see [Sources](#sources). |

## What changes from the draft tables

| Draft | Design | Why |
|---|---|---|
| `people.email`, unique | `person_emails`, one row per address, one marked primary | A person has more than one address across sources. The address is the automatic match, so every address must be unique, not only the first. |
| `person_identities`: one row per source | One row per (source, external id); several per person and source | Stripe makes a new customer for each guest checkout and Luma a new guest for each event. |
| A name suggested by another source | New table `name_suggestions` | The suggestion is never on the person, so no code path can mail on it by mistake. |
| `do_not_mail`, kept "so no import adds the person again" | Kept on `people`, made permanent by a trigger, plus `mail_suppressions` (a keyed hash of the address) | The row is kept. The hash is what still stops a re-import after a person asks to be erased. |
| `touches` only ever added | Insert-only by trigger, as `action_log` is. One exception: the touches of an erased person can be removed. | An insert-only table that could never honour an erasure request would be a problem the first time one arrives. |
| `touches.summary` | Kept, 500 characters, written only for founder notes and logged touches | Imports write no free text. |
| `deals` copies the Sales Dashboard's stage and stream values | `deal_stages` and `deal_streams` hold the values as rows | The dashboard could not be read from here, so its values are not guessed. They are filled in when the table moves. |
| `import_runs` | Adds `status`, `started_by`, `skipped`, `file_sha256`, `note` | A failed or refused read must not look like a read, and a dropped file must be traceable without keeping the file. |
| (none) | `person_merges`, `person_matches`, `people.merged_into_id`, `people.erased_at` | Merging, undoing a merge, and erasing. |
| `owner`, `by` | `owner` is `bob` or `ken`. `*_by` is that key for a tap, or `import:<source>` or `self:<source>` | Bob has two sign-ins, so a sign-in is not a founder. `users.founder_key` maps one to the other. |

## Tables

Postgres, snake_case, in the control room's own database. Money is in minor units (cents). The
whole block is safe to run twice, as the control room's migration runs on every merge.

```sql
-- Control room CRM tables. Postgres 14 or later. Every statement is safe to run twice, as the
-- control room's migration requires.

CREATE TABLE IF NOT EXISTS organizations (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL CHECK (btrim(name) <> ''),
  domain      text CHECK (domain = lower(btrim(domain)) AND domain <> ''),
  kind        text CHECK (kind IN ('donor', 'sponsor', 'regulator', 'research', 'vendor', 'press', 'other')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS organizations_domain_key ON organizations (domain) WHERE domain IS NOT NULL;

-- One row per person. The name on this row is the only name the mail rule reads.
CREATE TABLE IF NOT EXISTS people (
  id                  bigserial PRIMARY KEY,
  first_name          text,
  last_name           text,
  name_confirmed_at   timestamptz,
  name_confirmed_by   text,
  organization_id     bigint REFERENCES organizations (id) ON DELETE SET NULL,
  title               text,
  kinds               text[] NOT NULL DEFAULT '{}',
  owner               text CHECK (owner IN ('bob', 'ken')),
  registered_at       timestamptz,
  registered_source   text,
  do_not_mail         boolean NOT NULL DEFAULT false,
  do_not_mail_reason  text CHECK (do_not_mail_reason IN ('unsubscribed', 'asked', 'bounced', 'complaint', 'founder')),
  do_not_mail_at      timestamptz,
  last_touch_at       timestamptz,
  merged_into_id      bigint REFERENCES people (id),
  erased_at           timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT people_kinds_check CHECK (kinds <@ ARRAY['donor', 'sponsor', 'speaker', 'regulator', 'researcher', 'member', 'subscriber', 'volunteer']::text[]),
  CONSTRAINT people_name_confirmed_check CHECK ((name_confirmed_at IS NULL) = (name_confirmed_by IS NULL)),
  CONSTRAINT people_do_not_mail_check CHECK (NOT do_not_mail OR (do_not_mail_reason IS NOT NULL AND do_not_mail_at IS NOT NULL)),
  CONSTRAINT people_not_merged_into_self CHECK (merged_into_id <> id)
);
CREATE INDEX IF NOT EXISTS people_organization_idx ON people (organization_id);
CREATE INDEX IF NOT EXISTS people_merged_into_idx ON people (merged_into_id) WHERE merged_into_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS people_kinds_idx ON people USING gin (kinds);

-- Do-not-mail is permanent, and a changed name is no longer a confirmed name.
CREATE OR REPLACE FUNCTION people_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD.do_not_mail AND NOT NEW.do_not_mail THEN
    RAISE EXCEPTION 'do_not_mail is permanent: it is never switched back off';
  END IF;
  IF OLD.erased_at IS NOT NULL AND NEW.erased_at IS NULL THEN
    RAISE EXCEPTION 'an erased person stays erased';
  END IF;
  IF (NEW.first_name IS DISTINCT FROM OLD.first_name OR NEW.last_name IS DISTINCT FROM OLD.last_name)
     AND NEW.name_confirmed_at IS NOT DISTINCT FROM OLD.name_confirmed_at THEN
    NEW.name_confirmed_at := NULL;
    NEW.name_confirmed_by := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS people_guard ON people;
CREATE TRIGGER people_guard BEFORE UPDATE ON people FOR EACH ROW EXECUTE FUNCTION people_guard();

-- Every address a person is known by. An address belongs to one person only; this is the
-- automatic match. Stored lower case.
CREATE TABLE IF NOT EXISTS person_emails (
  email       text PRIMARY KEY CHECK (email = lower(btrim(email)) AND email LIKE '%_@_%'),
  person_id   bigint NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  is_primary  boolean NOT NULL DEFAULT false,
  source      text NOT NULL,
  added_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS person_emails_one_primary ON person_emails (person_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS person_emails_person_idx ON person_emails (person_id);

-- How each source knows a person. A source can know one person under several ids
-- (Stripe makes a customer per guest checkout; Luma makes a guest per event).
CREATE TABLE IF NOT EXISTS person_identities (
  source         text NOT NULL CHECK (source IN ('circle', 'substack', 'stripe', 'luma', 'google', 'microsoft', 'manual')),
  external_id    text NOT NULL CHECK (external_id <> ''),
  person_id      bigint NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  first_seen_at  timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz NOT NULL DEFAULT now(),
  gone_at        timestamptz,
  PRIMARY KEY (source, external_id)
);
CREATE INDEX IF NOT EXISTS person_identities_person_idx ON person_identities (person_id);

-- A name a source gives that is not the name on the person. It waits here for a founder's tap
-- (Confirm name / Not them) and is never read by the mail rule.
CREATE TABLE IF NOT EXISTS name_suggestions (
  id            bigserial PRIMARY KEY,
  person_id     bigint NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  source        text NOT NULL,
  first_name    text,
  last_name     text,
  suggested_at  timestamptz NOT NULL DEFAULT now(),
  decision      text CHECK (decision IN ('confirmed', 'not_them')),
  decided_at    timestamptz,
  decided_by    text,
  CONSTRAINT name_suggestions_decided_check CHECK ((decision IS NULL) = (decided_at IS NULL) AND (decision IS NULL) = (decided_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS name_suggestions_once ON name_suggestions (person_id, source, coalesce(first_name, ''), coalesce(last_name, ''));

-- Addresses that must never be mailed or added again, kept as a keyed hash so the list outlives
-- an erased row without holding the address. Rows are only ever added.
CREATE TABLE IF NOT EXISTS mail_suppressions (
  email_hmac  text PRIMARY KEY CHECK (email_hmac ~ '^[0-9a-f]{64}$'),
  reason      text NOT NULL CHECK (reason IN ('unsubscribed', 'asked', 'bounced', 'complaint', 'founder', 'erased')),
  source      text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);

-- Every contact with a person. Rows are only ever added, like action_log. The one removal the
-- database allows is the touches of a person who has been erased.
CREATE TABLE IF NOT EXISTS touches (
  id            bigserial PRIMARY KEY,
  person_id     bigint NOT NULL REFERENCES people (id),
  kind          text NOT NULL CHECK (kind IN ('mail', 'meeting', 'call', 'event', 'gift', 'note', 'joined')),
  at            timestamptz NOT NULL,
  direction     text CHECK (direction IN ('in', 'out')),
  summary       text CHECK (char_length(summary) <= 500),
  amount_minor  bigint CHECK (amount_minor >= 0),
  currency      text CHECK (currency ~ '^[a-z]{3}$'),
  source        text NOT NULL CHECK (source IN ('circle', 'substack', 'stripe', 'luma', 'google', 'microsoft', 'manual')),
  source_ref    text,
  by            text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT touches_amount_check CHECK ((amount_minor IS NULL) = (currency IS NULL) AND (amount_minor IS NULL OR kind = 'gift'))
);
CREATE UNIQUE INDEX IF NOT EXISTS touches_source_ref_key ON touches (source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS touches_person_at_idx ON touches (person_id, at DESC);

CREATE OR REPLACE FUNCTION touches_are_insert_only() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM people WHERE id = OLD.person_id AND erased_at IS NOT NULL) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'touches is insert-only: rows are never changed, and removed only when the person is erased';
END $fn$;
DROP TRIGGER IF EXISTS touches_no_change ON touches;
CREATE TRIGGER touches_no_change BEFORE UPDATE OR DELETE ON touches FOR EACH ROW EXECUTE FUNCTION touches_are_insert_only();
DROP TRIGGER IF EXISTS touches_no_truncate ON touches;
CREATE TRIGGER touches_no_truncate BEFORE TRUNCATE ON touches FOR EACH STATEMENT EXECUTE FUNCTION touches_are_insert_only();

CREATE OR REPLACE FUNCTION touches_set_last_touch() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  UPDATE people SET last_touch_at = NEW.at
   WHERE id = NEW.person_id AND (last_touch_at IS NULL OR last_touch_at < NEW.at);
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS touches_set_last_touch ON touches;
CREATE TRIGGER touches_set_last_touch AFTER INSERT ON touches FOR EACH ROW EXECUTE FUNCTION touches_set_last_touch();

CREATE TABLE IF NOT EXISTS follow_ups (
  id             bigserial PRIMARY KEY,
  person_id      bigint NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  due_on         date NOT NULL,
  what           text NOT NULL CHECK (char_length(what) BETWEEN 1 AND 500),
  owner          text NOT NULL CHECK (owner IN ('bob', 'ken')),
  done_at        timestamptz,
  snoozed_until  date,
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     text NOT NULL
);
CREATE INDEX IF NOT EXISTS follow_ups_open_idx ON follow_ups (owner, due_on) WHERE done_at IS NULL;

-- Deals. The stage and stream lists are rows, not a fixed list in a constraint, so they can be
-- filled from the Sales Dashboard's own values when the table moves here.
CREATE TABLE IF NOT EXISTS deal_stages (
  stage     text PRIMARY KEY,
  position  integer NOT NULL UNIQUE,
  is_open   boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS deal_streams (
  stream  text PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS deals (
  id               bigserial PRIMARY KEY,
  name             text NOT NULL CHECK (btrim(name) <> ''),
  stage            text NOT NULL REFERENCES deal_stages (stage) ON UPDATE CASCADE,
  stream           text NOT NULL REFERENCES deal_streams (stream) ON UPDATE CASCADE,
  owner            text NOT NULL CHECK (owner IN ('bob', 'ken')),
  amount_minor     bigint CHECK (amount_minor >= 0),
  currency         text CHECK (currency ~ '^[a-z]{3}$'),
  organization_id  bigint REFERENCES organizations (id) ON DELETE SET NULL,
  person_id        bigint REFERENCES people (id) ON DELETE SET NULL,
  stage_moved_at   timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deals_stage_idx ON deals (stage);
CREATE INDEX IF NOT EXISTS deals_person_idx ON deals (person_id);

-- One row per read of a source. Counts only: no names or addresses, so the row can be kept.
CREATE TABLE IF NOT EXISTS import_runs (
  id           bigserial PRIMARY KEY,
  source       text NOT NULL CHECK (source IN ('circle', 'substack', 'stripe', 'luma', 'google', 'microsoft')),
  started_by   text NOT NULL,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  status       text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'partial', 'failed', 'refused')),
  file_sha256  text CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  read         integer NOT NULL DEFAULT 0 CHECK (read >= 0),
  added        integer NOT NULL DEFAULT 0 CHECK (added >= 0),
  updated      integer NOT NULL DEFAULT 0 CHECK (updated >= 0),
  held         integer NOT NULL DEFAULT 0 CHECK (held >= 0),
  skipped      integer NOT NULL DEFAULT 0 CHECK (skipped >= 0),
  errors       integer NOT NULL DEFAULT 0 CHECK (errors >= 0),
  note         text CHECK (char_length(note) <= 500)
);
CREATE INDEX IF NOT EXISTS import_runs_source_idx ON import_runs (source, started_at DESC);

-- Two rows a founder has looked at together: the same person (merged) or not (never asked again).
CREATE TABLE IF NOT EXISTS person_matches (
  id           bigserial PRIMARY KEY,
  person_a     bigint NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  person_b     bigint NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  reason       text NOT NULL,
  found_at     timestamptz NOT NULL DEFAULT now(),
  decision     text CHECK (decision IN ('same', 'different')),
  decided_at   timestamptz,
  decided_by   text,
  CONSTRAINT person_matches_order CHECK (person_a < person_b),
  CONSTRAINT person_matches_pair_key UNIQUE (person_a, person_b)
);

-- Every merge, with what is needed to undo it. A merge moves nothing: it only points the merged
-- row at the kept row (people.merged_into_id). Undo clears that pointer.
CREATE TABLE IF NOT EXISTS person_merges (
  id                bigserial PRIMARY KEY,
  kept_person_id    bigint NOT NULL REFERENCES people (id),
  merged_person_id  bigint NOT NULL REFERENCES people (id),
  repointed_ids     bigint[] NOT NULL DEFAULT '{}',
  merged_at         timestamptz NOT NULL DEFAULT now(),
  merged_by         text NOT NULL,
  undone_at         timestamptz,
  undone_by         text,
  CONSTRAINT person_merges_distinct CHECK (kept_person_id <> merged_person_id),
  CONSTRAINT person_merges_undone_check CHECK ((undone_at IS NULL) = (undone_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS person_merges_one_live ON person_merges (merged_person_id) WHERE undone_at IS NULL;

-- The name test of the mail rule. Keep in step with nameProblem() in scripts/crm-mail-rule.mjs.
CREATE OR REPLACE FUNCTION crm_name_problem(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE
    WHEN n IS NULL OR n = '' THEN 'missing'
    WHEN n ~ '[0-9@]' THEN 'not_a_name'
    WHEN n ~ '^(\S\.\s*)+$' THEN 'initial'
    WHEN letters = '' THEN 'not_a_name'
    WHEN char_length(letters) = 1 AND ascii(letters) < 11904 THEN 'initial'
    ELSE NULL
  END
  FROM (SELECT m.n, regexp_replace(m.n, '[\s.,''’-]', '', 'g') AS letters
          FROM (SELECT btrim(normalize(value, NFC), E' \t\n\r\f\u000B\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF') AS n) m) s
$fn$;

-- One row per person a founder sees (merged rows folded into the row that was kept, erased rows
-- left out), with the mail rule applied. Keep in step with mailState() in scripts/crm-mail-rule.mjs.
CREATE OR REPLACE VIEW crm_mail_state AS
WITH folded AS (
  SELECT coalesce(p.merged_into_id, p.id) AS person_id,
         bool_or(p.do_not_mail) AS do_not_mail,
         min(p.do_not_mail_at) FILTER (WHERE p.do_not_mail) AS do_not_mail_at,
         (array_agg(p.do_not_mail_reason ORDER BY p.do_not_mail_at) FILTER (WHERE p.do_not_mail))[1] AS do_not_mail_reason,
         min(p.registered_at) AS registered_at,
         max(p.last_touch_at) AS last_touch_at
    FROM people p
   GROUP BY 1
), checked AS (
  SELECT k.id AS person_id, k.first_name, k.last_name, k.name_confirmed_at, e.email,
         f.registered_at, f.do_not_mail, f.do_not_mail_reason, f.do_not_mail_at, f.last_touch_at,
         crm_name_problem(k.first_name) AS first_problem,
         crm_name_problem(k.last_name) AS last_problem
    FROM people k
    JOIN folded f ON f.person_id = k.id
    LEFT JOIN person_emails e ON e.person_id = k.id AND e.is_primary
   WHERE k.merged_into_id IS NULL AND k.erased_at IS NULL
)
SELECT c.person_id, c.email, c.first_name, c.last_name, c.name_confirmed_at, c.registered_at,
       c.do_not_mail, c.do_not_mail_reason, c.last_touch_at,
       CASE WHEN c.do_not_mail THEN 'do_not_mail'
            WHEN r.reasons = '{}' THEN 'can_mail'
            ELSE 'held' END AS state,
       CASE WHEN c.do_not_mail THEN ARRAY[c.do_not_mail_reason] ELSE r.reasons END AS reasons
  FROM checked c
 CROSS JOIN LATERAL (
   SELECT array_remove(ARRAY[
     CASE WHEN c.email IS NULL THEN 'no_email' END,
     CASE c.first_problem WHEN 'missing' THEN 'no_first_name' WHEN 'initial' THEN 'first_name_is_initial' WHEN 'not_a_name' THEN 'first_name_is_not_a_name' END,
     CASE c.last_problem WHEN 'missing' THEN 'no_last_name' WHEN 'initial' THEN 'last_name_is_initial' WHEN 'not_a_name' THEN 'last_name_is_not_a_name' END,
     CASE WHEN c.first_problem IS NULL AND c.last_problem IS NULL
               AND (c.name_confirmed_at IS NULL OR c.name_confirmed_at > now()) THEN 'name_not_confirmed' END,
     CASE WHEN c.registered_at IS NULL OR c.registered_at > now() THEN 'not_registered' END
   ], NULL) AS reasons
 ) r;

-- When each source was last read in full, for "last read" on the Held screen. No row, or an old
-- one, is shown as not known; it is never shown as up to date.
CREATE OR REPLACE VIEW crm_source_last_read AS
SELECT DISTINCT ON (source) source, finished_at AS last_read_at, id AS import_run_id
  FROM import_runs
 WHERE status = 'ok'
 ORDER BY source, finished_at DESC;

-- Two small additions to tables the control room already has. They do nothing on a database
-- that does not have those tables.
ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS founder_key text CHECK (founder_key IN ('bob', 'ken'));
ALTER TABLE IF EXISTS action_log ADD COLUMN IF NOT EXISTS subject text;
```

### How the SQL was checked

The block above was cut from this file and run as one script against a new, empty database on
PostgreSQL 16.2 (the `pgserver` package, which ships the real server binaries), twice in a row.
Both runs finished with no error and left 14 tables and 2 views. Then, with invented rows:

- `crm_mail_state` gave the same state and the same reasons as `mailState()` for 19 people,
  including each case in `test/crm-mail-rule.test.mjs`.
- Switching `do_not_mail` back off was refused. Changing, deleting or truncating `touches` was
  refused. Deleting the touches of an erased person was allowed.
- Changing a confirmed name cleared `name_confirmed_at`. Adding a touch set `last_touch_at`.
- A merged row was folded into the row that was kept.

Not checked: the script against Floot's Postgres version, and against a database that already has
the control room's `users` and `action_log` (the last two statements). The build ticket does both.

## The mail rule

Mail goes only to a person with a confirmed first and last name who is fully registered. Everyone
else is held and is not written to, not even to ask them to register.

`can mail` = an address, and a first name, and a last name, and the name is confirmed, and
registered, and not do-not-mail.

The rule is one pure function, `mailState(person)` in
[scripts/crm-mail-rule.mjs](../scripts/crm-mail-rule.mjs), tested in
[test/crm-mail-rule.test.mjs](../test/crm-mail-rule.test.mjs). The control room keeps a copy beside
its own spec file, and the view `crm_mail_state` says the same thing in SQL for lists and counts.
All three change together.

| State | Shown as | When |
|---|---|---|
| `can_mail` | Can mail | every line holds |
| `held` | Held, with each reason | one or more lines fail |
| `do_not_mail` | Do not mail, with the reason | unsubscribed, asked, bounced, complaint, or erased. Permanent. |

Held reasons: `no_email`, `no_first_name`, `first_name_is_initial`, `first_name_is_not_a_name`,
the same three for the last name, `name_not_confirmed`, `not_registered`.

The name test:

- Empty or missing is no name.
- An initial is not a name: one letter, with or without a full stop ("R", "R."), or dotted
  initials ("J.R.", "J. R.").
- One character is a name when it is in a script that writes whole names that way (Chinese,
  Japanese, Korean; code point U+2E80 and above). Two-letter names ("Li", "Bo") are names.
- A digit or an @ in the field is not a name (an address pasted into the name box is common).

Three properties the tests hold in place:

1. A suggested name cannot make anyone mailable. It is in `name_suggestions`, which the rule never reads.
2. Unknown is not green. A missing, unreadable or future date fails its line, and a `do_not_mail`
   that is anything but a plain `false` is treated as do-not-mail.
3. Do-not-mail wins over everything, and the database refuses to switch it off.

Every mail path calls the rule at the moment of the tap, not from a cached list: when the draft is
started, and again when a founder taps Yes. A draft for a person who is no longer `can_mail` is
refused, and the row says why. A tap still never sends: a draft waits for a Yes.

## Sources

| Source | The real way in | Credential | Limits | Gives | Does not give |
|---|---|---|---|---|---|
| Circle | Admin API v2, `GET /api/admin/v2/community_members`, paged, 100 a page, `status=all` | An Admin V2 token made by a community admin (Settings, Developers, API tokens) | A monthly allowance by plan: 1,000 requests on Professional, 5,000 on Business, 30,000 on Scale; beyond it each request is billed. 2,000 requests per 5 minutes per IP. | Members, their names and address, and whether profile setup is complete | A change feed. Each read is a full read. |
| Substack | **No API for subscribers. A founder drops a file.** The Subscribers page exports a CSV; Settings, Exports makes a zip that includes the list. | None. A founder's own sign-in to Substack, outside the app. | By hand. | Addresses, subscription dates, plan | **Names.** Substack's help page says an export with subscriber names is not possible. |
| Stripe | Webhook to the app for new gifts, plus a daily read of the last 3 days to catch a missed one | A webhook signing secret, and a restricted key that can only read the payment objects the Give page makes | 100 requests a second in live mode. Far above need. | Gift date, amount, currency, the giver's address, the name on the payment | Whether that name is the person's own. It is a suggestion. |
| Luma | With Luma Plus: `GET /v1/events/guests/list` per event, or the `guest.registered` webhook. Without it: **a founder exports the guest list from the event page and drops the file.** | A calendar API key (Luma Plus only), sent as `x-luma-api-key`. The key has full access to that calendar; Luma offers no read-only key. | 200 requests a minute per calendar. | Guests per event, status, registration time | Anything about people who did not register. |
| Microsoft mail and calendar | Microsoft Graph, delegated, for each founder's own mailbox: `Mail.ReadBasic`, `Calendars.ReadBasic` | The founder's own consent in the app. A refresh token per founder. | Graph throttling; small volume here. | Date, sender, recipients, attendees | With these two permissions Graph does not return a message body or attachments at all. |
| Google mail and calendar | Gmail API `gmail.metadata`; Calendar API read-only events | The founder's own consent. A refresh token per founder. | `gmail.metadata` is a **restricted** scope. See below. | Date, sender, recipients, attendees | The message body: this scope cannot read it. |

Notes, source by source.

**Circle.** Circle's reference says the `active` filter returns "members who have completed profile
setup (`profile_confirmed_at` is set)" and `inactive` returns invited members who have not. That
is the mapping for "fully registered" (decision 2): `registered_at` is the member's
`profile_confirmed_at`. The importer reads `status=all`, so people who were invited and never
finished are known and held, not missing. Cost: a full read is one request per 100 members, so
3,000 members is 30 requests. Read daily, that is about 900 a month, which fits the smallest paid
plan with little room; the job reads the plan's allowance from a setting and drops to twice a week
when a daily read would pass 80% of it. Not confirmed from the reference: that each member record
carries `profile_confirmed_at` as a field. If it does not, the importer reads `active` and
`inactive` as two lists and uses the first time it saw the member in `active`. A member who is
gone from Circle keeps their row; `person_identities.gone_at` is set and Held says "left Circle".
Circle workflows can post to a webhook on some plans (from a third party's guide, not confirmed in
Circle's own pages); it is not needed for this design.

**Substack.** Because the file carries no names, a person known only from Substack is always held:
no name, and not registered. They become mailable only by registering in Circle. Unsubscribes: the
zip's list is reported (by third parties, not by Substack's help pages) to mark a reader who turned
email off in an `email_disabled` column, alongside `email`, `active_subscription`, `expiry`,
`plan`, `created_at` and `first_payment_at`. The importer therefore reads the header first and
refuses a file whose columns it does not know, writing `refused` to `import_runs`, so a changed
export format cannot be read wrongly. A row marked email-off becomes do-not-mail, reason
`unsubscribed`. A person on the last file and missing from this one goes to Held as "left the
list" (decision 8). A file with more than 10% fewer rows than the last is refused until a founder
confirms it on the upload sheet. Substack's own API terms cover public profile data only, so
nothing here uses it.

**Stripe.** The Give page is on the `give-page` branch, which was not read; whether it uses
Checkout, a Payment Link or Payment Intents decides which event to listen for
(`checkout.session.completed` or `payment_intent.succeeded`) and the build ticket confirms it.
The webhook is verified with Stripe's signature and the event id is the touch's `source_ref`, so a
replayed event adds nothing. Use a restricted key with read permission on only those objects,
never the account's secret key. A refund is a second touch, never a change to the first.

**Luma.** Guests arrive as touches of kind `event` on people matched by address; a guest with a
new address becomes a held person. Luma's key cannot be narrowed to read-only, which is one more
reason to begin with the file (decision 10).

**Mail and calendar.** Only touches for people already in the CRM are written: the job looks up
each address in `person_emails` and drops everything else unread. A mailbox never creates a
person. Stored per touch: date, kind (`mail` or `meeting`), direction, the person, the provider's
message or event id. Not stored: subject, title, body, attachments, location, other recipients.
Google classes `gmail.metadata` as restricted. Google's help says verification is not needed for
an app with fewer than 100 users, and that an Internal app is limited to its own Workspace
organisation, where an administrator may still have to allow the restricted service. One of the
founders' sign-ins is a personal Google account, which an Internal app cannot serve; an External
app left in testing shows an "unverified app" screen. Whether to accept that screen or to leave
Google mail out and log those touches by tap is part of decision 12. The Microsoft side has no
such step, but the app registration and any mailbox access policy are the tenant's own and are
checked in the build ticket.

Sources read: [Circle community members](https://api.circle.so/apis/admin-api/admin-api-v2/community-members),
[Circle usage and limits](https://api.circle.so/apis/admin-api/usage-and-limits),
[Substack: export my email list](https://support.substack.com/hc/en-us/articles/6314498343700-How-do-I-export-my-email-list-on-Substack),
[Substack API terms](https://substack.com/api-tos),
[Stripe rate limits](https://docs.stripe.com/rate-limits),
[Stripe restricted keys](https://docs.stripe.com/keys/restricted-api-keys),
[Luma: getting started](https://docs.luma.com/reference/getting-started-with-your-api),
[Luma: list guests](https://docs.luma.com/reference/get_v1-events-guests-list),
[Luma rate limits](https://docs.luma.com/reference/rate-limits),
[Microsoft Graph permissions](https://learn.microsoft.com/en-us/graph/permissions-reference),
[Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes),
[Google: restricted scopes](https://support.google.com/cloud/answer/13464325),
[Google: when verification is not needed](https://support.google.com/cloud/answer/13464323),
[Floot scheduled jobs](https://floot.com/docs/integrations/jobs),
[Floot backend runtime](https://floot.com/docs/platform/backend-runtime).

## Matching

**One automatic rule.** Two records are the same person when they have the same address, compared
lower case with spaces trimmed, or the same (source, external id). Nothing else merges by itself.
No fuzzy name match, and no rewriting of addresses (dots or `+tags` are left as typed).

How an import handles one record:

1. If a keyed hash of its address is in `mail_suppressions` with reason `erased`, skip it and count it as `skipped`.
2. Find the person by (source, external id), then by address. If neither finds one, add a person
   with no confirmed name, an address and an identity. That person is held.
3. If the source is the registering source (Circle) and the person has no name yet, write the name
   to the person. Under decision 1(a) it is confirmed by `self:circle` when it passes the name test.
4. In every other case a name that differs from the person's goes to `name_suggestions`. The person's name is not touched.
5. Registration only ever moves forward: `registered_at` is set once and never cleared by an import.
6. Do-not-mail only ever switches on.

**When two sources disagree on a name.** The name on the person stays. The other name is a
suggestion, shown on Held under "ready to fix" when the person's own name fails the test and on the
Person screen otherwise. Confirm name copies it to the person and stamps `name_confirmed_at` and
`name_confirmed_by` with the founder. Not them marks the suggestion `not_them`; the same suggestion
from the same source is never shown again. If the person later changes their name in Circle, the
new name is a suggestion too: a confirmed name is changed only by a founder's tap.

**Possible duplicates.** Two people with different addresses and the same full name, or a Stripe
payer whose name matches a member, are listed in `person_matches` for a founder: Same person or
Different. Different is remembered so the pair is not asked again.

**A merge moves nothing.** Same person sets `merged_into_id` on one row, pointing at the row that
is kept, and writes a `person_merges` row. Addresses, identities, touches, follow-ups and deals
stay on the rows they were written to; the screens read through the pointer. If the merged row had
rows merged into it, they are pointed at the kept row and their ids are saved in
`repointed_ids`. For the merged pair the rule reads: the kept row's name and address,
registered if either row is, do-not-mail if either row is.

**Undo.** Undo merge clears `merged_into_id`, points the `repointed_ids` back, and stamps
`undone_at`. Because nothing was moved or overwritten, both rows are exactly as they were. Touches
added after the merge went to the kept row and stay there. Both taps go through `action_log`.

## Where imports run

Recommended: **Floot scheduled jobs inside the app** (decision 3).

| | Floot scheduled job | GitHub Action posting to an ingest endpoint |
|---|---|---|
| Where the vendor keys live | Floot's environment, where the app's other secrets already are | GitHub secrets, plus a shared secret in both places for the endpoint |
| Where personal data passes | Vendor to the app's database | Vendor to a GitHub runner to the app. A second system handles every record, and a careless log line would publish it. |
| New way into the app | None | A public endpoint that accepts people |
| Run by hand | Run now, in Floot's Schedules page | Run workflow |
| Limits | Paid plan on the project owner's account; a job runs up to 15 minutes; at most every 5 minutes; 50 jobs a project | Runner minutes |
| What a founder sees when it breaks | `import_runs` on the Held screen | The same, only if the Action manages to post its failure |

The deciding reason is that the people never leave the two systems that must hold them. This trunk
is a public repository and a runner there has no business reading several thousand addresses.

How the secrets are held: each key is a Floot environment value, read by name on the server, never
in source and never sent to the page: `CIRCLE_ADMIN_TOKEN`, `STRIPE_RESTRICTED_KEY`,
`STRIPE_WEBHOOK_SECRET`, `LUMA_API_KEY` (only under decision 10(a)) and `CRM_SUPPRESSION_KEY` (the
key for the address hash). A founder enters them in Floot; no agent is given one. The mirror
copy's README lists the names the app reads, and gains these.

Rules for every import:

- One `import_runs` row per run, written at the start as `running` and closed as `ok`, `partial`,
  `failed` or `refused`. Only `ok` counts as a read for "last read".
- Safe to run twice: every write is keyed by (source, external id) or (source, source ref).
- A job that nears 15 minutes stops at a page boundary and closes as `partial`; the next run starts over.
- An import never sends anything, never switches do-not-mail off, never confirms a name except
  under decision 1(a), and never deletes.
- "Last read" turns amber when a source's newest `ok` run is older than its limit (Circle 3 days,
  Stripe 2 days, Substack 14 days, Luma 14 days after an event, mail and calendar 2 days) and says
  "never read" when there is none.
- A dropped file is read in the request, counted, and not kept. Its SHA-256 is kept so the same
  file dropped twice is recognised.

## Privacy

This is not legal advice. It says what the design does, and which questions belong to counsel.

**What is kept, and why.**

| Field | Why | Kept until |
|---|---|---|
| Name, address, organisation, title, kinds | To know who a person is and whether they may be mailed | Erased on request, or by the sweep (decision 9) |
| Source ids | To match and to stop duplicates | With the person |
| Registered date, name confirmation | The mail rule | With the person |
| Do-not-mail and its reason | To honour it permanently | Kept. After erasure only the keyed hash remains. |
| Touches: date, kind, direction, source | The history on the Person screen and "gone quiet" | With the person |
| Gift amount and currency | To thank a donor (decision 5) | With the person. Stripe remains the financial record. |
| Founder notes | A founder's memory of a conversation | With the person. A note is personal data and is included in an export. |
| Import counts, tap record | To show what was read and who tapped | Kept. They hold person ids, not names or addresses. |

Never kept: mail bodies, subjects, attachments, meeting titles, card or bank details, postal
addresses, dates of birth, anything about health, belief or politics. The note box says so.

**Export.** Export on the Person screen builds one JSON file of everything held about that person
(the person, addresses, identities, suggestions, touches, follow-ups, deals they are on) and gives
it to the founder to send. The app does not send it.

**Erase.** Erase asks first, like Merge, and cannot be undone. In one transaction it: writes the
keyed hash of each address to `mail_suppressions` with reason `erased`; sets `erased_at`; clears
the name, title and organisation; deletes the person's addresses, identities, suggestions,
follow-ups, matches and touches. The empty row stays so that ids in `action_log`, `person_merges`
and `deals` still point at something, and deals lose their person. Later imports skip the address.
Erasing here does not erase the person in Circle, Substack, Stripe or Luma: the sheet lists those,
because a founder has to do each by hand.

**Who can read what.** Founders only, the same two people and three sign-ins as the rest of the
control room. Every CRM endpoint goes through the app's existing check of who is asking; a Floot
preview link sees nothing from these tables. There is no public endpoint except the Stripe webhook,
which accepts only signed events. Agents and workers get no access to the database, and fixtures
and tests use invented people. The mirror copy never contains data.

**Other rules.**

- A spoken note is turned into text on the phone or by the app's existing note path; the audio is not kept.
- Push notices say "3 follow-ups due", never a name.
- Text inside a note or an imported field is data, never an instruction.

**Law.** Plainly in play, whatever else is true: the US CAN-SPAM Act for mail a founder sends on
the Foundation's behalf, and the terms each vendor sets on the data it hands over (Stripe's, and
Google's API Services User Data Policy, apply as contract). For counsel:

- Whether members, subscribers or donors in the EU or UK bring the GDPR and UK GDPR into play, and
  if so the lawful basis for holding a person who never registered, and the retention period (decision 9).
- Canada's anti-spam law (CASL) for Canadian recipients, which asks for consent before the first mail.
- US state privacy laws: several exempt non-profits and several do not. Which apply depends on
  where the Foundation is formed and whom it holds.
- How long gift records must be kept for tax and state charity rules, and whether erasing a donor
  here conflicts with that (the design leaves Stripe's record alone for this reason).
- Whether a privacy notice on the Foundation's sites must name this use before any import runs.

## The Sales Dashboard

Recommended: **the CRM takes over the deals table** (decision 4).

- The dashboard has no sign-in. Once a deal carries a person, it must sit behind the founders' sign-in.
- The Pipeline screen moves a stage with one tap, and a tap must be written to `action_log`. Only the control room has that record.
- Two apps writing one table of deals means two answers to "what stage is it".

How: the dashboard holds sample data today, so nothing is migrated. The build ticket copies its
stage, stream and owner values into `deal_stages` and `deal_streams` (they were not readable from
here, so they are rows and not a guessed constraint) and creates `deals` empty. The dashboard keeps
its goals and audience numbers. If it is ever published, it reads totals by stage from a
founders-only endpoint and never a person.

## What must merge first

Neither branch was readable from here. A founder or the branch's author should confirm each
assumption before the ticket that depends on it starts.

| CRM part | Waits on | Assumption to confirm |
|---|---|---|
| Tables, the rule, People, Person, Held, Today, Pipeline, taps, Circle import, Substack file, Luma file, export and erase, merge and undo | Nothing | |
| Stripe gifts as touches | `give-page` | That branch creates the Stripe objects and may already have a webhook endpoint. The CRM adds a handler to that endpoint and does not make a second one. |
| Mail and calendar touches | `meetings-and-mail` | That branch holds each founder's consent and tokens for Google and Microsoft. The CRM reads through its helper and asks for no new consent beyond the scopes above. |
| Draft a mail | `meetings-and-mail` | That branch owns drafts and the Yes sheet. The CRM button hands it a person, and the rule is checked at both taps. Until then the button is shown off, with "waits for mail". |

All three branches add to `app/static/__dev/migration.js`. The CRM migration is written as one
block of its own so the merge order does not matter.

## Build tickets

Listed, not filed. "Control room" below means the Floot project "AiGovOps control room", reviewed
through the mirror branch; a founder merges each Floot branch.

**1. task: control room CRM tables and the mail rule**
- Outcome: the SQL in this document is in the control room's migration, and `mailState` is in `app/helpers` with the cases from `test/crm-mail-rule.test.mjs` as its spec.
- Where: control room.
- Proof: the migration runs twice on a copy of the control room's database with no error; the spec passes; `crm_mail_state` agrees with `mailState` on the spec's cases; `users.founder_key` is set for the three sign-ins.
- Suggested start: `ready:ultra`. Needs decisions 1 and 2.

**2. task: CRM taps go through the one door**
- Outcome: confirm name, not them, log a touch, follow up in 2 weeks, done, snooze 1 week, say a note, same person, different, undo merge and move a stage each have one endpoint through `tapEndpoint`, written to `action_log` asked and result with `subject`.
- Where: control room.
- Proof: a spec per tap; the same tap sent twice acts once; a non-founder gets 403 and no data; a preview link cannot tap.
- Suggested start: `ready:ultra`.

**3. task: the five CRM screens**
- Outcome: People, Person, Today, Held and Pipeline as drawn, reading the views; every state word comes from `crm_mail_state`; "last read" is amber or "never read" when it is.
- Where: control room.
- Proof: screenshots at phone width with invented people; no screen shows green for a source with no `ok` run; an accessibility check passes.
- Suggested start: `ready`, `worker:claude`.

**4. task: read Circle members on a schedule**
- Outcome: a Floot scheduled job reads all members, sets `registered_at` from profile setup, and writes one `import_runs` row per run.
- Where: control room.
- Proof: a spec against recorded, invented responses covers a new member, an invited member, a changed name (suggestion, not overwrite), a member who left and a 429; a second run changes nothing; the job stays inside the plan's allowance.
- Suggested start: `ready:ultra`. Needs a founder to enter `CIRCLE_ADMIN_TOKEN`.

**5. task: drop a Substack file**
- Outcome: a founders-only upload on Held reads Substack's subscriber export, marks email-off rows do-not-mail, lists people who left, and keeps only the file's hash.
- Where: control room.
- Proof: specs with invented files: a good file, an unknown header (refused), a file 10% smaller (asks first), the same file twice (no change); no row from the file can become `can_mail`. Before starting, a founder checks one real export's column names against this document.
- Suggested start: `ready:ultra`. Needs decisions 7 and 8.

**6. task: Stripe gifts become touches**
- Outcome: a signed Stripe event for a completed gift adds one `gift` touch and, where the payer's name differs, one name suggestion; a daily job re-reads 3 days.
- Where: control room. Waits on `give-page`.
- Proof: specs with Stripe's test events: a good signature, a bad one (refused), a replay (one touch), a refund (a second touch); the key in use is restricted to read.
- Suggested start: `ready:ultra`. Needs decision 5.

**7. task: Luma guests become touches**
- Outcome: a dropped guest file (or, under decision 10(a), a scheduled read) adds one `event` touch per guest and a held person for each new address.
- Where: control room.
- Proof: specs with an invented guest file; the same file twice changes nothing.
- Suggested start: `ready`.

**8. task: mail and calendar touches, metadata only**
- Outcome: a scheduled job writes a `mail` or `meeting` touch for people already in the CRM, from each founder's connected account, storing date, direction and the provider id only.
- Where: control room. Waits on `meetings-and-mail`.
- Proof: a spec shows an address not in `person_emails` writes nothing; no column holds a subject, title or body; the consent screen lists only the scopes named here.
- Suggested start: `ready:ultra`. Needs decisions 6 and 12.

**9. task: export and erase a person**
- Outcome: Export gives a founder one JSON file for a person; Erase, after a confirm sheet, removes them as this document describes and stops re-import.
- Where: control room.
- Proof: a spec erases an invented person, re-runs each import with that address and finds no new row; `action_log` has the tap and no name; the sheet lists the vendors to erase by hand.
- Suggested start: `ready:ultra`. Needs decision 11.

**10. task: draft a mail from the Person screen**
- Outcome: Draft a mail opens a draft for a `can_mail` person and waits for a Yes; the rule is checked at both taps.
- Where: control room. Waits on `meetings-and-mail`.
- Proof: specs show a held person, a do-not-mail person and a stale unsubscribe list each refuse with a reason; nothing is sent without the Yes.
- Suggested start: `ready:ultra`.

**11. task: move deals into the control room**
- Outcome: `deal_stages` and `deal_streams` hold the Sales Dashboard's values and Pipeline reads `deals` here.
- Where: control room, and the Sales Dashboard (Floot).
- Proof: the stage and stream lists match the dashboard's; the dashboard no longer writes deals.
- Suggested start: `ready`. Needs decision 4.

**12. task: monthly retention sweep**
- Outcome: a scheduled job lists people past the retention period on Held for a founder's Erase tap; it erases nothing by itself.
- Where: control room.
- Proof: a spec with invented dates; the list is empty when nobody is past the period.
- Suggested start: `ready`. Needs decision 9.
