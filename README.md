# OpenUI — Hardened Fork

> **Generative UI, with the security holes closed.**
> OpenUI is "The Open Standard for Generative UI" — a full-stack, framework-agnostic framework with a streaming-first language and first-party runtimes for React, Vue, Svelte and Angular. This fork keeps all of that and closes the security gaps a full code audit found — most of them exactly where **model output becomes UI**: links, images, opened tabs, the expression evaluator, and the self-hosted chat route that spends the owner's LLM key.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-25%2F25%20passing-brightgreen.svg)](#tests)
[![Dependencies](https://img.shields.io/badge/security--hardening-zero%20dependencies-brightgreen.svg)](#tests)

> **Original project: [OpenUI](https://github.com/thesysdev/openui) by [thesysdev](https://github.com/thesysdev)** — "The Open Standard for Generative UI". This is an **improved / hardened version by Marcelo Sampaio** ([@Sampaio12](https://github.com/Sampaio12)).
> Upstream: commit `73b7d49938b38d1df25f61ec31e1497953254399` (v1.0.1), audited 2026-12-05. License: **MIT** (same as upstream — see [LICENSE](LICENSE), © 2011–2024 Thesys Inc.).

## Why it matters

Generative UI renders **untrusted model output as a live interface**. Every link, image, opened tab and evaluated expression is a trust boundary — and in the upstream code, several of those boundaries were open: an unauthenticated route could spend the deployer's LLM key, and model-controlled URLs could reach `javascript:` schemes or leak the opener. This fork audits and hardens those boundaries, with every finding documented with file, line, and evidence.

## What was fixed

| # | Severity | Finding | Fix |
| --- | --- | --- | --- |
| H1 | **High** | Self-hosted chat route is an unauthenticated LLM proxy — anyone could spend the owner's key | Bearer auth (`OPENUI_CHAT_TOKEN`, fail-closed), 1 MB body cap, message validation |
| M1 | Medium | `@OpenUrl` opens model-controlled URLs raw — no scheme check, no `noopener` | Only validated `http(s)` URLs, always with `noopener,noreferrer` |
| M2 | Medium | Markdown links render model-controlled `href` unvalidated (React 18 does not block `javascript:` links) | `href` validated before rendering |
| M3 | Medium | Tool-result source links accept any scheme; favicon host not encoded | `http(s)` only; favicon host URL-encoded |
| M4 | Medium | Cloud client sends the Bearer key to any `baseUrl`, including plain `http`; a malformed SSE line can kill a stream | API key only over `https` (loopback `http` for dev); malformed SSE lines skipped, not fatal |
| M5 | Medium | DSL evaluator exposes `__proto__` / `constructor` / `prototype` | Prototype-chain member access denied |
| M6 | Medium | No prompt-injection trust boundary at the sinks | URL/image/state sinks hardened; residual risk documented |
| L1–L8 | Low | Raw image `src`, `data:text/html` media, Mermaid `securityLevel`, CLI path traversal, HtmlView `postMessage("*")`, `Object.assign` + `__proto__`, examples with `Access-Control-Allow-Origin: *` | Image `src` validated + CSS `url()` quoted/escaped; `data:text/html` + SVG data URIs rejected; Mermaid pinned to `strict` with directive stripping + SVG scrubbing; CLI path containment + repo validation; `postMessage` origin-checked; `__proto__` guarded; example CORS narrowed |

**Verified safe in the audit:** no `eval` / `new Function`, KaTeX with `trust: false`, no hardcoded secrets.

Details: [AUDIT.md](AUDIT.md) (findings with file:line and evidence),
[HARDENING.md](HARDENING.md) (fix-by-fix rationale),
[PATCHES.md](PATCHES.md) (exact file list vs upstream),
[SECURITY.md](SECURITY.md) (reporting + known limits).

## Layout (this is a partial tree, not a full clone)

Upstream is 430 MB / 5,460 files, so this repo ships only what changed plus the new code — see [PATCHES.md](PATCHES.md) for how to apply it to a checkout of the upstream commit.

```
patched/                      # 19 patched upstream files, same paths as upstream
packages/security-hardening/  # new zero-dependency validators + 25 tests
  src/urlGuard.mjs            # webUrl/mediaUrl/toCssUrl/openUrl
  src/memberGuard.mjs         # evaluator prototype-chain denylist
  src/serverGuards.mjs        # base-URL / repo / path / SSE / chat-body guards
  src/svgGuard.mjs            # Mermaid directive stripper + SVG scrubber
  tests/security.test.mjs     # regression tests (node --test)
AUDIT.md  HARDENING.md  PATCHES.md  SECURITY.md
README.md  README-pt.md  LICENSE (MIT, upstream)
```

## How to use the patches

1. Check out the upstream commit: `git clone https://github.com/thesysdev/openui.git && git checkout 73b7d49938b38d1df25f61ec31e1497953254399`
2. Copy the files under `patched/` over the matching paths in that checkout.
3. Copy `packages/security-hardening/` into `packages/`.
4. Set `OPENUI_CHAT_TOKEN` in the environment of the self-hosted chat route — requests without the Bearer token are rejected with 503 (fail-closed).
5. Run the regression tests below, then the upstream suite (`pnpm -r run test` + `tsc`).

## Tests

```bash
node --test packages/security-hardening/tests/security.test.mjs
# 25/25 tests passing — plain Node, zero dependencies.
# They import only the fork's own modules and read patched files as text;
# they never import or execute upstream code.
```

## Honest limitations

- The **upstream test suite was not executed**: the cloned tree failed an execution-risk check, so no `pnpm install`, build, or upstream test run was performed. A full `pnpm -r run test` + `tsc` pass is still required after applying these patches to a real checkout.
- Patched `.ts` files parse cleanly under Node's type-stripper; patched `.tsx` files were verified hunk-by-hunk (see AUDIT.md).
- Rate limiting on the chat route is still the deployer's job.
- Prompt injection is mitigated at the sinks, not eliminated (M6).

## Credits

- **Original project:** [OpenUI](https://github.com/thesysdev/openui) by thesysdev (MIT, © 2011–2024 Thesys Inc.)
- **Security audit & hardened version:** [Marcelo Sampaio Rego](https://github.com/Sampaio12)

## License

MIT — see [LICENSE](LICENSE), © 2011–2024 Thesys Inc.

## Author

**Marcelo Sampaio** ([@Sampaio12](https://github.com/Sampaio12)) — 3rd Sergeant, Brazilian Army · IT / Cybersecurity · Ethical hacking, Python, Linux, TypeScript.
