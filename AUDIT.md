# Security Audit — OpenUI (thesysdev/openui)

**Audited by:** Marcelo Sampaio Rego ([@Sampaio12](https://github.com/Sampaio12))
**Date:** 2026-12-05
**Upstream commit:** `73b7d49938b38d1df25f61ec31e1497953254399`
(`feat(intelligent-ui-swift): the Intelligent UI library for SwiftUI (#1811)`)
**Upstream version:** 1.0.1 · **License:** MIT © 2011–2024 Thesys Inc.
**Scope:** full monorepo read (3,430 TypeScript/JavaScript source files,
430 MB incl. `.git`), focused on the areas in the task: XSS/HTML injection,
prompt injection, SSRF, prototype pollution, ReDoS, dependencies, secrets,
CORS/auth, eval/dynamic code, path traversal, input validation.

**Method:** read-only source review (`grep`/`read` only). No upstream code
was executed: no `pnpm install`, no build, no upstream test run (see
"Limitations"). Every finding below was verified in the code; anything not
verified is listed under "Checked and found safe / not confirmed".

## Findings

| ID | Severity | Finding | Location |
| --- | --- | --- | --- |
| H1 | **High** | Unauthenticated LLM proxy: self-hosted chat route has no auth, no rate limit, no body validation — anyone reaching a deployment spends the owner's LLM key | `templates/openui-self-hosted/src/app/api/chat/route.ts:12-27` |
| M1 | Medium | `@OpenUrl` opens model-controlled URLs raw: `window.open(url, "_blank")` with no scheme check and no `noopener` (reverse tabnabbing + `javascript:`/`data:text/html` navigation). Same root cause with `noopener` but no validation in a2ui + assistant-ui | `packages/react-ui/src/components/OpenUIChat/utils/actionMessage.ts:28`; `packages/a2ui/src/Renderer.tsx:111`; `packages/assistant-ui/src/renderers.tsx:125` |
| M2 | Medium | Markdown links render model-controlled `href` unvalidated. React 18 (allowed by the `^18.3.1 \|\| ^19.0.0` catalog range) does not block `javascript:` hrefs; `data:text/html` links work on every version | `packages/react-ui/src/components/MarkDownRenderer/MarkDownRenderer.tsx:68-76`; `packages/react-components/src/components/MarkDownRenderer/MarkDownRenderer.tsx:129-138` |
| M3 | Medium | Tool-result source links accept any scheme (`new URL()` with no scheme gate) and render as clickable hrefs; tool output is attacker-influenced text. Bonus: the `Source:` host is interpolated into the favicon URL without encoding | `packages/react-ui/src/components/ToolCall/toolSources.ts:61-77`; `packages/react-ui/src/components/ToolCall/TimelineToolCard.tsx:17,22` |
| M4 | Medium | Cloud client sends the Bearer API key to any `baseUrl`, including plain `http://` to any host (no scheme/host validation). Also: `stream()` lets one malformed SSE line throw and kill the whole stream | `packages/server/src/core/http.ts:104-110` (base), `:153` (`JSON.parse(data)`) |
| M5 | Medium | DSL evaluator exposes the prototype chain: Member/Index access has no denylist, so `$x.__proto__`, `$x.constructor`, `$x.prototype` are readable from model-crafted expressions (read-only exposure — the DSL has no method-call node, so not RCE) | `packages/lang-core/src/runtime/evaluator.ts:252-272` |
| M6 | Medium | Prompt-injection trust boundary missing (architectural): model output is executed as UI + actions (`@OpenUrl`, `@Set`, custom actions) with no marker distinguishing trusted instructions from untrusted tool/page content. No injection/untrusted-content guard was found in `lang-core`, `server` or `langchain` (grep for `prompt.injection|untrusted|ignore.*instruction`: zero hits) | architecture-wide; see HARDENING.md M6 |
| L1 | Low | `Image`/`ImageBlock` render model-controlled `src` raw, including an **unquoted** `` url(${src}) `` CSS interpolation | `packages/react-ui/src/components/Image/Image.tsx:46`; `packages/react-ui/src/components/ImageBlock/ImageBlock.tsx:37,42`; same in `packages/react-components/src/components/Image/Image.tsx:35`, `ImageBlock.tsx:38,44` |
| L2 | Low | `mediaUrl` allows **any** `data:` URI, including `data:text/html` and `data:image/svg+xml` (SVG can carry script/event handlers). Currently only used as `<img src>` (scripts don't run there), but unsafe if reused as a link/iframe src | `packages/libraries/intelligent-ui/src/shared/url.ts:24-30` |
| L3 | Low | Docs Mermaid component relies on mermaid's implicit default `securityLevel` (verified default is `strict`) and injects raw SVG via `dangerouslySetInnerHTML`; diagram text can carry `%%{init: ...}%%` directives | `docs/components/mermaid.tsx:19-39` |
| L4 | Low | CLI `localSourcePath` joins paths without a containment check (`..` escapes `OPENUI_SOURCE_DIR`). Gated by `OPENUI_DEBUG` + env var, so local-dev only. Git `ref` is fixed to `main`/`HEAD` today, but owner/name were interpolated into URLs/`git remote add` without charset validation | `packages/openui-cli/src/lib/checkout.ts:46-57,150,174` |
| L5 | Low | HtmlView iframe reporter uses `postMessage(..., "*")`; CSP allows `img-src https:` (tracking pixels) and `connect-src` to CDNs. The sandbox (`allow-scripts` only, opaque origin) + CSP are otherwise strong — residual, defence-in-depth only | `packages/libraries/intelligent-ui/src/components/HtmlView/HtmlView.tsx:45,90-97` |
| L6 | Low | `safeUrl`'s doc comment references a `sanitizeSvg` in `MermaidDiagram/utils` that does not exist in the repo (stale doc), and the URL policy is duplicated in `react-ui` and `react-components` (drift risk) | `packages/react-ui/src/components/_shared/utils/safeUrl.ts:4`; `packages/react-components/src/components/_shared/utils/safeUrl.ts` |
| L7 | Low | `Object.assign` merges of overlay/env JSON (`__proto__` keys would re-point the target object's prototype). Inputs are local template overlays / developer `.env` files, not remote data — local/trusted scope only | `packages/openui-cli/src/lib/scaffold/package-json.ts:41-43`; `packages/openui-cli/src/lib/env.ts:30` |
| L8 | Low | Examples ship `Access-Control-Allow-Origin: *` on chat backends that forward to an LLM key; fine for a local demo, dangerous if deployed as-is | `examples/app-frameworks/react-native/backend/src/app/api/chat/route.ts:80,112,123`; `examples/app-frameworks/lynx/backend/src/app/api/chat/route.ts:12` |

## Checked and found safe (do NOT report as vulnerabilities)

- **No `eval` / `new Function` / dynamic code execution** anywhere in
  `packages/` (only `defineFunction`, the DSL's function-registry helper).
- **KaTeX (`Math.tsx`)**: `trust: false`, `throwOnError: false` — KaTeX
  escapes its input; `\href`/`\includegraphics` disabled. Safe as-is.
- **HtmlView sandbox**: `sandbox="allow-scripts"` only (opaque origin, no
  `allow-same-origin`), strict CSP, `referrerPolicy="no-referrer"`, height
  messages validated by `event.source` + type + finite range. Strong.
- **State store (`lang-core/src/runtime/store.ts`)**: `Map`-backed;
  `Object.fromEntries` creates *own* `__proto__` properties, so
  `Set("__proto__", …)` does **not** pollute `Object.prototype`.
- **Evaluator `Obj` literals**: built with `Object.fromEntries` — same,
  no pollution. `ownSteps` WeakSet stops data posing as custom actions.
- **No hardcoded secrets**: grep for `sk-…`, `AKIA…`, `ghp_…`, `xox…`
  across the repo: zero hits. The PostHog key in
  `packages/lang-core/src/telemetry/shared.ts:13` (`phc_…`) is a *public*
  client-side analytics key by design, not a secret. `.env` files present
  are `.env.example` templates only.
- **`get-weather` tools** (both templates): fixed hosts, `searchParams`
  encoding — no SSRF.
- **CLI process runner**: `cross-spawn` without a shell; `git` spawned
  with an argv array, `GIT_TERMINAL_PROMPT=0`, timeouts. No shell injection.
- **Markdown rendering**: `react-markdown` without `rehype-raw` — raw HTML
  in markdown is escaped, not rendered.
- **Telemetry**: runtime telemetry is opt-in (`OPENUI_RUNTIME_TELEMETRY_ENABLED`)
  and honours `DO_NOT_TRACK` / `OPENUI_TELEMETRY_DISABLED`.
- **Dependencies**: `pnpm.overrides` already pin `postcss >= 8.5.10` and
  `uuid ^11.1.1` (past CVEs). No `npm audit` was run (see Limitations), so
  no CVE claims are made here.

## Not confirmed / out of scope for this audit

- **Dependency CVEs**: no lockfile audit was executed (would require
  installing/network-auditing the upstream tree). `next` is `16.2.6` (docs)
  / `^16.3.x` (templates); no vulnerability is claimed for any version.
- **ReDoS**: no nested-quantifier / catastrophic-backtracking regex was
  found in `lang-core`, `server` or `react-ui` (parser regexes reviewed,
  incl. `parser.ts:706` `new RegExp` — its input is restricted to `\$\w+`
  by the preceding match). No proof of absence for the whole tree.
- **CORS in the Cloud API**: the server SDK is a client library; CORS
  policy lives server-side at Thesys, not in this repo.

## Limitations (read before reusing these results)

1. **The upstream test suite was NOT executed.** The cloned tree failed an
   execution-risk check, so no `pnpm install`, build, or upstream test run
   was performed — installing the monorepo would execute its install/build
   scripts. The fork's own tests (25/25, plain `node --test`, zero
   dependencies, no upstream imports) are the executed verification; see
   `packages/security-hardening/tests/security.test.mjs`.
2. **Patched files were verified by syntax parsing + review, not by a
   full `tsc` build.** All patched `.ts` files parse cleanly under Node's
   type-stripper; patched `.tsx` files were verified hunk-by-hunk (the
   naive JSX balance check false-positives on generics/arrow functions,
   so it is not cited as evidence). A full `pnpm -r run test` + `tsc`
   pass is still required after applying this fork to a real checkout.
3. This audit is a **code review**, not a penetration test: no live
   deployment was attacked, and runtime behaviour (e.g. whether a
   `javascript:` link actually fires in a given React version) is stated
   from the code + framework behaviour, not from a live exploit.
