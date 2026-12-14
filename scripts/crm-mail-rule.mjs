// The control room CRM's mail rule, as a pure function. Design: docs/control-room-crm.md.
//
// The founders' standing rule: mail goes only to a person with a confirmed first and last name
// who is fully registered. Everyone else is held and is not written to, not even to ask them to
// register. An unsubscribe is permanent.
//
// This file is the reference. The control room keeps a copy next to its own tests, and the SQL
// function crm_is_real_name and the view crm_mail_state in the design say the same thing in
// Postgres. Change all three together.
//
// Unknown is never green: a missing, empty or unreadable value counts against the person.

// Punctuation and spacing that are not part of a name's letters.
const NOT_A_LETTER = /[\s.,'’-]/gu;
// "J.", "J.R.", "J. R.": single characters each followed by a full stop.
const DOTTED_INITIALS = /^(\S\.\s*)+$/u;
// One character is an initial in an alphabet (Latin, Greek, Cyrillic and the like) but can be a
// whole name in Chinese, Japanese or Korean. U+2E80 is where those scripts start.
const FIRST_WHOLE_WORD_CHARACTER = 0x2e80;

/** Why a string is not a name, or null when it is one. */
export function nameProblem(value) {
  if (typeof value !== "string") return "missing";
  const name = value.normalize("NFC").trim();
  if (name === "") return "missing";
  if (/[0-9@]/u.test(name)) return "not_a_name";
  if (DOTTED_INITIALS.test(name)) return "initial";
  const letters = [...name.replace(NOT_A_LETTER, "")];
  if (letters.length === 0) return "not_a_name";
  if (letters.length === 1 && letters[0].codePointAt(0) < FIRST_WHOLE_WORD_CHARACTER) return "initial";
  return null;
}

function isPastInstant(value, now) {
  if (value === null || value === undefined || value === "") return false;
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(t) && t <= now.getTime();
}

const NAME_REASON = {
  first: { missing: "no_first_name", initial: "first_name_is_initial", not_a_name: "first_name_is_not_a_name" },
  last: { missing: "no_last_name", initial: "last_name_is_initial", not_a_name: "last_name_is_not_a_name" },
};

/**
 * May this person be mailed?
 *
 * person: { email, first_name, last_name, name_confirmed_at, registered_at, do_not_mail,
 *           do_not_mail_reason, erased_at }, one row of the view crm_mail_state.
 * Names that another source suggests are not on this row at all: they sit in name_suggestions
 * until a founder taps Confirm, so a suggestion can never make a person mailable.
 *
 * Returns { state, can_mail, reasons }:
 *   state "can_mail"     every line of the rule holds
 *   state "held"         one or more lines do not; reasons lists each one
 *   state "do_not_mail"  permanent: unsubscribed, asked not to be written to, or erased
 */
export function mailState(person, { now = new Date() } = {}) {
  const p = person ?? {};
  if (p.erased_at) return { state: "do_not_mail", can_mail: false, reasons: ["erased"] };
  // Only a plain false clears this line. null, undefined or "false" is unknown, and unknown is not green.
  if (p.do_not_mail !== false) {
    const reason = p.do_not_mail === true ? (p.do_not_mail_reason || "do_not_mail") : "do_not_mail_unknown";
    return { state: "do_not_mail", can_mail: false, reasons: [reason] };
  }

  const reasons = [];
  if (typeof p.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(p.email.trim())) reasons.push("no_email");
  const first = nameProblem(p.first_name);
  const last = nameProblem(p.last_name);
  if (first) reasons.push(NAME_REASON.first[first]);
  if (last) reasons.push(NAME_REASON.last[last]);
  if (!first && !last && !isPastInstant(p.name_confirmed_at, now)) reasons.push("name_not_confirmed");
  if (!isPastInstant(p.registered_at, now)) reasons.push("not_registered");

  return reasons.length === 0
    ? { state: "can_mail", can_mail: true, reasons: [] }
    : { state: "held", can_mail: false, reasons };
}
