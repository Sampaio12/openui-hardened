# PATCHES.md — every change vs upstream, file by file

Upstream: thesysdev/openui @ `73b7d49938b38d1df25f61ec31e1497953254399`
(v1.0.1). License of the fork: **MIT** (same as upstream — see `LICENSE`,
verbatim copy of the upstream license, © 2011–2024 Thesys Inc.).

How to apply: this fork is a *partial* tree, not a full clone (upstream is
430 MB / 5,460 files). Copy each file under `patched/` over the same path
in a checkout of the upstream commit, then copy
`packages/security-hardening/` to `packages/security-hardening/`.
`git diff` against the upstream commit will then show exactly the changes
below. Nothing else in upstream was modified.

## Patched files (22)

| File (same path upstream and in `patched/`) | Change | Finding |
| --- | --- | --- |
| `templates/openui-self-hosted/src/app/api/chat/route.ts` | + Bearer auth (`OPENUI_CHAT_TOKEN`, fail-closed 503 when unset), 1 MB body cap, message shape/size validation | H1 |
| `packages/react-ui/src/components/OpenUIChat/utils/actionMessage.ts` | `window.open(url)` → `safeOpenUrl(url)` | M1 |
| `packages/a2ui/src/Renderer.tsx` | + local `validateOpenUrl` (http(s) only); default `@OpenUrl` path validates before opening | M1 |
| `packages/assistant-ui/src/renderers.tsx` | + local `validateOpenUrl`; `@OpenUrl` validates before opening | M1 |
| `packages/react-ui/src/components/MarkDownRenderer/MarkDownRenderer.tsx` | link `href` via `safeUrl`; unsafe → plain text | M2 |
| `packages/react-components/src/components/MarkDownRenderer/MarkDownRenderer.tsx` | same, via `QuotableLink` | M2 |
| `packages/react-ui/src/components/ToolCall/toolSources.ts` | drop non-http(s) extracted URLs | M3 |
| `packages/react-ui/src/components/ToolCall/TimelineToolCard.tsx` | re-validate `href` at sink; `encodeURIComponent` favicon host; unsafe → text | M3 |
| `packages/server/src/core/http.ts` | + exported `validateApiBaseUrl` (https outside loopback, no creds); SSE `JSON.parse` guarded | M4 |
| `packages/lang-core/src/runtime/evaluator.ts` | Member/Index deny `__proto__`/`constructor`/`prototype` | M5 |
| `packages/react-ui/src/components/_shared/utils/safeUrl.ts` | + `mediaUrl` (raster `data:` only); `toCssUrl` validates as media | L1 |
| `packages/react-components/src/components/_shared/utils/safeUrl.ts` | same as above (second copy — upstream duplicates this file) | L1 |
| `packages/react-ui/src/components/Image/Image.tsx` | `src` via `mediaUrl`; unsafe → error state | L1 |
| `packages/react-ui/src/components/ImageBlock/ImageBlock.tsx` | `src` via `mediaUrl`; CSS background via `toCssUrl`; unsafe → nothing | L1 |
| `packages/react-components/src/components/Image/Image.tsx` | same as react-ui Image | L1 |
| `packages/react-components/src/components/ImageBlock/ImageBlock.tsx` | same as react-ui ImageBlock | L1 |
| `packages/libraries/intelligent-ui/src/shared/url.ts` | `mediaUrl`: raster `data:` images only; reject `data:text/html`, `data:image/svg+xml` | L2 |
| `docs/components/mermaid.tsx` | pin `securityLevel: "strict"`; strip `%%{init}%%` directives; scrub SVG before insertion | L3 |
| `packages/openui-cli/src/lib/checkout.ts` | `localSourcePath` containment check; owner/name charset validation | L4 |

## Copied unchanged (evidence of "verified safe")

| File | Why it is here |
| --- | --- |
| `packages/libraries/intelligent-ui/src/components/Math/Math.tsx` | KaTeX `trust: false` — verified safe, no change |
| `packages/lang-core/src/runtime/store.ts` | Map-backed store — no prototype pollution, no change |
| `packages/react-ui/src/components/AgentInterface/UserMessageContent.tsx` | Its URL allowlist is the model the other sinks were aligned to, no change |

## New files (written for this fork)

| File | What it is |
| --- | --- |
| `packages/security-hardening/src/urlGuard.mjs` | URL/media/CSS/open validators (zero deps) |
| `packages/security-hardening/src/memberGuard.mjs` | Evaluator member-access denylist |
| `packages/security-hardening/src/serverGuards.mjs` | API base-URL, GitHub repo, path containment, SSE, chat-body validators |
| `packages/security-hardening/src/svgGuard.mjs` | Mermaid directive stripper + SVG scrubber |
| `packages/security-hardening/tests/security.test.mjs` | 25 regression tests (plain `node --test`) |
| `packages/security-hardening/package.json`, `README.md` | Package metadata + docs |
| `AUDIT.md`, `HARDENING.md`, `PATCHES.md` (this file), `SECURITY.md`, `README.md`, `README-pt.md` | Docs |
| `LICENSE` | Verbatim copy of the upstream MIT license |

## Not included (deliberately)

The full upstream tree (430 MB) is not copied. To reproduce the audit,
clone `https://github.com/thesysdev/openui` and check out
`73b7d49938b38d1df25f61ec31e1497953254399`.
