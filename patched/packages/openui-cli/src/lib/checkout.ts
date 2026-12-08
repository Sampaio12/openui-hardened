import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { isTruthyEnv } from "./env";
import { CreateError } from "./errors";
import { gitMissingMessage } from "./git-preflight";
import { type RetryAttemptInfo, withRetry } from "./retry";

const GIT_TIMEOUT_MS = 60_000;
const FETCH_TIMEOUT_MS = 30_000;

const SOURCE_OWNER = "thesysdev";
const SOURCE_REPO = "openui";
const SOURCE_REF = "main";

/** A GitHub repository to read from. Omitted means `thesysdev/openui@main`. */
export type SourceRepo = {
  owner: string;
  name: string;
};

function resolveSourceRepo(repo: SourceRepo | undefined): SourceRepo & { ref: string } {
  // Hardened fork (AUDIT.md L4): owner/name/ref are interpolated into a
  // GitHub URL and passed to `git`. Reject anything outside the GitHub
  // charset, and any ref that starts with `-` (it would be parsed as a git
  // option, e.g. `--upload-pack=...`). Mirrors `validateGithubRepo` in
  // packages/security-hardening/src/serverGuards.mjs.
  const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
  // (The ref is never caller-controlled here — it is always "main" or
  // "HEAD" — so there is no ref to validate; if a caller-supplied ref is
  // ever added, gate it with /^(?![-.])(?!.*\.\.)[A-Za-z0-9_./-]{1,255}$/.)
  if (repo) {
    if (!NAME_RE.test(repo.owner)) throw new CreateError("source_checkout", `Invalid source owner: ${repo.owner}`, "filesystem", "SOURCE_INVALID");
    if (!NAME_RE.test(repo.name)) throw new CreateError("source_checkout", `Invalid source repo: ${repo.name}`, "filesystem", "SOURCE_INVALID");
  }
  if (
    !repo ||
    (repo.owner.toLowerCase() === SOURCE_OWNER && repo.name.toLowerCase() === SOURCE_REPO)
  ) {
    return { owner: SOURCE_OWNER, name: SOURCE_REPO, ref: SOURCE_REF };
  }
  // Other repositories are read from their default branch.
  return { ...repo, ref: "HEAD" };
}

/**
 * Absolute path to a source-repository checkout to read templates from
 * instead of fetching `main` from GitHub, so CI can scaffold the templates of
 * the commit under test. Undocumented: requires `OPENUI_DEBUG`.
 */
export function localSourceDir(): string | undefined {
  if (!isTruthyEnv(process.env["OPENUI_DEBUG"])) return undefined;
  const dir = process.env["OPENUI_SOURCE_DIR"]?.trim();
  return dir || undefined;
}

function localSourcePath(sourceDir: string, normalizedPath: string): string {
  // Lexical containment alone is insufficient: a symlink inside the source
  // tree could point outside OPENUI_SOURCE_DIR. Resolve both paths through
  // the filesystem before accepting the target.
  try {
    const base = fs.realpathSync(sourceDir);
    const candidate = path.resolve(base, ...normalizedPath.split("/"));
    const resolved = fs.realpathSync(candidate);
    const relative = path.relative(base, resolved);
    if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
      throw new CreateError(
        "source_checkout",
        `Path "${normalizedPath}" escapes OPENUI_SOURCE_DIR through a symlink.`,
        "filesystem",
        "SOURCE_INVALID",
      );
    }
    return resolved;
  } catch (error) {
    if (error instanceof CreateError) throw error;
    throw new CreateError(
      "source_checkout",
      `Path "${normalizedPath}" was not safely available in OPENUI_SOURCE_DIR (${sourceDir}).`,
      "filesystem",
      "SOURCE_MISSING",
    );
  }
}

export type SourceFetchOptions = {
  dest?: string;
  repo?: SourceRepo;
  onRetry?: (info: RetryAttemptInfo) => void;
};

export type FetchedFile = {
  content: string;
};

export type CheckedOutSource = {
  dir: string;
};

function posixRepoPath(repoPath: string, allowRoot = false): string {
  if (typeof repoPath !== "string" || repoPath.length > 1024) {
    throw new CreateError("source_checkout", "Invalid repository path.", "filesystem", "SOURCE_INVALID");
  }
  const normalized = repoPath.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  if (!normalized) {
    if (allowRoot) return "";
    throw new CreateError("source_checkout", "Repository file path cannot be empty.", "filesystem", "SOURCE_INVALID");
  }
  for (const segment of normalized.split("/")) {
    let decoded = segment;
    try {
      // Decode repeatedly to catch double-encoded dot segments/separators.
      for (let depth = 0; depth < 3; depth++) {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      }
    } catch {
      throw new CreateError("source_checkout", "Repository path contains invalid encoding.", "filesystem", "SOURCE_INVALID");
    }
    if (!segment || segment === "." || segment === ".." ||
        decoded === "." || decoded === ".." || decoded.includes("/") ||
        decoded.includes("\\") || decoded.includes("\0") || decoded.includes("%") ||
        /^[A-Za-z]:/.test(decoded)) {
      throw new CreateError("source_checkout", "Repository path contains an unsafe segment.", "filesystem", "SOURCE_INVALID");
    }
  }
  return normalized;
}

const MAX_SOURCE_FILE_BYTES = 10 * 1024 * 1024;
const MAX_GIT_OUTPUT_CHARS = 1 * 1024 * 1024;

async function readResponseTextLimited(response: Response): Promise<string> {
  const length = response.headers.get("content-length");
  if (length !== null) {
    if (!/^\d+$/.test(length) || Number(length) > MAX_SOURCE_FILE_BYTES) {
      throw new CreateError("source_checkout", "Source file exceeds the 10 MiB limit.", "filesystem", "SOURCE_TOO_LARGE");
    }
  }
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_SOURCE_FILE_BYTES) {
        await reader.cancel();
        throw new CreateError("source_checkout", "Source file exceeds the 10 MiB limit.", "filesystem", "SOURCE_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(bytes);
}

function runGit(
  args: string[],
  options: { cwd?: string; timeoutMs?: number } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd: options.cwd,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(
        new CreateError(
          "source_checkout",
          `git ${args[0]} timed out.`,
          "network",
          "CHECKOUT_FAILED",
        ),
      );
    }, options.timeoutMs ?? GIT_TIMEOUT_MS);
    timeout.unref();
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_GIT_OUTPUT_CHARS) stdout += chunk.toString("utf8").slice(0, MAX_GIT_OUTPUT_CHARS - stdout.length);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_GIT_OUTPUT_CHARS) stderr += chunk.toString("utf8").slice(0, MAX_GIT_OUTPUT_CHARS - stderr.length);
    });
    child.once("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timeout);
      if (error.code === "ENOENT") {
        reject(new CreateError("source_checkout", gitMissingMessage(), "process", "GIT_MISSING"));
        return;
      }
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timeout);
      if (code === 0) {
        resolve(stdout.trim());
        return;
      }
      const detail = stderr.trim().split("\n").at(-1) ?? `exit ${code}`;
      reject(
        new CreateError(
          "source_checkout",
          `git ${args[0]} failed: ${detail}. Check your network connection and try again.`,
          "network",
          "CHECKOUT_FAILED",
        ),
      );
    });
  });
}

export async function fetchSourceFile(
  repoPath: string,
  opts: { repo?: SourceRepo; onRetry?: (info: RetryAttemptInfo) => void } = {},
): Promise<FetchedFile> {
  const normalizedPath = posixRepoPath(repoPath);
  const { owner, name: repoName, ref } = resolveSourceRepo(opts.repo);
  const sourceDir = ref === SOURCE_REF ? localSourceDir() : undefined;
  if (sourceDir) {
    return { content: fs.readFileSync(localSourcePath(sourceDir, normalizedPath), "utf8") };
  }
  const fetchOnce = async (): Promise<FetchedFile> => {
    const encodedPath = normalizedPath.split("/").map(encodeURIComponent).join("/");
    const url = `https://raw.githubusercontent.com/${owner}/${repoName}/${ref}/${encodedPath}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        headers: { Accept: "text/plain" },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new CreateError(
          "source_checkout",
          `Failed to fetch ${normalizedPath} (${response.status}).`,
          response.status === 404 ? "filesystem" : "network",
          response.status === 404 ? "SOURCE_MISSING" : "CHECKOUT_FAILED",
        );
      }
      return { content: await readResponseTextLimited(response) };
    } catch (error) {
      if (error instanceof CreateError) throw error;
      const aborted = error instanceof Error && error.name === "AbortError";
      throw new CreateError(
        "source_checkout",
        `${aborted ? "Timed out fetching" : "Failed to fetch"} ${normalizedPath} from GitHub. Check your network connection and try again.`,
        "network",
        "CHECKOUT_FAILED",
      );
    } finally {
      clearTimeout(timer);
    }
  };
  return withRetry(`Fetching ${normalizedPath}`, fetchOnce, { onRetry: opts.onRetry });
}

export async function checkoutSource(
  repoPath: string,
  opts: SourceFetchOptions = {},
): Promise<CheckedOutSource> {
  const normalizedPath = posixRepoPath(repoPath, true);
  const { owner, name: repoName, ref } = resolveSourceRepo(opts.repo);
  const isOpenui = ref === SOURCE_REF;
  const repoLabel = isOpenui ? `${owner}/${repoName}@${ref}` : `${owner}/${repoName}`;
  const sourceDir = isOpenui ? localSourceDir() : undefined;
  if (sourceDir) {
    const dest = opts.dest ?? fs.mkdtempSync(path.join(os.tmpdir(), "openui-src-"));
    copyDir(localSourcePath(sourceDir, normalizedPath), dest);
    return { dir: dest };
  }
  const checkoutOnce = async (): Promise<CheckedOutSource> => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "openui-src-"));
    try {
      await runGit(["init", "--quiet"], { cwd: tmpDir });
      await runGit(["remote", "add", "origin", `https://github.com/${owner}/${repoName}.git`], {
        cwd: tmpDir,
      });
      await runGit(["fetch", "--depth", "1", "--filter=blob:none", "origin", ref], {
        cwd: tmpDir,
      });
      if (normalizedPath) {
        await runGit(["sparse-checkout", "set", "--cone", normalizedPath], { cwd: tmpDir });
      }
      await runGit(["checkout", "--quiet", "FETCH_HEAD"], { cwd: tmpDir });

      const extracted = normalizedPath ? path.join(tmpDir, ...normalizedPath.split("/")) : tmpDir;
      if (!fs.existsSync(extracted)) {
        throw new CreateError(
          "source_checkout",
          `Path "${normalizedPath}" was not in ${repoLabel}.`,
          "filesystem",
          "SOURCE_MISSING",
        );
      }

      const dest = opts.dest ?? fs.mkdtempSync(path.join(os.tmpdir(), "openui-src-"));
      copyDir(extracted, dest);
      return { dir: dest };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };
  return withRetry("Source checkout", checkoutOnce, { onRetry: opts.onRetry });
}

function copyDir(from: string, to: string) {
  if (fs.lstatSync(from).isSymbolicLink()) {
    throw new CreateError("source_checkout", "Refusing to copy a symlink source directory.", "filesystem", "SOURCE_INVALID");
  }
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const gitDir = path.join(from, ".git");
  fs.cpSync(from, to, {
    recursive: true,
    dereference: false,
    filter: (src) => {
      if (src === gitDir) return false;
      try {
        return !fs.lstatSync(src).isSymbolicLink();
      } catch {
        return false;
      }
    },
  });
}
