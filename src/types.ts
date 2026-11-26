export type Level = "high" | "medium" | "low" | "none";

export type Category = "security" | "data" | "config" | "deps" | "api" | "source" | "tests" | "docs" | "generated";

export interface DiffLine {
  /** Line number in the new file (added lines) or the old file (removed lines). */
  line: number;
  text: string;
}

export interface FileDiff {
  path: string;
  oldPath?: string;
  status: "added" | "deleted" | "modified" | "renamed";
  binary: boolean;
  additions: number;
  deletions: number;
  added: DiffLine[];
  removed: DiffLine[];
}

export interface Finding {
  rule: string;
  level: Level;
  message: string;
  /** Lines in the new file, or in the old file when `side` is "removed". */
  lines: number[];
  side?: "removed";
}

export type CollapseReason = "generated" | "formatting" | "tests" | "docs" | "ignored";

export interface FileBrief {
  path: string;
  oldPath?: string;
  status: FileDiff["status"];
  category: Category;
  level: Level;
  additions: number;
  deletions: number;
  findings: Finding[];
  /** Set when the file is low-signal and hidden from the main list. */
  collapsed?: CollapseReason;
}

export interface Brief {
  base: string;
  head: string;
  /** Highest level across all files. */
  risk: Level;
  totals: { files: number; additions: number; deletions: number };
  /** Number of reviewable files per level. */
  counts: Record<Level, number>;
  /** Reviewable files, most risky first. */
  files: FileBrief[];
  /** Low-signal files: lockfiles, generated code, formatting-only, tests and docs without findings. */
  collapsed: FileBrief[];
}

/** A rule from diffbrief.config.json. */
export interface CustomRule {
  id: string;
  /** Regular expression, tested against each changed line. */
  pattern: string;
  /** Regex flags. Default: "i" */
  flags?: string;
  level: Exclude<Level, "none">;
  message: string;
  /** Only apply to paths matching this glob, e.g. "src/payments/**". */
  files?: string;
  /** Match added (default) or removed lines. */
  on?: "added" | "removed";
}

export interface BriefOptions {
  /** Repository directory. Default: process.cwd() */
  cwd?: string;
  /** Branch or commit to compare against. Default: main, master, origin/main or origin/master */
  base?: string;
  /** Default: HEAD */
  head?: string;
  /** Compare against the working tree, including uncommitted changes. */
  working?: boolean;
  /** Globs to collapse as noise. */
  ignore?: string[];
  rules?: CustomRule[];
}
