/**
 * memberGuard — safe property access for the openui-lang expression evaluator.
 *
 * The DSL evaluator reads `obj[field]` for Member/Index nodes. Without a
 * denylist, a model-crafted expression can read `__proto__`, `constructor`
 * or `prototype` off any value (`$x.constructor` reaches the Function
 * constructor's neighbourhood; `$x.__proto__` leaks the prototype chain
 * into rendered output). Reads are not calls, so this is not RCE — but it
 * is prototype-chain exposure from untrusted model output, and it must not
 * be reachable at all.
 *
 * Rule: the three dangerous names are never readable through the evaluator,
 * in either Member (`a.b`) or Index (`a["b"]`) form, including case and
 * whitespace variants. Everything else passes through unchanged.
 */

const BLOCKED_FIELDS = new Set(["__proto__", "constructor", "prototype"]);

/** Normalise a field name the way the evaluator resolves it. */
export function normalizeField(field) {
  return String(field).trim().toLowerCase();
}

/** True when a Member/Index field may be read through the evaluator. */
export function isSafeMemberField(field) {
  if (field === null || field === undefined) return false;
  return !BLOCKED_FIELDS.has(normalizeField(field));
}

/**
 * Read `obj[field]` the way the patched evaluator does: null for nullish
 * objects, null for blocked fields, otherwise the real value. Arrays keep
 * the upstream "pluck" behaviour (field read from every element) minus the
 * blocked names, and `length` still works.
 */
export function safeMemberGet(obj, field) {
  if (obj === null || obj === undefined) return null;
  if (!isSafeMemberField(field)) return null;
  if (Array.isArray(obj)) {
    if (field === "length") return obj.length;
    return obj.map((item) => (item === null || item === undefined ? null : item[field] ?? null));
  }
  return obj[field];
}

/** Index access (`a[i]`) with the same denylist, applied to string keys. */
export function safeIndexGet(obj, index) {
  if (obj === null || obj === undefined || index === null || index === undefined) return null;
  if (typeof index === "string" && !isSafeMemberField(index)) return null;
  if (Array.isArray(obj)) return obj[Number(index)];
  return obj[String(index)];
}
