"use client";

import { useTheme } from "next-themes";
import { useEffect, useId, useState } from "react";

/**
 * Renders a Mermaid diagram client-side.
 * Usage in MDX: <Mermaid chart={`sequenceDiagram\n  A->>B: hello`} />
 *
 * Hardened fork (AUDIT.md L3): upstream relied on mermaid's implicit
 * default securityLevel and injected the raw SVG with dangerouslySetInnerHTML.
 * Now the level is pinned to 'strict' explicitly, `%%{init: ...}%%`
 * directives are stripped before render (diagram text must never reconfigure
 * the renderer), and the SVG is scrubbed before insertion. The scrubber is
 * defence-in-depth — mermaid's own DOMPurify pass in strict mode is the
 * primary defence. Mirrors `stripMermaidDirectives` / `sanitizeSvg` in
 * packages/security-hardening/src/svgGuard.mjs.
 */
function stripMermaidDirectives(chart: string): string {
  // Non-greedy across any chars: a directive body is JSON, which itself
  // contains `}` characters — `[^}]*` would never match it.
  return chart.replace(/%%\{[\s\S]*?\}%%/g, "");
}

function sanitizeSvg(svg: string): string {
  let out = svg;
  out = out.replace(
    /<(script|foreignObject|iframe|object|embed|form|base|link|meta|audio|video|animate|animateMotion|animateTransform|set)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
    "",
  );
  out = out.replace(
    /<(script|foreignObject|iframe|object|embed|form|base|link|meta|audio|video|animate|animateMotion|animateTransform|set)\b[^>]*\/?>/gi,
    "",
  );
  const unsafeCss = /(?:url\s*\(|@import|expression\s*\(|-moz-binding|behavior\s*:|javascript\s*:|data\s*:|\\)/i;
  out = out.replace(/<style\b[^>]*>[\s\S]*?(?:<\/style\s*>|$)/gi, (whole) => {
    if (!/<\/style\s*>$/i.test(whole) || unsafeCss.test(whole)) return "";
    return whole;
  });
  out = out.replace(
    /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (whole, doubleQuoted, singleQuoted, unquoted) =>
      unsafeCss.test(doubleQuoted ?? singleQuoted ?? unquoted ?? "") ? "" : whole,
  );
  out = out.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/\s+(?:src|href|xlink:href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  return out;
}

export function Mermaid({ chart }: { chart: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { resolvedTheme } = useTheme();
  const [svg, setSvg] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { default: mermaid } = await import("mermaid");
      mermaid.initialize({
        startOnLoad: false,
        // Hardened fork: pin the level explicitly — never rely on a default
        // a future mermaid version could change.
        securityLevel: "strict",
        theme: resolvedTheme === "dark" ? "dark" : "neutral",
        fontFamily: "inherit",
      });
      try {
        const { svg } = await mermaid.render(`mmd-${id}`, stripMermaidDirectives(chart).trim());
        if (!cancelled) setSvg(sanitizeSvg(svg));
      } catch {
        // Leave the container empty rather than crash the page on a syntax error.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart, id, resolvedTheme]);

  return (
    <div
      className="not-prose my-6 flex justify-center overflow-x-auto [&_svg]:max-w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
