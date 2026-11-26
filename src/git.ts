import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { analyzeDiff } from "./analyze.js";
import { parseUnifiedDiff } from "./parse.js";
import type { Brief, BriefOptions } from "./types.js";

export class DiffbriefError extends Error {}

function git(cwd: string, args: string[]): string {
  try {
    return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
      cwd,
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.toString().trim();
    if ((error as { code?: string }).code === "ENOENT") throw new DiffbriefError("git is not installed or not on PATH");
    throw new DiffbriefError(stderr || `git ${args.join(" ")} failed`);
  }
}

function tryGit(cwd: string, args: string[]): string | undefined {
  try {
    return git(cwd, args);
  } catch {
    return undefined;
  }
}

const BASE_CANDIDATES = ["main", "master", "origin/main", "origin/master"];

function detectBase(root: string): string {
  for (const ref of BASE_CANDIDATES) {
    if (tryGit(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])) return ref;
  }
  throw new DiffbriefError("Could not find main, master, origin/main or origin/master. Pass --base <branch or commit>");
}

/** "src/{a => b}/x.ts" or "a.ts => b.ts" -> new path */
function numstatPath(raw: string): string {
  return raw.replace(/\{[^{}]* => ([^{}]*)\}/g, "$1").replace(/^.* => /, "").replace(/\/\//g, "/");
}

function numstat(output: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const line of output.split("\n")) {
    const [add, del, ...rest] = line.split("\t");
    if (!rest.length || add === "-") continue;
    map.set(numstatPath(rest.join("\t")), Number(add) + Number(del));
  }
  return map;
}

/** Build a brief for the current repository. */
export function createBrief(options: BriefOptions = {}): Brief {
  const cwd = resolve(options.cwd ?? process.cwd());
  const root = tryGit(cwd, ["rev-parse", "--show-toplevel"])?.trim();
  if (!root) throw new DiffbriefError(`${cwd} is not inside a git repository`);

  const base = options.base ?? detectBase(root);
  const head = options.head ?? "HEAD";
  if (!tryGit(root, ["rev-parse", "--verify", "--quiet", `${base}^{commit}`])) {
    throw new DiffbriefError(`Unknown base "${base}". In CI, fetch it first (actions/checkout with fetch-depth: 0)`);
  }
  if (!tryGit(root, ["rev-parse", "--verify", "--quiet", `${head}^{commit}`])) throw new DiffbriefError(`Unknown head "${head}"`);

  const mergeBase = tryGit(root, ["merge-base", base, head])?.trim() || base;
  const range = options.working ? [mergeBase] : [mergeBase, head];

  const diff = git(root, ["diff", "--no-color", "--no-ext-diff", "-M", "--unified=0", ...range]);
  const all = numstat(git(root, ["diff", "--numstat", "-M", ...range]));
  const ignoringWhitespace = numstat(git(root, ["diff", "--numstat", "-M", "-w", "--ignore-blank-lines", ...range]));
  const formattingOnly = new Set([...all].filter(([path, n]) => n > 0 && !ignoringWhitespace.get(path)).map(([path]) => path));

  const readFile = (side: "base" | "head", path: string): string | undefined => {
    if (side === "base") return tryGit(root, ["show", `${mergeBase}:${path}`]);
    if (options.working) {
      try {
        return readFileSync(join(root, path), "utf8");
      } catch {
        return undefined;
      }
    }
    return tryGit(root, ["show", `${head}:${path}`]);
  };

  return analyzeDiff(parseUnifiedDiff(diff), {
    base,
    head: options.working ? "working tree" : head,
    formattingOnly,
    readFile,
    ignore: options.ignore,
    rules: options.rules,
  });
}
