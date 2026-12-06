# @sampaio12/openui-security-hardening

Standalone security validators for the **openui-hardened** fork of
[OpenUI](https://github.com/thesysdev/openui). Pure functions, **zero
dependencies**, plain Node ≥ 20 — no build step, no framework imports.

## Modules

| Module | What it guards |
| --- | --- |
| `src/urlGuard.mjs` | LLM-controlled URLs: `webUrl`/`safeUrl` (http(s) only), `mediaUrl` (raster `data:` images only, no SVG/HTML), `toCssUrl` (quoted + escaped CSS), `openUrl` (validated + `noopener,noreferrer`) |
| `src/memberGuard.mjs` | openui-lang evaluator member access: `__proto__` / `constructor` / `prototype` are never readable |
| `src/serverGuards.mjs` | `validateApiBaseUrl` (https outside loopback, no embedded creds), `validateGithubRepo`, `resolveWithin` (path containment), `parseSseData` (never throws), `validateChatBody` + `isAuthorizedBearer` (chat route) |
| `src/svgGuard.mjs` | Mermaid: `stripMermaidDirectives`, `sanitizeSvg` (drops script/style/foreignObject, event handlers, dangerous hrefs) |

## Tests

```bash
node --test packages/security-hardening/tests/security.test.mjs
```

25 tests, all passing. They import **only** these modules and read the
patched upstream files as text for static assertions — they never import or
execute upstream code.

## Policy in one paragraph

Navigation sinks accept **absolute http(s) only**. Images accept http(s) or
raster `data:` URIs only. CSS URLs are always quoted and escaped, never
interpolated raw. The DSL evaluator never exposes the prototype chain.
Server-side, API keys only ever travel over https (loopback http for local
dev), git/URL inputs are charset-validated, filesystem reads are contained
in their base directory, and one malformed SSE line can never kill a stream.
