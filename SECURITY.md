# Security Policy

## What this fork is

A hardened fork of [OpenUI](https://github.com/thesysdev/openui) by
thesysdev, improved by Marcelo Sampaio Rego ([@Sampaio12](https://github.com/Sampaio12)).
See [AUDIT.md](AUDIT.md) for the findings and [HARDENING.md](HARDENING.md)
for the fixes. License: MIT (same as upstream).

## Reporting a vulnerability

**Do not report vulnerabilities through public GitHub issues.**

- For vulnerabilities in the **original OpenUI code**, follow upstream's
  policy: use GitHub's Security Advisory "Report a Vulnerability" tab on
  [thesysdev/openui](https://github.com/thesysdev/openui).
- For vulnerabilities in **this fork's own additions** (the patches in
  `patched/` and `packages/security-hardening/`), open a private security
  advisory on this fork's repository, or contact the maintainer through
  the profile at https://github.com/Sampaio12.

Include: the affected file and version/commit, steps to reproduce, and
the impact you see. No proof-of-concept against a live deployment, please.

## Known limitations (honest scope)

- The upstream test suite was **not** executed in this audit (the cloned
  tree failed an execution-risk check, so no install/build/test run was
  performed on upstream code). The fork's own 25 regression tests pass
  under plain `node --test`; a full `pnpm -r run test` + `tsc` pass is
  still required after applying the patches to a real checkout.
- The self-hosted chat route now requires `OPENUI_CHAT_TOKEN`, but **rate
  limiting is still the deployer's job** (see HARDENING.md H1).
- Prompt injection (AUDIT.md M6) is mitigated at the URL/image/state
  choke points, not eliminated: model output can still steer the model
  toward legitimate-looking actions. Treat model output as untrusted
  input, and require human confirmation for irreversible actions.
- No dependency CVE audit was performed; no CVE claims are made here.
