/**
 * urlGuard — URL validation for LLM-controlled sinks.
 *
 * Written from scratch for the openui-hardened fork. Pure functions, no
 * dependencies, no DOM access (except the optional `openUrl` helper, which
 * takes `window.open` as an injected dependency so it stays unit-testable).
 *
 * Policy (mirrors the good parts of upstream `safeUrl`/`webUrl` and extends
 * them to every sink that was found unguarded in the audit):
 *  - navigation (href, window.open): only absolute http(s) URLs.
 *  - images: http(s) + data: URIs whose MIME is image/* only.
 *  - CSS url(): quoted + escaped, never raw interpolation.
 *  - scheme-obfuscation defence: strip ASCII control chars before the check,
 *    because browsers strip them when parsing a scheme (`java\tscript:`).
 */

const SCHEME_OBFUSCATION_RE = /[\u0000-\u001f\u007f]/g;
const DANGEROUS_SCHEME_RE = /^\s*(?:javascript|data|vbscript|file)\s*:/i;

/** Strip control chars that browsers ignore inside a URL scheme. */
export function deobfuscateScheme(url) {
  return String(url).replace(SCHEME_OBFUSCATION_RE, "");
}

/** Protocol of an absolute URL, lower-cased, or null when unparsable/relative. */
export function protocolOf(value) {
  if (typeof value !== "string") return null;
  try {
    return new URL(value.trim()).protocol;
  } catch {
    return null;
  }
}

/**
 * Absolute http(s) URL, or null. This is the ONLY shape allowed for
 * navigation sinks (anchor href, window.open, @OpenUrl actions).
 * Relative URLs are rejected: they would resolve against the host app.
 */
export function webUrl(value) {
  if (typeof value !== "string") return null;
  const protocol = protocolOf(value);
  return protocol === "http:" || protocol === "https:" ? value.trim() : null;
}

/** Legacy name kept for drop-in use in patched upstream files. */
export const safeUrl = webUrl;

/**
 * Validate a URL for `window.open`. Returns the URL when it is a safe
 * absolute http(s) URL, otherwise null. The caller must still pass
 * `noopener,noreferrer` (see `openUrl` below).
 */
export function validateOpenUrl(url) {
  return webUrl(url);
}

/**
 * Open a URL the way every @OpenUrl handler in this fork must: validated
 * first, `_blank` + `noopener,noreferrer` always. `opener` is injected
 * (normally `window.open`) so tests can pass a spy.
 * Returns the opened window, or null when the URL was rejected.
 */
export function openUrl(url, opener, target = "_blank") {
  const safe = validateOpenUrl(url);
  if (!safe || typeof opener !== "function") return null;
  return opener(safe, target, "noopener,noreferrer");
}

/** data: URI whose MIME type is image/*, or null. No text/html, no svg+xml scripts. */
export function imageDataUri(value) {
  if (typeof value !== "string") return null;
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(
    value.trim(),
  );
  if (!m) return null;
  // SVG can carry script/event handlers; only raster images are allowed inline.
  if (m[1].toLowerCase() === "image/svg+xml") return null;
  return value.trim();
}

/**
 * Media source for <img>: http(s) URL or an image/* data: URI, else null.
 * Unlike upstream `mediaUrl`, this rejects `data:text/html` and
 * `data:image/svg+xml` outright.
 */
export function mediaUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.toLowerCase().startsWith("data:")) return imageDataUri(trimmed);
  return webUrl(trimmed);
}

/**
 * Turn a URL into a quoted CSS `url("...")` value, or null when unsafe.
 * Quotes, backslashes and newlines are escaped so the value cannot break
 * out of the declaration (fixes the raw `url(${src})` interpolation in
 * ImageBlock). Never call with an unvalidated URL.
 */
export function toCssUrl(url) {
  const safe = mediaUrl(url);
  if (!safe) return undefined;
  const escaped = safe.replace(/[\\"\n\r]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `);
  return `url("${escaped}")`;
}

/** True when a URL is safe to use as an anchor href (same policy as webUrl). */
export function isSafeHref(value) {
  return webUrl(value) !== null;
}

/** Backwards-compatible helper: reject anything whose scheme is dangerous. */
export function hasDangerousScheme(value) {
  if (typeof value !== "string") return true;
  return DANGEROUS_SCHEME_RE.test(deobfuscateScheme(value));
}
