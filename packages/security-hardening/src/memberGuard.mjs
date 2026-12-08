/**
 * memberGuard — safe own-data-property access for the openui-lang evaluator.
 *
 * Model-controlled expressions must not read prototype-chain properties,
 * invoke getters, or obtain callable methods from application objects.
 */
const BLOCKED_FIELDS = new Set([
  "__proto__", "constructor", "prototype",
  "__definegetter__", "__definesetter__", "__lookupgetter__", "__lookupsetter__",
  "tostring", "tolocalestring", "valueof", "hasownproperty",
  "isprototypeof", "propertyisenumerable",
]);

/** Normalise a field name for the denylist. */
export function normalizeField(field) {
  if (typeof field === "string") return field.trim().toLowerCase();
  if (typeof field === "number" && Number.isFinite(field)) return String(field).toLowerCase();
  return "";
}

/** True when a Member/Index field may be read through the evaluator. */
export function isSafeMemberField(field) {
  if (field === null || field === undefined) return false;
  const normalized = normalizeField(field);
  return normalized !== "" && !BLOCKED_FIELDS.has(normalized);
}

function ownDataValue(object, key) {
  if (object === null || object === undefined) return null;
  if (typeof object === "string" && key === "length") return object.length;
  if ((typeof object !== "object" && typeof object !== "function")) return null;
  let descriptor;
  try {
    descriptor = Object.getOwnPropertyDescriptor(object, key);
  } catch {
    return null;
  }
  if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) return null;
  const value = descriptor.value;
  return typeof value === "function" ? null : (value ?? null);
}

/**
 * Read only own data properties. Arrays keep the upstream pluck behaviour;
 * inherited methods, getters, prototype keys, and function values are hidden.
 */
export function safeMemberGet(obj, field) {
  if (obj === null || obj === undefined || field === null || field === undefined) return null;
  if (typeof field !== "string" && !(typeof field === "number" && Number.isFinite(field))) return null;
  const key = String(field);
  if (!isSafeMemberField(key)) return null;
  if (Array.isArray(obj)) {
    if (key === "length") return obj.length;
    return obj.map((item) => ownDataValue(item, key));
  }
  return ownDataValue(obj, key);
}

/** Index access with the same denylist and own-data-property restriction. */
export function safeIndexGet(obj, index) {
  if (obj === null || obj === undefined || index === null || index === undefined) return null;
  if (typeof index !== "string" && !(typeof index === "number" && Number.isFinite(index))) return null;
  const key = String(index);
  if (!isSafeMemberField(key)) return null;
  if (Array.isArray(obj)) {
    if (!/^(0|[1-9]\d*)$/.test(key)) return null;
    return ownDataValue(obj, key);
  }
  return ownDataValue(obj, key);
}
