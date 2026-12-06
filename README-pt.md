# OpenUI — Fork Hardened (Endurecido)

> **Projeto original: [OpenUI](https://github.com/thesysdev/openui), da
> [thesysdev](https://github.com/thesysdev)** — "The Open Standard for
> Generative UI". Esta é uma **versão melhorada / endurecida por Marcelo
> Sampaio** ([@Sampaio12](https://github.com/Sampaio12)).
> Upstream: commit `73b7d49938b38d1df25f61ec31e1497953254399` (v1.0.1),
> auditado em 05/12/2026. Licença: **MIT** (a mesma do upstream — ver
> [LICENSE](LICENSE), © 2011–2024 Thesys Inc.).

O OpenUI é um framework full-stack de Generative UI, agnóstico a
framework, com linguagem streaming-first e runtimes oficiais para React,
Vue, Svelte e Angular. Este fork mantém tudo isso e fecha as brechas que
uma auditoria completa de código encontrou — a maioria nos pontos onde a
**saída do modelo vira interface**: links, imagens, abas abertas, o
avaliador de expressões e a rota de chat self-hosted que gasta a chave de
LLM do dono da implantação.

## O que foi corrigido

| # | Severidade | Correção |
| --- | --- | --- |
| H1 | Alta | Rota de chat self-hosted: autenticação Bearer (`OPENUI_CHAT_TOKEN`, falha fechada), limite de corpo e validação das mensagens |
| M1 | Média | `@OpenUrl` agora só abre URLs http(s) validadas, sempre com `noopener,noreferrer` |
| M2 | Média | Links em Markdown validam o `href` antes (o React 18 não bloqueia links `javascript:`) |
| M3 | Média | Links de fontes de ferramentas aceitam só http(s); host do favicon com encode |
| M4 | Média | Cliente cloud: chave de API só via https (http só em loopback); linha SSE malformada não mata o stream |
| M5 | Média | Avaliador de expressões não lê mais `__proto__` / `constructor` / `prototype` |
| M6 | Média | Pontos de estrangulamento contra prompt injection endurecidos; risco residual documentado |
| L1–L4 | Baixa | `src` de imagem validado + `url()` CSS com aspas/escape; `data:text/html` e SVG em data URI rejeitados; Mermaid com `securityLevel` fixo em `strict`, remoção de diretivas e limpeza do SVG; contenção de caminho e validação no CLI |

Detalhes: [AUDIT.md](AUDIT.md) (achados com arquivo:linha e evidências),
[HARDENING.md](HARDENING.md) (correção por correção),
[PATCHES.md](PATCHES.md) (lista exata de arquivos vs upstream),
[SECURITY.md](SECURITY.md) (como reportar + limites conhecidos).

## Estrutura (árvore parcial, não um clone completo)

O upstream tem 430 MB / 5.460 arquivos, por isso este repositório traz só
o que mudou, mais o código novo — ver [PATCHES.md](PATCHES.md) para
aplicar num checkout do commit upstream.

```
patched/                      # arquivos do upstream com patch, mesmos caminhos
packages/security-hardening/  # validadores novos, zero dependências + 25 testes
  src/urlGuard.mjs            # webUrl/mediaUrl/toCssUrl/openUrl
  src/memberGuard.mjs         # bloqueio de prototype chain no avaliador
  src/serverGuards.mjs        # guards de base-URL / repo / caminho / SSE / chat
  src/svgGuard.mjs            # remoção de diretivas Mermaid + limpeza de SVG
  tests/security.test.mjs     # testes de regressão (node --test)
AUDIT.md  HARDENING.md  PATCHES.md  SECURITY.md
README.md  README-pt.md  LICENSE (MIT, upstream)
```

## Testes

```bash
node --test packages/security-hardening/tests/security.test.mjs
# 25 testes, todos passando — Node puro, zero dependências.
# Importam só os módulos do fork e leem os arquivos com patch como texto;
# nunca importam nem executam código do upstream.
```

## Limitações honestas

- A **suíte de testes do upstream não foi executada**: a árvore clonada
  falhou num check de risco de execução, então não houve `pnpm install`,
  build nem testes do upstream. Ainda é preciso rodar `pnpm -r run test`
  + `tsc` depois de aplicar os patches num checkout real.
- Os arquivos `.ts` com patch passam no parser do Node; os `.tsx` foram
  verificados trecho a trecho (ver AUDIT.md).
- Rate limiting na rota de chat continua sendo responsabilidade de quem
  implanta.
- Prompt injection foi mitigado nos pontos de saída, não eliminado (M6).

## Créditos

- **Projeto original:** OpenUI, da thesysdev —
  https://github.com/thesysdev/openui
- **Versão endurecida:** Marcelo Sampaio Rego —
  https://github.com/Sampaio12
- Licença: MIT, © 2011–2024 Thesys Inc. (ver [LICENSE](LICENSE)).
