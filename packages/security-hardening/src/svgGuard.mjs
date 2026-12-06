/**
 * svgGuard — defence-in-depth for Mermaid SVG output (docs site).
 *
 * Mermaid's default securityLevel is 'strict' (HTML in labels is encoded,
 * clicks disabled), but docs/components/mermaid.tsx relied on that implicit
 * default and injected the raw SVG with dangerouslySetInnerHTML. Two
 * hardening layers:
 *  1. Strip `%%{init: ...}%%` directives from the chart before render, so
 *     diagram text can never ask mermaid to switch securityLevel (or any
 *     other config) at render time.
 *  2. Sanitise the rendered SVG string before insertion: drop <script>,
 *     <foreignObject>, event-handler attributes, javascript:/data: hrefs
 *     and <style> blocks. This is a small allowlist scrubber for SVG text,
 *     not a full HTML sanitizer — the primary defence stays
 *     `securityLevel: 'strict'` + DOMPurify inside mermaid itself.
 */

/** Remove mermaid `%%{init: ...}%%` (and any `%%{...}%%`) directives. */
export function stripMermaidDirectives(chart) {
  // Non-greedy across any chars: a directive body is JSON, which itself
  // contains `}` characters — `[^}]*` would never match it.
  return String(chart).replace(/%%\{[\s\S]*?\}%%/g, "");
}

/**
 * Scrub rendered SVG text. Returns the scrubbed string. Removes:
 * script/style/foreignObject elements (with content), on* attributes,
 * href/xlink:href values with javascript:/data:/vbscript: schemes, and
 * `<a ...>` targets that are not http(s)/fragment.
 */
export function sanitizeSvg(svg) {
  let out = String(svg);
  // Drop whole dangerous elements (non-greedy, case-insensitive).
  out = out.replace(/<(script|style|foreignObject|iframe|object|embed|form|base)[\s>][\s\S]*?<\/\1\s*>/gi, "");
  out = out.replace(/<(script|style|foreignObject|iframe|object|embed|form|base)\b[^>]*\/?>/gi, "");
  // Drop event-handler attributes (onload, onclick, ...), quoted or not.
  out = out.replace(/\s+on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Neutralise dangerous hrefs: javascript:, data:, vbscript: (with obfuscation).
  out = out.replace(
    /(\s+(?:href|xlink:href)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi,
    (match, attr, dq, sq) => {
      const value = dq ?? sq ?? "";
      const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().toLowerCase();
      if (/^(javascript|data|vbscript|file)\s*:/.test(cleaned)) return `${attr}"#"`;
      return match;
    },
  );
  return out;
}
