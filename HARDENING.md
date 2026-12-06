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

- `Authorization: Bearer <OPENUI_CHAT_TOKEN>` is now required; the token
  comes from the `OPENUI_CHAT_TOKEN` env var. Comparison is length-checked
  and constant-time-ish (xor accumulation).
- **Fail closed:** if `OPENUI_CHAT_TOKEN` is unset, the route answers
  `503` instead of serving the world.
- Body capped at 1 MB; `messages` validated (non-empty array, ≤ 100
  messages, ≤ 200k chars total, `{type, content}` strings).
- **Still to do (deployer):** rate limiting. Add a per-IP limiter in
  middleware or put the deployment behind Vercel/Cloudflare WAF rules.
  The same treatment should be applied to the `examples/*/backend`
  chat routes (AUDIT.md L8) before any of them is deployed.

## M1 — @OpenUrl opens model-controlled URLs raw (Medium)

**Files:** `patched/packages/react-ui/src/components/OpenUIChat/utils/actionMessage.ts`,
`patched/packages/a2ui/src/Renderer.tsx`,
`patched/packages/assistant-ui/src/renderers.tsx`

- `react-ui`: `runChatAction` now routes through the existing `safeOpenUrl`
  (http(s)-only + `noopener,noreferrer`). This was the worst site: no
  validation **and** no `noopener` (reverse tabnabbing).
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

- New exported `validateApiBaseUrl`: absolute http(s) URL; plain `http`
  only for loopback hosts; no embedded credentials. `createCloudApi`
  throws `invalid_input` otherwise — previously any string was accepted.
- `stream()`: a malformed SSE `data:` line is skipped instead of throwing
  out of the generator and killing the stream.

## M5 — Evaluator exposes the prototype chain (Medium)

**File:** `patched/packages/lang-core/src/runtime/evaluator.ts`

- Member and Index access deny `__proto__` / `constructor` / `prototype`
  (case- and whitespace-insensitive) and read `null` instead. Array
  pluck and `length` behaviour are unchanged. The state store itself was
  verified safe (Map-backed) and is copied unchanged as evidence.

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
  `data:` images only). `Image` renders an error state for unsafe `src`;
  `ImageBlock` renders nothing, and its CSS background now uses the
  quoted/escaped `toCssUrl` instead of `` url(${src}) ``.
- `toCssUrl` now validates as media (so a legit `data:image/*` background
  still works) instead of as a navigation URL.

## L2 — mediaUrl allowed any data: URI (Low)

**File:** `patched/packages/libraries/intelligent-ui/src/shared/url.ts`

- `mediaUrl` now accepts only `data:image/{png,jpg,gif,webp,avif,bmp,ico};base64,…`.
  `data:text/html` and `data:image/svg+xml` are rejected.

## L3 — Mermaid: implicit securityLevel + raw SVG (Low)

**File:** `patched/docs/components/mermaid.tsx`

- `securityLevel: "strict"` pinned explicitly; `%%{init: …}%%` directives
  stripped before render (the first attempt used `[^}]*`, which can never
  match JSON bodies — fixed to a non-greedy `[\s\S]*?`, caught by the
  regression tests); rendered SVG scrubbed (script/style/foreignObject,
  event handlers, dangerous hrefs) before `dangerouslySetInnerHTML`.

## L4 — CLI path traversal + repo validation (Low)

**File:** `patched/packages/openui-cli/src/lib/checkout.ts`

- `localSourcePath` resolves the path and rejects anything outside
  `OPENUI_SOURCE_DIR`.
- `resolveSourceRepo` validates owner/name against the GitHub charset.
  The git `ref` is fixed to `main`/`HEAD` and needs no validation; if a
  caller-supplied ref is ever added, gate it the same way.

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
