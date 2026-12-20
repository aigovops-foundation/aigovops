import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { mailState, nameProblem } from "../scripts/crm-mail-rule.mjs";

// Invented people only. example.invalid can never be a real address (RFC 2606).
const now = new Date("2026-12-14T12:00:00Z");
const full = {
  email: "rowan.ashby@example.invalid",
  first_name: "Rowan",
  last_name: "Ashby",
  name_confirmed_at: "2026-11-02T09:00:00Z",
  registered_at: "2026-11-01T09:00:00Z",
  do_not_mail: false,
  do_not_mail_reason: null,
  erased_at: null,
};
const state = (changes) => mailState({ ...full, ...changes }, { now });

test("full confirmed name and registered: can mail", () => {
  assert.deepEqual(state({}), { state: "can_mail", can_mail: true, reasons: [] });
});

test("no last name: held", () => {
  for (const last_name of [null, undefined, "", "   "]) {
    assert.deepEqual(state({ last_name }), { state: "held", can_mail: false, reasons: ["no_last_name"] });
  }
});

test("no first name: held", () => {
  assert.deepEqual(state({ first_name: null }).reasons, ["no_first_name"]);
});

test('initial only ("R."): held, an initial is not a name', () => {
  for (const last_name of ["R.", "R", " r. ", "J.R.", "J. R."]) {
    assert.deepEqual(state({ last_name }), { state: "held", can_mail: false, reasons: ["last_name_is_initial"] });
  }
  assert.deepEqual(state({ first_name: "R." }).reasons, ["first_name_is_initial"]);
});

test("short and non-Latin names are names", () => {
  for (const name of ["Li", "Bo", "O'Neil", "Anne-Marie", "de la Cruz", "Åsa", "伟", "김"]) {
    assert.equal(nameProblem(name), null, name);
  }
});

test("an address or a number in a name field is not a name", () => {
  assert.deepEqual(state({ first_name: "rowan@example.invalid" }).reasons, ["first_name_is_not_a_name"]);
  assert.deepEqual(state({ last_name: "Ashby2" }).reasons, ["last_name_is_not_a_name"]);
  assert.deepEqual(state({ last_name: "--" }).reasons, ["last_name_is_not_a_name"]);
});

test("not registered: held", () => {
  assert.deepEqual(state({ registered_at: null }), { state: "held", can_mail: false, reasons: ["not_registered"] });
  // A date that cannot be read, or one that has not happened yet, is unknown and so not green.
  assert.deepEqual(state({ registered_at: "soon" }).reasons, ["not_registered"]);
  assert.deepEqual(state({ registered_at: "2027-01-01T00:00:00Z" }).reasons, ["not_registered"]);
});

test("unsubscribed: do not mail, whatever else is true", () => {
  assert.deepEqual(state({ do_not_mail: true, do_not_mail_reason: "unsubscribed" }), {
    state: "do_not_mail",
    can_mail: false,
    reasons: ["unsubscribed"],
  });
  assert.deepEqual(state({ do_not_mail: true, do_not_mail_reason: null }).reasons, ["do_not_mail"]);
});

test("do-not-mail that is unknown is not treated as clear", () => {
  for (const do_not_mail of [null, undefined, "false", 0]) {
    assert.deepEqual(state({ do_not_mail }), { state: "do_not_mail", can_mail: false, reasons: ["do_not_mail_unknown"] });
  }
});

test("a name another source suggests, not yet confirmed by a founder: held", () => {
  // The person registered with an initial. Another source knows a fuller name. Until a founder
  // taps Confirm the suggestion lives in name_suggestions, not on the person, so the rule cannot see it.
  const person = { ...full, last_name: "A.", name_confirmed_at: null };
  const suggestion = { source: "stripe", first_name: "Rowan", last_name: "Ashby", decision: null };
  assert.deepEqual(mailState({ ...person, name_suggestions: [suggestion] }, { now }), {
    state: "held",
    can_mail: false,
    reasons: ["last_name_is_initial"],
  });
  // Even with the suggested name copied onto the row, it does not count until it is confirmed.
  assert.deepEqual(state({ name_confirmed_at: null }), { state: "held", can_mail: false, reasons: ["name_not_confirmed"] });
  // After the founder's tap the name is on the row with a confirmation time: can mail.
  assert.equal(state({ name_confirmed_at: "2026-12-14T11:59:00Z" }).can_mail, true);
});

test("every failing line is reported, in a fixed order", () => {
  assert.deepEqual(mailState({ do_not_mail: false }, { now }).reasons, [
    "no_email",
    "no_first_name",
    "no_last_name",
    "not_registered",
  ]);
  assert.deepEqual(mailState(null, { now }).state, "do_not_mail");
});

test("erased: do not mail", () => {
  assert.deepEqual(state({ erased_at: "2026-12-01T00:00:00Z" }).reasons, ["erased"]);
});

test("the design doc opens with the decisions and ends with the build tickets", () => {
  const doc = readFileSync(new URL("../docs/control-room-crm.md", import.meta.url), "utf8");
  const headings = doc.split("\n").filter((line) => line.startsWith("## "));
  assert.equal(headings[0], "## Decisions for a founder");
  assert.equal(headings.at(-1), "## Build tickets");
  // This repository is public: the only addresses allowed in the doc are reserved example ones.
  const addresses = doc.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
  assert.deepEqual(addresses.filter((a) => !/@example\.(invalid|com|org)$/.test(a)), []);
});
