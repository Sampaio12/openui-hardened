/**
 * svgGuard — defence-in-depth for Mermaid SVG output.
 * Mermaid's strict securityLevel and DOMPurify remain the primary sanitizer.
 * This additional scrubber removes active elements, event handlers, URL
 * attributes, and CSS capable of fetching external resources or executing code.
 */

const UNSAFE_CSS_RE = /(?:url\\s*\\(|@import|expression\\s*\\(|-moz-binding|behavior\\s*:|javascript\\s*:|data\\s*:|\\\\)/i;

export function stripMermaidDirectives(chart) {
  return String(chart).replace(/%%\\{[\\s\\S]*?\\}%%/g, "");
}

export function sanitizeSvg(svg) {
  let out = String(svg);

  // Remove active/embedded content, including unterminated elements through EOF.
  out = out.replace(
    /<(script|foreignObject|iframe|object|embed|form|base|audio|video|animate|animateMotion|animateTransform|set)\\b[^>]*>[\\s\\S]*?(?:<\\/\\1\\s*>|$)/gi,
    "",
  );
  out = out.replace(
    /<(script|foreignObject|iframe|object|embed|form|base|audio|video|animate|animateMotion|animateTransform|set)\\b[^>]*\\/?>/gi,
    "",
  );

  // Keep ordinary Mermaid CSS, but remove style blocks/attributes with URL or
  // executable CSS constructs. An unterminated style block is discarded.
  out = out.replace(/<style\\b[^>]*>[\\s\\S]*?(?:<\\/style\\s*>|$)/gi, (whole) => {
    if (!/<\\/style\\s*>$/i.test(whole) || UNSAFE_CSS_RE.test(whole)) return "";
    return whole;
  });
  out = out.replace(
    /\\s+style\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))/gi,
    (whole, doubleQuoted, singleQuoted, unquoted) =>
      UNSAFE_CSS_RE.test(doubleQuoted ?? singleQuoted ?? unquoted ?? "") ? "" : whole,
  );

  // Remove event handlers and every href/src sink, quoted or unquoted.
  out = out.replace(/\\s+on[a-z0-9_-]+\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)/gi, "");
  out = out.replace(/\\s+(?:src|href|xlink:href)\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)/gi, "");
  return out;
}
