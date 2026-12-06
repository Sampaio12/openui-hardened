# OpenUI — Fork Hardened (Endurecido)

> **Generative UI, com as falhas de segurança fechadas.**
> O OpenUI é "The Open Standard for Generative UI" — um framework full-stack de Generative UI, agnóstico a framework, com linguagem streaming-first e runtimes oficiais para React, Vue, Svelte e Angular. Este fork mantém tudo isso e fecha as brechas que uma auditoria completa de código encontrou — a maioria exatamente onde a **saída do modelo vira interface**: links, imagens, abas abertas, o avaliador de expressões e a rota de chat self-hosted que gasta a chave de LLM do dono da implantação.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-25%2F25%20passando-brightgreen.svg)](#testes)
[![Dependencies](https://img.shields.io/badge/security--hardening-zero%20dependências-brightgreen.svg)](#testes)

> **Projeto original: [OpenUI](https://github.com/thesysdev/openui), da [thesysdev](https://github.com/thesysdev)** — "The Open Standard for Generative UI". Esta é uma **versão melhorada / endurecida por Marcelo Sampaio** ([@Sampaio12](https://github.com/Sampaio12)).
> Upstream: commit `73b7d49938b38d1df25f61ec31e1497953254399` (v1.0.1), auditado em 05/12/2026. Licença: **MIT** (a mesma do upstream — ver [LICENSE](LICENSE), © 2011–2024 Thesys Inc.).

## Por que importa

Generative UI renderiza **saída de modelo não confiável como interface viva**. Cada link, imagem, aba aberta e expressão avaliada é uma fronteira de confiança — e, no código original, várias dessas fronteiras estavam abertas: uma rota sem autenticação podia gastar a chave de LLM de quem implantou, e URLs controladas pelo modelo podiam chegar a esquemas `javascript:` ou vazar o opener. Este fork audita e endurece essas fronteiras, com cada achado documentado com arquivo, linha e evidência.

## O que foi corrigido

| # | Severidade | Achado | Correção |
| --- | --- | --- | --- |
| H1 | **Alta** | Rota de chat self-hosted é um proxy de LLM sem autenticação — qualquer um podia gastar a chave do dono | Autenticação Bearer (`OPENUI_CHAT_TOKEN`, falha fechada), limite de 1 MB no corpo, validação das mensagens |
| M1 | Média | `@OpenUrl` abre URLs controladas pelo modelo sem checar esquema nem `noopener` | Só URLs `http(s)` validadas, sempre com `noopener,noreferrer` |
| M2 | Média | Links em Markdown renderizam `href` controlado pelo modelo sem validação (o React 18 não bloqueia links `javascript:`) | `href` validado antes de renderizar |
| M3 | Média | Links de fontes de ferramentas aceitam qualquer esquema; host do favicon sem encode | Só `http(s)`; host do favicon com encode |
| M4 | Média | Cliente cloud envia a chave Bearer para qualquer `baseUrl`, inclusive `http` sem criptografia; uma linha SSE malformada pode matar o stream | Chave de API só via `https` (`http` só em loopback para dev); linhas SSE malformadas são ignoradas, não fatais |
| M5 | Média | Avaliador DSL expõe `__proto__` / `constructor` / `prototype` | Acesso a membros da prototype chain negado |
| M6 | Média | Sem fronteira de confiança contra prompt injection nos sinks | Sinks de URL/imagem/estado endurecidos; risco residual documentado |
| L1–L8 | Baixa | `src` de imagem cru, mídia `data:text/html`, `securityLevel` do Mermaid, travessia de caminho no CLI, `postMessage("*")` no HtmlView, `Object.assign` + `__proto__`, exemplos com `Access-Control-Allow-Origin: *` | `src` de imagem validado + `url()` CSS com aspas/escape; `data:text/html` e SVG em data URI rejeitados; Mermaid com `securityLevel` fixo em `strict`, remoção de diretivas e limpeza do SVG; contenção de caminho e validação no CLI; `postMessage` com origem verificada; `__proto__` guardado; CORS dos exemplos reduzido |

**Verificado como seguro na auditoria:** sem `eval` / `new Function`, KaTeX com `trust: false`, sem segredos fixos no código.

Detalhes: [AUDIT.md](AUDIT.md) (achados com arquivo:linha e evidências),
[HARDENING.md](HARDENING.md) (correção por correção),
[PATCHES.md](PATCHES.md) (lista exata de arquivos vs upstream),
[SECURITY.md](SECURITY.md) (como reportar + limites conhecidos).

## Estrutura (árvore parcial, não um clone completo)

O upstream tem 430 MB / 5.460 arquivos, por isso este repositório traz só o que mudou, mais o código novo — ver [PATCHES.md](PATCHES.md) para aplicar num checkout do commit upstream.

```
patched/                      # 19 arquivos do upstream com patch, mesmos caminhos
packages/security-hardening/  # validadores novos, zero dependências + 25 testes
  src/urlGuard.mjs            # webUrl/mediaUrl/toCssUrl/openUrl
  src/memberGuard.mjs         # bloqueio de prototype chain no avaliador
  src/serverGuards.mjs        # guards de base-URL / repo / caminho / SSE / chat
  src/svgGuard.mjs            # remoção de diretivas Mermaid + limpeza de SVG
  tests/security.test.mjs     # testes de regressão (node --test)
AUDIT.md  HARDENING.md  PATCHES.md  SECURITY.md
README.md  README-pt.md  LICENSE (MIT, upstream)
```

## Como aplicar os patches

1. Faça checkout do commit upstream: `git clone https://github.com/thesysdev/openui.git && git checkout 73b7d49938b38d1df25f61ec31e1497953254399`
2. Copie os arquivos de `patched/` sobre os caminhos correspondentes nesse checkout.
3. Copie `packages/security-hardening/` para dentro de `packages/`.
4. Defina `OPENUI_CHAT_TOKEN` no ambiente da rota de chat self-hosted — requisições sem o token Bearer são rejeitadas com 503 (falha fechada).
5. Rode os testes de regressão abaixo e depois a suíte do upstream (`pnpm -r run test` + `tsc`).

## Testes

```bash
node --test packages/security-hardening/tests/security.test.mjs
# 25/25 testes passando — Node puro, zero dependências.
# Importam só os módulos do fork e leem os arquivos com patch como texto;
# nunca importam nem executam código do upstream.
```

## Limitações honestas

- A **suíte de testes do upstream não foi executada**: a árvore clonada falhou num check de risco de execução, então não houve `pnpm install`, build nem testes do upstream. Ainda é preciso rodar `pnpm -r run test` + `tsc` depois de aplicar os patches num checkout real.
- Os arquivos `.ts` com patch passam no parser do Node; os `.tsx` foram verificados trecho a trecho (ver AUDIT.md).
- Rate limiting na rota de chat continua sendo responsabilidade de quem implanta.
- Prompt injection foi mitigado nos pontos de saída, não eliminado (M6).

## Créditos

- **Projeto original:** [OpenUI](https://github.com/thesysdev/openui), da thesysdev (MIT, © 2011–2024 Thesys Inc.)
- **Auditoria de segurança e versão endurecida:** [Marcelo Sampaio Rego](https://github.com/Sampaio12)

## Licença

MIT — ver [LICENSE](LICENSE), © 2011–2024 Thesys Inc.

## Autor

**Marcelo Sampaio** ([@Sampaio12](https://github.com/Sampaio12)) — 3º Sargento do Exército Brasileiro · TI / Cybersecurity · Hacker ético, Python, Linux, TypeScript.
