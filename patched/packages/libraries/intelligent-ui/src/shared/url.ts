function protocolOf(value: string): string | null {
  try {
    return new URL(value.trim()).protocol;
  } catch {
    return null;
  }
}

/** An absolute http(s) URL, or null. Relative URLs would resolve against this app. */
export function webUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const protocol = protocolOf(value);
  return protocol === "http:" || protocol === "https:" ? value.trim() : null;
}

/**
 * A media source http(s) URL or data: URI, or null — what an <img> can display.
 *
 * Photos are display media, not navigation: both wire formats carry images
 * (a URL the host gave, or inline bytes the host or a tool produced), and a
 * data: URI renders identically to a remote one. Non-media protocols stay
 * rejected. Links keep the stricter webUrl(); src is not href.
 *
 * Hardened fork (AUDIT.md L2): a bare `data:` allowance used to accept
 * `data:text/html` — and `data:image/svg+xml`, which is XML that can carry
 * script/event handlers. Only raster image data: URIs are allowed now, and
 * only base64-encoded. Mirrors `mediaUrl` in
 * packages/security-hardening/src/urlGuard.mjs.
 */
export function mediaUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.toLowerCase().startsWith("data:")) {
    return /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|ico);base64,[A-Za-z0-9+/]+={0,2}$/i.test(
      trimmed,
    )
      ? trimmed
      : null;
  }
  return webUrl(trimmed);
}
