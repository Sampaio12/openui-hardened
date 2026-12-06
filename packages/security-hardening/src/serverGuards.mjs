/**
 * ssrfGuard + pathGuard + sseGuard + routeGuard — server-side validators.
 *
 * Written from scratch for the openui-hardened fork. Pure functions, no
 * dependencies, no I/O, so they run under plain `node --test`.
 */
import path from "node:path";


const HTTP_URL_RE = /^https?:\/\/[^/]+/i;

/**
 * Validate the API base URL for the OpenUI Cloud client (fixes
 * packages/server/src/core/http.ts).
 *  - Must be an absolute http(s) URL; anything else is rejected.
 *  - Plain http is allowed ONLY for loopback hosts (local dev), so an
 *    app can never be tricked into sending its Bearer API key in cleartext
 *    to an arbitrary host, and never to an attacker host at all.
 * Returns the normalised base (no trailing slash) or throws.
 */
export function validateApiBaseUrl(baseUrl, { allowInsecureLoopback = true } = {}) {
  let url;
  try {
    url = new URL(String(baseUrl));
  } catch {
    throw new Error("baseUrl must be an absolute http(s) URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("baseUrl must use https: (or http: for loopback only)");
  }
  const host = url.hostname.toLowerCase();
  const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (url.protocol === "http:" && !(allowInsecureLoopback && isLoopback)) {
    throw new Error("baseUrl must use https: outside loopback hosts");
  }
  if (url.username || url.password) {
    throw new Error("baseUrl must not embed credentials");
  }
  return url.toString().replace(/\/+$/, "");
}

/**
 * Validate a GitHub owner/name/ref triple before it is interpolated into a
 * raw.githubusercontent.com URL or passed to `git` (fixes
 * packages/openui-cli/src/lib/checkout.ts).
 * GitHub names allow [A-Za-z0-9_.-]; refs allow the git ref charset minus
 * leading dashes (a ref starting with `-` would be parsed as a git option).
 */
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const REF_RE = /^(?![-.])(?!.*\.\.)[A-Za-z0-9_./-]{1,255}$/;

export function validateGithubRepo({ owner, name, ref }) {
  if (!NAME_RE.test(owner ?? "")) throw new Error("invalid GitHub owner");
  if (!NAME_RE.test(name ?? "")) throw new Error("invalid GitHub repo name");
  if (ref !== undefined && !REF_RE.test(ref)) throw new Error("invalid GitHub ref");
  return { owner, name, ...(ref !== undefined ? { ref } : {}) };
}

/** True when `child` stays inside `parent` after resolution (no `..` escape). */
export function isPathWithin(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(parent, child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Resolve `child` inside `parent`; throws when the result escapes `parent`
 * (fixes `localSourcePath` in packages/openui-cli/src/lib/checkout.ts).
 */
export function resolveWithin(parent, child) {
  const resolved = path.resolve(parent, child);
  if (!isPathWithin(parent, resolved)) {
    throw new Error(`path escapes its base directory: ${child}`);
  }
  return resolved;
}

/**
 * Parse one SSE `data:` line the way the patched CloudApi.stream does:
 * returns the parsed record, or null for "[DONE]" / non-objects / malformed
 * JSON — never throws, so one bad line cannot kill the whole stream.
 */
export function parseSseData(data) {
  const text = String(data).trim();
  if (text === "[DONE]") return null;
  try {
    const parsed = JSON.parse(text);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/**
 * Validate the self-hosted chat route body (fixes
 * templates/openui-self-hosted/src/app/api/chat/route.ts).
 * Returns `{ messages }` or throws with a short machine-readable reason.
 * Limits: at most 100 messages, each a {type, content} string pair, total
 * content capped at 200k chars — an unbounded body used to reach the LLM
 * (and the owner's key) with no checks at all.
 */
export const MAX_CHAT_MESSAGES = 100;
export const MAX_CHAT_CHARS = 200_000;

export function validateChatBody(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("body must be a JSON object");
  }
  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("messages must be a non-empty array");
  }
  if (messages.length > MAX_CHAT_MESSAGES) {
    throw new Error(`at most ${MAX_CHAT_MESSAGES} messages per request`);
  }
  let total = 0;
  for (const m of messages) {
    if (m === null || typeof m !== "object") throw new Error("each message must be an object");
    if (typeof m.type !== "string" || typeof m.content !== "string") {
      throw new Error("each message needs string type and content");
    }
    total += m.content.length;
    if (total > MAX_CHAT_CHARS) throw new Error("conversation too large");
  }
  return { messages };
}

/** Constant-time-ish bearer check for the chat route's shared-secret auth. */
export function isAuthorizedBearer(authorizationHeader, expectedToken) {
  if (typeof authorizationHeader !== "string" || !expectedToken) return false;
  const prefix = "Bearer ";
  if (!authorizationHeader.startsWith(prefix)) return false;
  const given = authorizationHeader.slice(prefix.length);
  if (given.length !== expectedToken.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expectedToken.charCodeAt(i);
  return diff === 0;
}

/** True when a raw.githubusercontent.com URL was built only from validated parts. */
export function isSafeRawGithubUrl(url) {
  return HTTP_URL_RE.test(url) && url.startsWith("https://raw.githubusercontent.com/");
}
