# OpenUI — Hardened Fork

> **Original project: [OpenUI](https://github.com/thesysdev/openui) by
> [thesysdev](https://github.com/thesysdev)** — "The Open Standard for
> Generative UI". This is an **improved / hardened version by Marcelo
> Sampaio** ([@Sampaio12](https://github.com/Sampaio12)).
> Upstream: commit `73b7d49938b38d1df25f61ec31e1497953254399` (v1.0.1),
> audited 2026-12-05. License: **MIT** (same as upstream — see
> [LICENSE](LICENSE), © 2011–2024 Thesys Inc.).

OpenUI is a full-stack, framework-agnostic Generative UI framework with a
streaming-first language and first-party runtimes for React, Vue, Svelte
and Angular. This fork keeps all of that and closes the security gaps a
full code audit found — most of them in the places where **model output
becomes UI**: links, images, opened tabs, the expression evaluator, and
the self-hosted chat route that spends the owner's LLM key.

## What was fixed

| # | Severity | Fix |
| --- | --- | --- |
| H1 | High | Self-hosted chat route: Bearer auth (`OPENUI_CHAT_TOKEN`, fail-closed), body caps, message validation |
| M1 | Medium | `@OpenUrl` now opens only validated http(s) URLs, always with `noopener,noreferrer` |
| M2 | Medium | Markdown links validate `href` first (React 18 doesn't block `javascript:` links) |
| M3 | Medium | Tool-result source links accept http(s) only; favicon host is URL-encoded |
| M4 | Medium | Cloud client: API key only over https (loopback http for dev); malformed SSE lines can't kill a stream |
| M5 | Medium | Expression evaluator can no longer read `__proto__` / `constructor` / `prototype` |
| M6 | Medium | Prompt-injection choke points hardened (URL/image/state sinks); residual risk documented |
| L1–L4 | Low | Image `src` validated + CSS `url()` quoted/escaped; `data:text/html` + SVG data URIs rejected; Mermaid `securityLevel` pinned to `strict` with directive stripping + SVG scrubbing; CLI path containment + repo validation |

Details: [AUDIT.md](AUDIT.md) (findings with file:line and evidence),
[HARDENING.md](HARDENING.md) (fix-by-fix rationale),
[PATCHES.md](PATCHES.md) (exact file list vs upstream),
[SECURITY.md](SECURITY.md) (reporting + known limits).

## Layout (this is a partial tree, not a full clone)

Upstream is 430 MB / 5,460 files, so this repo ships only what changed
plus the new code — see [PATCHES.md](PATCHES.md) for how to apply it to a
checkout of the upstream commit.

```
patched/                      # patched upstream files, same paths as upstream
packages/security-hardening/  # new zero-dependency validators + 25 tests
  src/urlGuard.mjs            # webUrl/mediaUrl/toCssUrl/openUrl
  src/memberGuard.mjs         # evaluator prototype-chain denylist
  src/serverGuards.mjs        # base-URL / repo / path / SSE / chat-body guards
  src/svgGuard.mjs            # Mermaid directive stripper + SVG scrubber
  tests/security.test.mjs     # regression tests (node --test)
AUDIT.md  HARDENING.md  PATCHES.md  SECURITY.md
README.md  README-pt.md  LICENSE (MIT, upstream)
```

## Tests

```bash
node --test packages/security-hardening/tests/security.test.mjs
# 25 tests, all passing — plain Node, zero dependencies.
# They import only the fork's own modules and read patched files as text;
# they never import or execute upstream code.
```

## Honest limitations

- The **upstream test suite was not executed**: the cloned tree failed an
  execution-risk check, so no `pnpm install`, build, or upstream test run
  was performed. A full `pnpm -r run test` + `tsc` pass is still required
  after applying these patches to a real checkout.
- Patched `.ts` files parse cleanly under Node's type-stripper; patched
  `.tsx` files were verified hunk-by-hunk (see AUDIT.md).
- Rate limiting on the chat route is still the deployer's job.
- Prompt injection is mitigated at the sinks, not eliminated (M6).

## Credits

- **Original project:** OpenUI by thesysdev —
  https://github.com/thesysdev/openui
- **Hardened version:** Marcelo Sampaio Rego —
  https://github.com/Sampaio12
- License: MIT, © 2011–2024 Thesys Inc. (see [LICENSE](LICENSE)).
