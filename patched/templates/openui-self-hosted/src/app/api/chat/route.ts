import { timingSafeEqual } from "node:crypto";
import { graph } from "@/agent";

/**
 * Security boundary: shared bearer token, streaming byte cap, and strict
 * message-shape/role validation. The edge/WAF must still enforce distributed
 * per-IP rate limits. Client-supplied AI history is not cryptographically
 * authenticated; never treat it as authorization evidence or trusted tool
 * output. Sensitive tool workflows need server-persisted/signed history.
 */

export const runtime = "nodejs";

const MAX_BODY_BYTES = 1_048_576;
const MAX_CHAT_MESSAGES = 100;
const MAX_CHAT_MESSAGE_CHARS = 50_000;
const MAX_CHAT_CHARS = 200_000;
const MIN_TOKEN_CHARS = 32;
const MAX_TOKEN_CHARS = 256;
const ALLOWED_MESSAGE_TYPES = new Set(["human", "ai"]);

function unauthorized(message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status: 401,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function badRequest(message: string, status = 400): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Read the request stream with a hard byte cap before allocating the full body. */
async function readBodyLimited(request: Request): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("request body is required");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        try { await reader.cancel(); } catch { /* best effort */ }
        throw new Error("request body too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("request body must be valid UTF-8");
  }
}

/** Accept only plain human/AI history and reconstruct each message from safe fields. */
function validateChatBody(body: unknown): { messages: { type: "human" | "ai"; content: string }[] } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("body must be a JSON object");
  }
  const messages = (body as { messages?: unknown }).messages;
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
  const sanitized: { type: "human" | "ai"; content: string }[] = [];
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index];
    if (message === null || typeof message !== "object" || Array.isArray(message)) {
      throw new Error("each message must be an object");
    }
    const { type, content } = message as { type?: unknown; content?: unknown };
    if (typeof type !== "string" || !ALLOWED_MESSAGE_TYPES.has(type)) {
      throw new Error("message type must be human or ai");
    }
    const expectedType = index % 2 === 0 ? "human" : "ai";
    if (type !== expectedType) {
      throw new Error("conversation messages must alternate human and ai");
    }
    if (typeof content !== "string") throw new Error("each message needs string content");
    if (content.length > MAX_CHAT_MESSAGE_CHARS) {
      throw new Error(`each message is limited to ${MAX_CHAT_MESSAGE_CHARS} characters`);
    }
    total += content.length;
    if (total > MAX_CHAT_CHARS) throw new Error("conversation too large");
    // Drop untrusted IDs, tool_calls, additional_kwargs, metadata, and names.
    sanitized.push({ type: type as "human" | "ai", content });
  }
  return { messages: sanitized };
}

function authorized(request: Request, expectedToken: string): boolean {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return false;
  const given = authorization.slice(7);
  const expectedBytes = Buffer.from(expectedToken, "utf8");
  const givenBytes = Buffer.from(given, "utf8");
  if (givenBytes.length > MAX_TOKEN_CHARS * 4) return false;
  const candidate = Buffer.alloc(expectedBytes.length);
  givenBytes.copy(candidate, 0, 0, expectedBytes.length);
  const equal = timingSafeEqual(candidate, expectedBytes);
  return equal && givenBytes.length === expectedBytes.length;
}

export async function POST(request: Request) {
  const expectedToken = process.env["OPENUI_CHAT_TOKEN"];
  if (!expectedToken || expectedToken.length < MIN_TOKEN_CHARS ||
      expectedToken.length > MAX_TOKEN_CHARS) {
    return new Response(JSON.stringify({ error: "chat route is not securely configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  if (!authorized(request, expectedToken)) return unauthorized("invalid bearer token");

  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    return badRequest("content-type must be application/json", 415);
  }
  const contentEncoding = (request.headers.get("content-encoding") ?? "identity").toLowerCase();
  if (contentEncoding !== "identity") {
    return badRequest("compressed request bodies are not supported", 415);
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength) || !Number.isSafeInteger(Number(contentLength)) ||
        Number(contentLength) > MAX_BODY_BYTES) {
      return badRequest("request body too large or invalid content-length");
    }
  }

  let body: unknown;
  try {
    const text = await readBodyLimited(request);
    body = JSON.parse(text) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : "invalid request body";
    return badRequest(message, message.includes("too large") ? 413 : 400);
  }

  let messages: { type: "human" | "ai"; content: string }[];
  try {
    ({ messages } = validateChatBody(body));
  } catch (error) {
    return badRequest(error instanceof Error ? error.message : "invalid request body");
  }

  try {
    const stream = await graph.stream(
      { messages },
      { streamMode: "messages", encoding: "text/event-stream", signal: request.signal },
    );
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return badRequest("chat service temporarily unavailable", 503);
  }
}
