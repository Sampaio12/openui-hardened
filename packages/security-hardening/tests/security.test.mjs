/**
 * Security regression tests for the openui-hardened fork.
 *
 * Run:  node --test packages/security-hardening/tests/
 * (from the repo root of this fork; plain Node, no dependencies.)
 *
 * These tests import ONLY the fork's own security modules (written for this
 * fork) and read the patched upstream files as TEXT for static assertions.
 * They never import or execute upstream code.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  webUrl,
  safeUrl,
  mediaUrl,
  imageDataUri,
  toCssUrl,
  validateOpenUrl,
  openUrl,
  isSafeHref,
  hasDangerousScheme,
} from "../src/urlGuard.mjs";
import { isSafeMemberField, safeMemberGet, safeIndexGet } from "../src/memberGuard.mjs";
import {
  validateApiBaseUrl,
  validateGithubRepo,
  resolveWithin,
  parseSseData,
  validateChatBody,
  isAuthorizedBearer,
  isSafeRawGithubUrl,
} from "../src/serverGuards.mjs";
import { stripMermaidDirectives, sanitizeSvg } from "../src/svgGuard.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const patched = (rel) => join(ROOT, "patched", rel);
const read = (rel) => readFileSync(patched(rel), "utf8");

// ── urlGuard ───────────────────────────────────────────────────────────────

test("webUrl: only absolute http(s) passes", () => {
  assert.equal(webUrl("https://example.com/a"), "https://example.com/a");
  assert.equal(webUrl("https://user:pass@example.com/a"), null);
  assert.equal(webUrl("https://@example.com/a"), null);
  assert.equal(webUrl("http://localhost:3000/x"), "http://localhost:3000/x");
  assert.equal(webUrl("javascript:alert(1)"), null);
  assert.equal(webUrl("JaVaScRiPt:alert(1)"), null);
  assert.equal(webUrl("java\tscript:alert(1)"), null); // control-char obfuscation
  assert.equal(webUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(webUrl("vbscript:msgbox(1)"), null);
  assert.equal(webUrl("file:///etc/passwd"), null);
  assert.equal(webUrl("/relative/path"), null); // must not resolve against host app
  assert.equal(webUrl("//evil.com/x"), null); // protocol-relative
  assert.equal(webUrl(""), null);
  assert.equal(webUrl(null), null);
  assert.equal(webUrl("   https://example.com  "), "https://example.com");
});

test("safeUrl is the same policy as webUrl", () => {
  assert.equal(safeUrl("https://example.com"), "https://example.com");
  assert.equal(safeUrl("javascript:alert(1)"), null);
});

test("openUrl: validates and always uses noopener,noreferrer", () => {
  const calls = [];
  const opener = (url, target, features) => {
    calls.push({ url, target, features });
    return {};
  };
  assert.notEqual(openUrl("https://example.com", opener), null);
  assert.deepEqual(calls[0], {
    url: "https://example.com",
    target: "_blank",
    features: "noopener,noreferrer",
  });
  assert.equal(openUrl("javascript:alert(1)", opener), null);
  openUrl("https://example.com", opener, "_self");
  assert.equal(calls[1].target, "_blank");
  assert.equal(calls[1].features, "noopener,noreferrer");
  assert.equal(openUrl("data:text/html,hi", opener), null);
  assert.equal(calls.length, 2); // rejected URLs never reach window.open
});

test("mediaUrl: images only — no text/html, no svg+xml script carrier", () => {
  assert.equal(mediaUrl("https://cdn.example/a.png"), "https://cdn.example/a.png");
  assert.ok(mediaUrl("data:image/png;base64,iVBORw0KGgo=").startsWith("data:image/png"));
  assert.equal(mediaUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(mediaUrl("data:text/html;base64,PHNjcmlwdD4="), null);
  assert.equal(mediaUrl("data:image/svg+xml,<svg onload=alert(1)>"), null);
  assert.equal(mediaUrl("javascript:alert(1)"), null);
  for (const local of [
    "http://localhost/a.png", "https://127.0.0.1/a.png",
    "https://10.0.0.5/a.png", "https://192.168.1.2/a.png",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/a.png", "https://[::ffff:7f00:1]/a.png",
    "https://service.internal/a.png",
  ]) assert.equal(mediaUrl(local), null, local);
  assert.equal(mediaUrl("https://cdn.example/a.png"), "https://cdn.example/a.png");
  assert.equal(imageDataUri("data:image/svg+xml;base64,PHN2Zz4="), null);
  assert.equal(imageDataUri("data:image/png;base64," + "A".repeat(2 * 1024 * 1024)), null);
});

test("toCssUrl: quoted + escaped, never raw interpolation", () => {
  assert.equal(toCssUrl("https://cdn.example/a.png"), 'url("https://cdn.example/a.png")');
  const evil = 'https://x.example/a.png"); background:url(https://evil.example/pwn';
  const css = toCssUrl(evil);
  assert.ok(css.startsWith('url("https://x.example/a.png'));
  assert.ok(!css.includes('"); background'));
  assert.equal(toCssUrl("javascript:alert(1)"), undefined);
  assert.equal(toCssUrl("data:text/html,x"), undefined);
});

test("isSafeHref / hasDangerousScheme agree on the dangerous set", () => {
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/passwd"]) {
    assert.equal(isSafeHref(bad), false);
    assert.equal(hasDangerousScheme(bad), true);
  }
  assert.equal(isSafeHref("https://example.com"), true);
  assert.equal(hasDangerousScheme("https://example.com"), false);
});

// ── memberGuard ────────────────────────────────────────────────────────────

test("evaluator member access: __proto__/constructor/prototype are unreadable", () => {
  for (const f of [
    "__proto__", "constructor", "prototype", "__PROTO__", " constructor ",
    "__defineGetter__", "__defineSetter__", "toString", "hasOwnProperty",
  ]) {
    assert.equal(isSafeMemberField(f), false, f);
  }
  for (const f of ["name", "length", "id", "title"]) {
    assert.equal(isSafeMemberField(f), true, f);
  }
  const victim = { name: "x" };
  assert.equal(safeMemberGet(victim, "__proto__"), null);
  assert.equal(safeMemberGet(victim, "constructor"), null);
  assert.equal(safeMemberGet(victim, "name"), "x");
  assert.equal(safeMemberGet({ a: 1 }, "__proto__"), null);
  assert.deepEqual(safeMemberGet([{ id: 1 }, { id: 2 }], "id"), [1, 2]);
  assert.equal(safeMemberGet([1, 2, 3], "length"), 3);
  assert.equal(safeIndexGet({ a: 1 }, "__proto__"), null);
  assert.equal(safeIndexGet({ a: 1 }, "a"), 1);
  assert.equal(safeIndexGet([10, 20], 1), 20);
  assert.equal(safeIndexGet({ a: 1 }, { toString: () => "__proto__" }), null);
  assert.equal(safeMemberGet({ toString: "unsafe" }, "toString"), null);
  assert.equal(safeMemberGet(Object.create({ inherited: "secret" }), "inherited"), null);
  let getterCalled = false;
  const getterObject = Object.defineProperty({}, "secret", {
    enumerable: true, get() { getterCalled = true; return "secret"; },
  });
  assert.equal(safeMemberGet(getterObject, "secret"), null);
  assert.equal(getterCalled, false);
  // The prototype itself is untouched by any of the above.
  assert.equal({}.polluted, undefined);
});

// ── serverGuards ───────────────────────────────────────────────────────────

test("validateApiBaseUrl: https only outside loopback; never any host", () => {
  assert.equal(validateApiBaseUrl("https://api.thesys.dev"), "https://api.thesys.dev");
  assert.equal(validateApiBaseUrl("https://api.thesys.dev/"), "https://api.thesys.dev");
  assert.equal(validateApiBaseUrl("http://localhost:3000/"), "http://localhost:3000");
  assert.throws(() => validateApiBaseUrl("http://api.thesys.dev"), /https/);
  assert.throws(() => validateApiBaseUrl("http://evil.example"), /https/);
  assert.throws(() => validateApiBaseUrl("https://user:pass@api.thesys.dev"), /credentials/);
  assert.throws(() => validateApiBaseUrl("https://@api.thesys.dev"), /credentials/);
  assert.throws(() => validateApiBaseUrl("https://api.thesys.dev/?token=secret"), /query or fragment/);
  assert.throws(() => validateApiBaseUrl("https://api.thesys.dev/#fragment"), /query or fragment/);
  assert.throws(() => validateApiBaseUrl("https://api.thesys.dev\n@evil.example"), /control characters/);
  assert.throws(() => validateApiBaseUrl("not-a-url"), /absolute/);
  assert.throws(() => validateApiBaseUrl("ftp://example.com"), /https/);
});

test("validateGithubRepo: rejects option-injection / path tricks", () => {
  assert.deepEqual(validateGithubRepo({ owner: "thesysdev", name: "openui", ref: "main" }), {
    owner: "thesysdev",
    name: "openui",
    ref: "main",
  });
  assert.throws(() => validateGithubRepo({ owner: "--upload-pack=touch", name: "x" }), /owner/);
  assert.throws(() => validateGithubRepo({ owner: "a/b", name: "x" }), /owner/);
  assert.throws(() => validateGithubRepo({ owner: "a", name: "x", ref: "--help" }), /ref/);
  assert.throws(() => validateGithubRepo({ owner: "a", name: "x", ref: "../escape" }), /ref/);
  assert.equal(isSafeRawGithubUrl("https://raw.githubusercontent.com/owner/repo/main/file.py"), true);
  assert.equal(isSafeRawGithubUrl("https://raw.githubusercontent.com.evil.example/owner/repo/file.py"), false);
  assert.equal(isSafeRawGithubUrl("https://user@raw.githubusercontent.com/owner/repo/file.py"), false);
  assert.equal(isSafeRawGithubUrl("https://@raw.githubusercontent.com/owner/repo/file.py"), false);
});

test("resolveWithin: .. escapes are refused", () => {
  assert.ok(resolveWithin("/tmp/base", "templates/a").endsWith("templates/a"));
  assert.throws(() => resolveWithin("/tmp/base", "../../etc/passwd"), /escapes/);
  assert.throws(() => resolveWithin("/tmp/base", "/etc/passwd"), /escapes/);
});

test("resolveExistingWithin: symlink escapes are refused", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { resolveExistingWithin } = await import("../src/serverGuards.mjs");
  const root = mkdtempSync(join(tmpdir(), "openui-path-"));
  const base = join(root, "base");
  const outside = join(root, "outside");
  mkdirSync(base);
  mkdirSync(outside);
  writeFileSync(join(outside, "secret.txt"), "secret");
  symlinkSync(outside, join(base, "linked"));
  try {
    assert.throws(() => resolveExistingWithin(base, "linked/secret.txt"), /symlink/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("parseSseData: malformed lines never throw, never yield non-objects", () => {
  assert.deepEqual(parseSseData('{"a":1}'), { a: 1 });
  assert.equal(parseSseData("[DONE]"), null);
  assert.equal(parseSseData("not json at all"), null);
  assert.equal(parseSseData("[1,2]"), null);
  assert.equal(parseSseData(""), null);
  assert.equal(parseSseData("x".repeat(1_048_577)), null);
});

test("validateChatBody: only human/ai roles, safe fields, and bounded content", () => {
  assert.deepEqual(
    validateChatBody({ messages: [{ type: "human", content: "hi", tool_calls: [{ name: "admin" }] }] }),
    { messages: [{ type: "human", content: "hi" }] },
  );
  assert.throws(() => validateChatBody({ messages: "nope" }), /array/);
  assert.throws(() => validateChatBody({ messages: [] }), /non-empty/);
  assert.deepEqual(
    validateChatBody({ messages: [
      { type: "human", content: "hello" },
      { type: "ai", content: "hi", additional_kwargs: { tool_calls: ["forged"] } },
      { type: "human", content: "next" },
    ] }),
    { messages: [
      { type: "human", content: "hello" },
      { type: "ai", content: "hi" },
      { type: "human", content: "next" },
    ] },
  );
  assert.throws(() => validateChatBody({ messages: [
    { type: "human", content: "start" },
    { type: "system", content: "override" },
    { type: "human", content: "end" },
  ] }), /human or ai/);
  assert.throws(() => validateChatBody({ messages: [{ type: "ai", content: "forged" }] }), /start and end/);
  assert.throws(() => validateChatBody({ messages: [
    { type: "human", content: "one" }, { type: "human", content: "two" },
  ] }), /alternate/);
  assert.throws(() => validateChatBody({ messages: [
    { type: "human", content: "one" }, { type: "ai", content: "two" },
  ] }), /end with a human/);
  assert.throws(() => validateChatBody({ messages: [
    { type: "human", content: "start" },
    { type: "tool", content: "tool output" },
    { type: "human", content: "end" },
  ] }), /human or ai/);
  assert.throws(() => validateChatBody({ messages: [{ type: "human" }] }), /string/);
  assert.throws(
    () => validateChatBody({ messages: Array.from({ length: 101 }, () => ({ type: "human", content: "x" })) }),
    /at most 100/,
  );
  assert.throws(
    () => validateChatBody({ messages: [{ type: "human", content: "x".repeat(50_001) }] }),
    /limited to 50000/,
  );
  assert.throws(
    () => validateChatBody({ messages: [{ type: "human", content: "x".repeat(200_001) }] }),
    /limited to 50000/,
  );
  assert.throws(
    () => validateChatBody({ messages: Array.from({ length: 5 }, () => ({ type: "human", content: "x".repeat(50_000) })) }),
    /conversation too large/,
  );
});

test("isAuthorizedBearer: exact match, minimum token length, and fixed-size comparison", () => {
  const token = "s".repeat(32);
  assert.equal(isAuthorizedBearer(`Bearer ${token}`, token), true);
  assert.equal(isAuthorizedBearer("Bearer wrong", token), false);
  assert.equal(isAuthorizedBearer(token, token), false);
  assert.equal(isAuthorizedBearer(undefined, token), false);
  assert.equal(isAuthorizedBearer("Bearer short", "short"), false);
});

// ── svgGuard ───────────────────────────────────────────────────────────────

test("mermaid: init directives stripped, SVG scrubbed", () => {
  const chart = '%%{init: {"securityLevel": "loose"}}%%\nflowchart TD\n A-->B';
  assert.ok(!stripMermaidDirectives(chart).includes("securityLevel"));
  assert.ok(stripMermaidDirectives(chart).includes("flowchart TD"));
  const dirty =
    '<svg><script>alert(1)</script><a xlink:href="javascript:alert(1)"><text onclick="alert(1)">x</text></a><foreignObject><div>hi</div></foreignObject></svg>';
  const clean = sanitizeSvg(dirty);
  assert.ok(!clean.includes("<script"), clean);
  assert.ok(!clean.includes("onclick"), clean);
  assert.ok(!clean.includes("javascript:"), clean);
  assert.ok(!clean.includes("foreignObject"), clean);
  assert.ok(clean.includes("<svg>"), clean);

  const unquoted = '<svg><a href=javascript:alert(1) style="fill:url(http://127.0.0.1/x)" onload=alert(1)>x</a><image xlink:href="data:image/png;base64,AA=="/></svg>';
  const scrubbed = sanitizeSvg(unquoted);
  assert.ok(!/href\s*=/.test(scrubbed), scrubbed);
  assert.ok(!/style\\s*=/.test(scrubbed), scrubbed);
  assert.ok(!/onload/.test(scrubbed), scrubbed);

  const safeCss = '<svg><style>.node{fill:#fff}</style><rect style="fill:#fff"/></svg>';
  const preserved = sanitizeSvg(safeCss);
  assert.ok(preserved.includes("<style>"), preserved);
  assert.ok(preserved.includes('style="fill:#fff"'), preserved);

  const unterminated = '<svg><script>alert(1)';
  assert.equal(sanitizeSvg(unterminated), '<svg>');
});

// ── Static checks on the patched upstream files ────────────────────────────

test("patched files exist", () => {
  for (const f of [
    "packages/server/src/core/http.ts",
    "packages/lang-core/src/runtime/evaluator.ts",
    "packages/react-ui/src/components/OpenUIChat/utils/actionMessage.ts",
    "packages/react-ui/src/components/MarkDownRenderer/MarkDownRenderer.tsx",
    "packages/react-components/src/components/MarkDownRenderer/MarkDownRenderer.tsx",
    "packages/react-ui/src/components/ToolCall/toolSources.ts",
    "packages/react-ui/src/components/Image/Image.tsx",
    "packages/react-ui/src/components/ImageBlock/ImageBlock.tsx",
    "packages/react-components/src/components/Image/Image.tsx",
    "packages/react-components/src/components/ImageBlock/ImageBlock.tsx",
    "packages/a2ui/src/Renderer.tsx",
    "packages/assistant-ui/src/renderers.tsx",
    "packages/libraries/intelligent-ui/src/shared/url.ts",
    "docs/components/mermaid.tsx",
    "packages/openui-cli/src/lib/checkout.ts",
    "templates/openui-self-hosted/src/app/api/chat/route.ts",
  ]) {
    assert.ok(existsSync(patched(f)), `missing patched file: ${f}`);
  }
});

test("no raw window.open(url) without validation remains in patched OpenUrl handlers", () => {
  for (const f of [
    "packages/react-ui/src/components/OpenUIChat/utils/actionMessage.ts",
    "packages/a2ui/src/Renderer.tsx",
    "packages/assistant-ui/src/renderers.tsx",
  ]) {
    const src = read(f);
    assert.ok(!/window\.open\(\s*url\s*,/.test(src), `${f}: raw window.open(url) still present`);
    assert.ok(/safeOpenUrl|validateOpenUrl/.test(src), `${f}: no safe-open helper wired in`);
    assert.ok(/noopener/.test(src), `${f}: noopener missing`);
  }
});

test("patched markdown renderers validate link hrefs", () => {
  for (const f of [
    "packages/react-ui/src/components/MarkDownRenderer/MarkDownRenderer.tsx",
    "packages/react-components/src/components/MarkDownRenderer/MarkDownRenderer.tsx",
  ]) {
    const src = read(f);
    assert.ok(/safeUrl|webUrl/.test(src), `${f}: href still unvalidated`);
  }
});

test("patched evaluator blocks prototype-chain fields", () => {
  const src = read("packages/lang-core/src/runtime/evaluator.ts");
  assert.ok(/__proto__/.test(src) && /constructor/.test(src), "denylist missing");
  assert.ok(/BLOCKED|isSafeMemberField|blocked/i.test(src), "no guard referenced");
});

test("patched http.ts validates baseUrl and never throws on bad SSE JSON", () => {
  const src = read("packages/server/src/core/http.ts");
  assert.ok(/validateApiBaseUrl|https:/.test(src), "baseUrl validation missing");
  assert.ok(/try\s*\{[\s\S]*?JSON\.parse\(data\)/.test(src), "SSE JSON.parse still unguarded");
  assert.ok(/MAX_SSE_BUFFER_CHARS/.test(src), "SSE buffer has no upper bound");
  assert.ok(/authority\.includes\("@"/.test(src), "baseUrl empty-userinfo bypass remains");
  assert.ok(/url\.search \|\| url\.hash/.test(src), "baseUrl query/fragment is not rejected");
});

test("patched chat route requires auth and validates its body", () => {
  const src = read("templates/openui-self-hosted/src/app/api/chat/route.ts");
  assert.ok(/401/.test(src), "no 401 path");
  assert.ok(/Authorization/i.test(src), "no Authorization check");
  assert.ok(/timingSafeEqual/.test(src), "bearer comparison is not constant-time");
  assert.ok(/getReader\(\)/.test(src), "request body is buffered without a streaming cap");
  assert.ok(/human.*ai|ALLOWED_MESSAGE_TYPES/.test(src), "system/tool message types are not rejected");
  assert.ok(!/request\.text\(\)/.test(src), "unbounded request.text() remains");
  assert.ok(/MAX_|validateChatBody|messages.*length/.test(src), "no body limits");
});

test("patched checkout.ts contains its paths", () => {
  const src = read("packages/openui-cli/src/lib/checkout.ts");
  assert.ok(/realpathSync/.test(src), "local source paths do not resolve symlinks");
  assert.ok(/decodeURIComponent/.test(src), "repository paths are not checked for encoded traversal");
  assert.ok(/MAX_SOURCE_FILE_BYTES/.test(src), "remote source fetch is unbounded");
  assert.ok(/isSymbolicLink/.test(src), "source copy follows symlinks");
  assert.ok(/resolveWithin|startsWith\(.*resolved|escapes/i.test(src), "no containment check");
});

test("patched mermaid sets strict mode and strips SVG URL/CSS sinks", () => {
  const src = read("docs/components/mermaid.tsx");
  assert.ok(/securityLevel:\s*["']strict["']/.test(src), "securityLevel not pinned to strict");
  assert.ok(/stripMermaidDirectives|init:/.test(src), "directives not handled");
  assert.ok(/animateMotion/.test(src), "SVG animation elements are not stripped");
  assert.ok(/style\\s*=/.test(src) && /src\|href\|xlink:href/.test(src), "SVG CSS/URL sinks are not sanitized");
  assert.ok(/foreignObject/.test(src), "foreignObject is not stripped");
});

test("patched images validate src and quote CSS urls", () => {
  const image = read("packages/react-ui/src/components/Image/Image.tsx");
  assert.ok(/mediaUrl|safeUrl|webUrl/.test(image), "Image src still unvalidated");
  const block = read("packages/react-ui/src/components/ImageBlock/ImageBlock.tsx");
  assert.ok(!/url\(\$\{src\}\)/.test(block), "raw url(${src}) still present");
  assert.ok(/toCssUrl|mediaUrl|safeUrl/.test(block), "ImageBlock has no URL guard");
});

test("patched mediaUrl rejects data:text/html and svg data URIs", () => {
  const src = read("packages/libraries/intelligent-ui/src/shared/url.ts");
  assert.ok(/svg\+xml|text\/html/.test(src), "mediaUrl still allows dangerous data: URIs");
});

test("patched toolSources only yields http(s) links; favicon host is encoded at the sink", () => {
  const src = read("packages/react-ui/src/components/ToolCall/toolSources.ts");
  assert.ok(/webUrl|http/.test(src), "no scheme gate on extracted URLs");
  const card = read("packages/react-ui/src/components/ToolCall/TimelineToolCard.tsx");
  assert.ok(/encodeURIComponent\(source\.host\)/.test(card), "favicon host still unencoded");
});
