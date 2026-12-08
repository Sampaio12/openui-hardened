/**
 * svgGuard — defence-in-depth for Mermaid SVG output.
 * Mermaid's strict securityLevel and DOMPurify remain the primary sanitizer.
 * This additional scrubber removes active elements, event handlers, CSS
 * attributes, and all href/src sinks, including unquoted/encoded URL values.
 */

export function stripMermaidDirectives(chart) {
  return String(chart).replace(/%%\{[\s\S]*?\}%%/g, "");
}

export function sanitizeSvg(svg) {
  let out = String(svg);

  // Remove active/embedded content, including unterminated elements through EOF.
  out = out.replace(
    /<(script|style|foreignObject|iframe|object|embed|form|base|audio|video|animate|animateMotion|animateTransform|set)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
    "",
  );
  // Remove self-closing instances of the same element set.
  out = out.replace(
    /<(script|style|foreignObject|iframe|object|embed|form|base|audio|video|animate|animateMotion|animateTransform|set)\b[^>]*\/?>/gi,
    "",
  );

  // Remove all event-handler attributes, quoted or unquoted.
  out = out.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Remove style/src/href sinks entirely; this avoids entity-encoded schemes,
  // unquoted attributes, CSS url(), and automatic external resource requests.
  out = out.replace(/\s+(?:style|src|href|xlink:href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  return out;
}
