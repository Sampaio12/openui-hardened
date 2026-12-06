import { graph } from "@/agent";

export const runtime = "nodejs";

/**
 * Runs the LangGraph agent from src/agent/agent.ts in-process and returns its
 * native `messages`-mode SSE stream untransformed. The browser converts
 * outgoing messages with `langGraphMessageFormat` and parses the stream with
 * `langGraphAdapter()`, so no conversion happens here. Nothing is stored
 * server-side, so the full conversation history is sent as graph input.
 *
 * ── Hardened fork (AUDIT.md H1) ─────────────────────────────────────────────
 * Upstream this route had NO authentication, NO rate limiting and NO input
 * validation: anyone who could reach a deployment could spend the owner's
 * LLM key with arbitrary requests. This version:
 *  - requires `Authorization: Bearer <OPENUI_CHAT_TOKEN>` (set
 *    OPENUI_CHAT_TOKEN in the deployment env; when it is unset the route
 *    refuses to serve at all instead of silently going public — fail closed);
 *  - caps the JSON body at 1 MB and validates its shape (at most 100
 *    messages, 200k chars total) — mirrors `validateChatBody` in
 *    packages/security-hardening/src/serverGuards.mjs;
 *  - keeps the response headers from upstream.
 * Rate limiting is still the deployer's job (Vercel/Cloudflare WAF, or a
 * per-IP limiter in middleware) — see HARDENING.md H1.
 */
const MAX_BODY_BYTES = 1_048_576;
const MAX_CHAT_MESSAGES = 100;
const MAX_CHAT_CHARS = 200_000;

function unauthorized(message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
}

function badRequest(message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status: 400,
    headers: { "Content-Type": "application/json" },
  });
}

function validateChatBody(body: unknown): { messages: { type: string; content: string }[] } {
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
  let total = 0;
  for (const m of messages) {
    if (m === null || typeof m !== "object") throw new Error("each message must be an object");
    const { type, content } = m as { type?: unknown; content?: unknown };
    if (typeof type !== "string" || typeof content !== "string") {
      throw new Error("each message needs string type and content");
    }
    total += content.length;
    if (total > MAX_CHAT_CHARS) throw new Error("conversation too large");
  }
  return { messages: messages as { type: string; content: string }[] };
}

export async function POST(request: Request) {
  const expectedToken = process.env["OPENUI_CHAT_TOKEN"];
  if (!expectedToken) {
    // Fail closed: no token configured means the route must not serve.
    return new Response(JSON.stringify({ error: "chat route is not configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
  const authorization = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!authorization.startsWith(prefix)) return unauthorized("missing bearer token");
  const given = authorization.slice(prefix.length);
  if (given.length !== expectedToken.length) return unauthorized("invalid bearer token");
  let diff = 0;
  for (let i = 0; i < given.length; i++) {
    diff |= given.charCodeAt(i) ^ expectedToken.charCodeAt(i);
  }
  if (diff !== 0) return unauthorized("invalid bearer token");

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BODY_BYTES) return badRequest("request body too large");

  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return badRequest("request body too large");
    body = JSON.parse(text) as unknown;
  } catch {
    return badRequest("request body must be valid JSON");
  }

  let messages: { type: string; content: string }[];
  try {
    ({ messages } = validateChatBody(body));
  } catch (error) {
    return badRequest(error instanceof Error ? error.message : "invalid request body");
  }

  const stream = await graph.stream(
    { messages },
    { streamMode: "messages", encoding: "text/event-stream", signal: request.signal },
  );

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
