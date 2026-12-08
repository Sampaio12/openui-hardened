/**
 * urlGuard — URL validation for LLM-controlled sinks.
 * Pure functions; no DOM access.
 */

const SCHEME_OBFUSCATION_RE = /[\u0000-\u001f\u007f]/g;
const DANGEROUS_SCHEME_RE = /^\s*(?:javascript|data|vbscript|file)\s*:/i;
const MAX_IMAGE_DATA_URI_CHARS = 2 * 1024 * 1024;
const RASTER_MIME_TYPES = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp",
  "image/avif", "image/bmp", "image/x-icon",
]);

export function deobfuscateScheme(url) {
  return String(url).replace(SCHEME_OBFUSCATION_RE, "");
}

export function protocolOf(value) {
  if (typeof value !== "string") return null;
  try {
    return new URL(deobfuscateScheme(value).trim()).protocol;
  } catch {
    return null;
  }
}

/** Navigation URLs: absolute HTTP(S), no credentials, no relative resolution. */
export function webUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const parsed = new URL(deobfuscateScheme(value).trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return deobfuscateScheme(value).trim();
  } catch {
    return null;
  }
}

export const safeUrl = webUrl;

export function validateOpenUrl(url) {
  return webUrl(url);
}

/** Always opens in a new isolated tab; callers cannot override target/features. */
export function openUrl(url, opener) {
  const safe = validateOpenUrl(url);
  if (!safe || typeof opener !== "function") return null;
  return opener(safe, "_blank", "noopener,noreferrer");
}

export function imageDataUri(value) {
  if (typeof value !== "string" || value.length > MAX_IMAGE_DATA_URI_CHARS) return null;
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value.trim());
  if (!m) return null;
  if (!RASTER_MIME_TYPES.has(m[1].toLowerCase())) return null;
  return value.trim();
}

function isPrivateIpv4(host) {
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part))) return false;
  const octets = parts.map(Number);
  if (octets.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = octets;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || b === 2)) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 203 && b === 0 && octets[2] === 113) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isPrivateMediaHost(rawHost) {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    host === "localhost" || host.endsWith(".localhost") ||
    host.endsWith(".local") || host.endsWith(".lan") ||
    host.endsWith(".home.arpa") || host.endsWith(".internal") ||
    host === "localhost.localdomain" || host === "ip6-localhost" ||
    host === "ip6-loopback" || host === "metadata" ||
    host === "metadata.google.internal"
  ) return true;
  if (isPrivateIpv4(host)) return true;
  if (host === "::" || host === "::1" || host.startsWith("fc") ||
      host.startsWith("fd") || /^fe[89abcdef]/.test(host) ||
      host.startsWith("ff") || host.startsWith("::ffff:") || host.startsWith("2001:db8:") ||
      host.startsWith("2002:") || host.startsWith("2001:0:") ||
      host.startsWith("64:ff9b:")) return true;

  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(host);
  if (mapped) {
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);
    const ipv4 = `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
    return isPrivateIpv4(ipv4);
  }
  return host.startsWith("2001:db8:");
}

/** Media sources trigger automatic browser requests; block local/private destinations. */
export function mediaUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.toLowerCase().startsWith("data:")) return imageDataUri(trimmed);
  const safe = webUrl(trimmed);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (isPrivateMediaHost(parsed.hostname)) return null;
    return safe;
  } catch {
    return null;
  }
}

export function toCssUrl(url) {
  const safe = mediaUrl(url);
  if (!safe) return undefined;
  const escaped = safe.replace(/[\\"\n\r]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `);
  return `url("${escaped}")`;
}

export function isSafeHref(value) {
  return webUrl(value) !== null;
}

export function hasDangerousScheme(value) {
  if (typeof value !== "string") return true;
  return DANGEROUS_SCHEME_RE.test(deobfuscateScheme(value));
}
