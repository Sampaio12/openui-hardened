/**
 * SSRF, path, SSE, and chat-route validators for the openui-hardened fork.
 * Pure validation functions except for synchronous realpath checks.
 */
import path from "node:path";
import fs from "node:fs";
import { timingSafeEqual } from "node:crypto";

export function validateApiBaseUrl(baseUrl, { allowInsecureLoopback = true } = {}) {
  const rawBaseUrl = String(baseUrl).trim();
  if (/[\\u0000-\\u001f\\u007f]/.test(rawBaseUrl)) {
    throw new Error("baseUrl contains control characters");
  }
  let url;
  try {
    url = new URL(rawBaseUrl);
  } catch {
    throw new Error("baseUrl must be an absolute http(s) URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("baseUrl must use https: (or http: for loopback only)");
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (url.protocol === "http:" && !(allowInsecureLoopback && isLoopback)) {
    throw new Error("baseUrl must use https: outside loopback hosts");
  }
  const authority = rawBaseUrl.match(/^https?:\/\/([^/?#]*)/i)?.[1] ?? "";
  if (url.username || url.password || authority.includes("@")) {
    throw new Error("baseUrl must not embed credentials");
  }
  if (url.search || url.hash) throw new Error("baseUrl must not contain query or fragment");
  return url.toString().replace(/\/+$/, "");
}

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const REF_RE = /^(?![-.])(?!.*\.\.)[A-Za-z0-9_./-]{1,255}$/;

export function validateGithubRepo({ owner, name, ref }) {
  if (!NAME_RE.test(owner ?? "")) throw new Error("invalid GitHub owner");
  if (!NAME_RE.test(name ?? "")) throw new Error("invalid GitHub repo name");
  if (ref !== undefined && !REF_RE.test(ref)) throw new Error("invalid GitHub ref");
  return { owner, name, ...(ref !== undefined ? { ref } : {}) };
}

export function isPathWithin(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(parent, child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export function resolveWithin(parent, child) {
  const resolved = path.resolve(parent, child);
  if (!isPathWithin(parent, resolved)) {
    throw new Error(`path escapes its base directory: ${child}`);
  }
  return resolved;
}

/** Resolve existing paths through symlinks, then enforce real filesystem containment. */
export function resolveExistingWithin(parent, child) {
  let realParent;
  let realChild;
  try {
    realParent = fs.realpathSync(parent);
    realChild = fs.realpathSync(resolveWithin(realParent, child));
  } catch (error) {
    throw new Error(`path does not resolve safely inside its base directory: ${child}`);
  }
  if (!isPathWithin(realParent, realChild)) {
    throw new Error(`path escapes its base directory through a symlink: ${child}`);
  }
  return realChild;
}

export const MAX_SSE_DATA_CHARS = 1 * 1024 * 1024;

export function parseSseData(data) {
  const text = String(data).trim();
  if (text.length > MAX_SSE_DATA_CHARS || text === "[DONE]") return null;
  try {
    const parsed = JSON.parse(text);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export const MAX_CHAT_MESSAGES = 100;
export const MAX_CHAT_MESSAGE_CHARS = 50_000;
export const MAX_CHAT_CHARS = 200_000;
export const ALLOWED_CHAT_MESSAGE_TYPES = new Set(["human", "ai"]);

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
  if (messages[0]?.type !== "human" || messages[messages.length - 1]?.type !== "human") {
    throw new Error("conversation must start and end with a human message");
  }
  let total = 0;
  const sanitized = [];
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index];
    if (message === null || typeof message !== "object" || Array.isArray(message)) {
      throw new Error("each message must be an object");
    }
    if (typeof message.type !== "string" || !ALLOWED_CHAT_MESSAGE_TYPES.has(message.type)) {
      throw new Error("message type must be human or ai");
    }
    const expectedType = index % 2 === 0 ? "human" : "ai";
    if (message.type !== expectedType) {
      throw new Error("conversation messages must alternate human and ai");
    }
    if (typeof message.content !== "string") {
      throw new Error("each message needs string content");
    }
    if (message.content.length > MAX_CHAT_MESSAGE_CHARS) {
      throw new Error(`each message is limited to ${MAX_CHAT_MESSAGE_CHARS} characters`);
    }
    total += message.content.length;
    if (total > MAX_CHAT_CHARS) throw new Error("conversation too large");
    // Drop untrusted tool_calls, additional_kwargs, IDs, and metadata.
    sanitized.push({ type: message.type, content: message.content });
  }
  return { messages: sanitized };
}

export const MIN_BEARER_TOKEN_CHARS = 32;
export const MAX_BEARER_TOKEN_CHARS = 256;

export function isAuthorizedBearer(authorizationHeader, expectedToken) {
  if (typeof authorizationHeader !== "string" || typeof expectedToken !== "string") return false;
  if (expectedToken.length < MIN_BEARER_TOKEN_CHARS ||
      expectedToken.length > MAX_BEARER_TOKEN_CHARS) return false;
  const prefix = "Bearer ";
  if (!authorizationHeader.startsWith(prefix)) return false;
  const given = authorizationHeader.slice(prefix.length);
  if (Buffer.byteLength(given, "utf8") > MAX_BEARER_TOKEN_CHARS * 4) return false;
  const expectedBytes = Buffer.from(expectedToken, "utf8");
  const givenBytes = Buffer.from(given, "utf8");
  const candidate = Buffer.alloc(expectedBytes.length);
  givenBytes.copy(candidate, 0, 0, expectedBytes.length);
  const equal = timingSafeEqual(candidate, expectedBytes);
  return equal && givenBytes.length === expectedBytes.length;
}

export function isSafeRawGithubUrl(value) {
  if (typeof value !== "string" || /[\\u0000-\\u001f\\u007f]/.test(value)) return false;
  const raw = value.trim();
  try {
    const url = new URL(raw);
    return url.protocol === "https:" &&
      url.hostname === "raw.githubusercontent.com" &&
      !url.username && !url.password &&
      !(raw.match(/^https:\/\/([^/?#]*)/i)?.[1] ?? "").includes("@") &&
      (!url.port || url.port === "443");
  } catch {
    return false;
  }
}
