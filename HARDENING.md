# Hardening — what changed vs upstream and why

Upstream: thesysdev/openui @ `73b7d49938b38d1df25f61ec31e1497953254399`
(v1.0.1, MIT). Every fix below maps to a finding in [AUDIT.md](AUDIT.md).
Patched files live in [`patched/`](patched/) (same paths as upstream);
the new standalone validators live in
[`packages/security-hardening/`](packages/security-hardening/).

Design rule for all fixes: **fail closed, keep the happy path working**.
A rejected URL renders as plain text / nothing — never as a broken link
that still navigates somewhere.

## H1 — Unauthenticated LLM proxy in the self-hosted template (High)

**File:** `patched/templates/openui-self-hosted/src/app/api/chat/route.ts`

- `Authorization: Bearer <OPENUI_CHAT_TOKEN>` is required; tokens must be
  32–256 characters and are compared with Node's `timingSafeEqual`.
- **Fail closed:** unset or undersized tokens return `503`.
- The body is read as a stream with a hard 1 MiB byte cap (not buffered
  first); compressed bodies and non-JSON content types are rejected.
- Only alternating `human`/`ai` history ending in a human turn is accepted;
  `system`/`developer`/`tool` roles are rejected and extra message fields
  (`tool_calls`, metadata, IDs) are stripped. Each message is capped at
  50k chars, total history at 200k, and message count at 100.
- **Still to do (deployer):** distributed per-IP rate limiting at the edge
  (Vercel/Cloudflare WAF or equivalent). Client-supplied AI history is not
  cryptographically authenticated; never use it as authorization evidence.
  Sensitive tool workflows need server-persisted/signed history. The same
  rate-limit/auth treatment must be applied to `examples/*/backend` before
  public deployment.

## M1 — @OpenUrl opens model-controlled URLs raw (Medium)

**Files:** `patched/packages/react-ui/src/components/OpenUIChat/utils/actionMessage.ts`,
`patched/packages/a2ui/src/Renderer.tsx`,
`patched/packages/assistant-ui/src/renderers.tsx`

- `react-ui`: `runChatAction` now routes through `safeOpenUrl`
  (absolute http(s)-only, no userinfo, always `_blank` + `noopener,noreferrer`).
  This was the worst site: no validation **and** no `noopener` (reverse tabnabbing).
- `a2ui` / `assistant-ui`: same policy via a local `validateOpenUrl`
  (those packages don't import `react-ui`'s `_shared` utils; if the
  packages are ever consolidated, delete the copies and import the shared
  one). Note: a custom `onOpenUrl` handler in a2ui still receives the raw
  URL — that handler is developer code, not the framework default.

## M2 — Markdown links render model-controlled hrefs (Medium)

**Files:** `patched/packages/react-ui/.../MarkDownRenderer/MarkDownRenderer.tsx`,
`patched/packages/react-components/.../MarkDownRenderer/MarkDownRenderer.tsx`

- Link `href` now passes through `safeUrl` (http(s) only). Unsafe links
  render as plain `<span>` text. `rel="noopener noreferrer"` was already
  present and is kept. Raw HTML in markdown was already escaped
  (no `rehype-raw`) — unchanged.

## M3 — Tool-result source links accept any scheme (Medium)

**Files:** `patched/packages/react-ui/src/components/ToolCall/toolSources.ts`,
`patched/packages/react-ui/src/components/ToolCall/TimelineToolCard.tsx`

- `extractNumberedLinks` drops non-http(s) URLs at extraction time.
- `TimelineToolCard` re-validates at the sink (`safeUrl`) and renders
  unsafe entries as text; the favicon `domain=` parameter is now
  `encodeURIComponent`d (it comes from tool text).

## M4 — API key sent to any baseUrl; SSE crash (Medium)

**File:** `patched/packages/server/src/core/http.ts`

- Exported `validateApiBaseUrl`: absolute http(s) URL; plain `http` only
  for exact loopback hosts; rejects userinfo (including empty userinfo),
  query strings and fragments. `createCloudApi` throws `invalid_input`
  otherwise — previously any string was accepted.
- `stream()`: malformed SSE `data:` lines are skipped, and the buffered
  SSE data is capped at 1 MiB so a server cannot force unbounded line growth.

## M5 — Evaluator exposes the prototype chain (Medium)

**File:** `patched/packages/lang-core/src/runtime/evaluator.ts`

- Member and Index access reject prototype mutators and Object prototype
  methods, coerce the field only once, and read only own data properties.
  Inherited properties, getters, and function-valued properties are hidden.
  Array pluck and `length` behaviour remain available for data properties.

## M6 — Prompt-injection trust boundary (Medium, architectural)

No single code patch fixes this; the fork adds the enforceable parts and
documents the rest:

- The `@OpenUrl` and link/image sinks above are now the choke points:
  even a successfully injected model output can only navigate to http(s)
  URLs, load http(s)/raster images, or set state — it cannot run script
  in the host origin, open `javascript:`/`data:` pages, or read the
  prototype chain.
- `ownSteps` (upstream, kept) already stops data posing as custom actions.
- **Still open:** model instructions that arrive inside tool results or
  fetched pages can still steer the model to *call* legitimate-looking
  actions (e.g. `@OpenUrl` to a phishing https page, `@Set` to corrupt
  state). Recommended follow-ups for the app developer: mark tool content
  as untrusted in the system prompt, require user confirmation for
  `@OpenUrl` to hosts outside an allowlist, and never let model output
  drive irreversible actions without a human step.

## L1 — Image src rendered raw, incl. unquoted CSS url() (Low)

**Files:** `patched/packages/react-ui/.../Image/Image.tsx`,
`ImageBlock.tsx`; same pair under `patched/packages/react-components/...`

- New `mediaUrl` in both copies of `_shared/utils/safeUrl.ts` (raster
  `data:` images only; rejects known local/private literal hosts and credentials).
  `Image` renders an error state for unsafe `src`;
  `ImageBlock` renders nothing, and its CSS background now uses the
  quoted/escaped `toCssUrl` instead of `` url(${src}) ``.
- `toCssUrl` now validates as media (so a legit `data:image/*` background
  still works) instead of as a navigation URL.

## L2 — mediaUrl allowed any data: URI (Low)

**File:** `patched/packages/libraries/intelligent-ui/src/shared/url.ts`

`mediaUrl` blocks localhost/private/link-local/metadata literal destinations
  (including mapped IPv6 and common transition ranges), and accepts only
  bounded (2 MiB) raster data URIs: png, jpeg, gif, webp, avif, bmp, ico.
  `data:text/html` and `data:image/svg+xml` are rejected. Hostnames that
  resolve privately cannot be detected synchronously in the browser; use a
  controlled image proxy if untrusted hostnames must be supported.

## L3 — Mermaid: implicit securityLevel + raw SVG (Low)

**File:** `patched/docs/components/mermaid.tsx`

- `securityLevel: "strict"` pinned explicitly; `%%{init: …}%%` directives
  stripped before render; rendered SVG scrubbed before
  `dangerouslySetInnerHTML`: active/embedded elements and animation,
  event handlers and all src/href attributes (quoted or unquoted) are removed;
  style blocks/attributes are retained only when they contain no URL or
  executable CSS constructs. Mermaid strict mode and DOMPurify remain the
  primary sanitizer.

## L4 — CLI path traversal + repo validation (Low)

**File:** `patched/packages/openui-cli/src/lib/checkout.ts`

- `localSourcePath` checks real filesystem paths, rejecting symlink escapes.
- Repository paths reject dot segments, encoded traversal, encoded
  separators, NULs, and Windows drive prefixes; raw GitHub URL segments are
  encoded individually.
- Source fetches are capped at 10 MiB and Git stdout/stderr at 1 MiB.
  Directory copies skip symlinks.
- `resolveSourceRepo` validates owner/name against the GitHub charset.
  The git `ref` is fixed to `main`/`HEAD` and needs no validation.

## L5 / L6 / L7 / L8 — documented, minimal or no code change

- **L5 (HtmlView):** no code change — sandbox + CSP were verified strong.
  Residual notes (wildcard `postMessage` target, `img-src https:`) are in
  AUDIT.md for a future pass.
- **L6:** `safeUrl`'s stale `sanitizeSvg` reference is noted; the new
  `mediaUrl` lives in the same file so the policy stops drifting apart.
- **L7 (`Object.assign` + `__proto__`):** inputs are local template
  overlays / developer `.env` files. No patch — recorded so a future
  change that feeds remote JSON into those merges knows the constraint.
- **L8 (examples `Access-Control-Allow-Origin: *`):** examples are
  intentionally left as-is (they are local demos); H1's note covers
  deployment. Do not deploy the example backends publicly unchanged.

## Verified safe, kept as-is (with copies as evidence)

- `patched/packages/libraries/intelligent-ui/src/components/Math/Math.tsx`
  — KaTeX with `trust: false`; no change.
- `patched/packages/lang-core/src/runtime/store.ts` — Map-backed store;
  no change.
- `patched/packages/react-ui/src/components/AgentInterface/UserMessageContent.tsx`
  — its `sanitizeUrl`/`buildDataUri` allowlist is the model the other
  sinks were aligned to; no change.
- `patched/packages/react-ui/src/components/_shared/utils/safeUrl.ts`
  — upstream's own good util, extended (not replaced) with `mediaUrl`.
