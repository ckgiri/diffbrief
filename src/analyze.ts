import { classify } from "./classify.js";
import { analyzeManifest } from "./deps.js";
import { BUILTIN_RULES, compileCustomRule, globToRegExp, ruleApplies, type Rule } from "./rules.js";
import type { Brief, Category, CustomRule, FileBrief, FileDiff, Finding, Level } from "./types.js";

export const LEVELS: Level[] = ["none", "low", "medium", "high"];
export const rank = (level: Level): number => LEVELS.indexOf(level);
const max = (a: Level, b: Level): Level => (rank(a) >= rank(b) ? a : b);

export interface AnalyzeOptions {
  base?: string;
  head?: string;
  /** Paths whose changes are whitespace-only. */
  formattingOnly?: Set<string>;
  ignore?: string[];
  rules?: CustomRule[];
  /** Read a file before ("base") or after ("head") the change. Enables package.json analysis. */
  readFile?: (side: "base" | "head", path: string) => string | undefined;
}

const CATEGORY_FINDINGS: Partial<Record<Category, { level: Level; message: string }>> = {
  security: { level: "medium", message: "Touches auth or security-sensitive code" },
  data: { level: "medium", message: "Changes database schema, migrations or data models" },
  config: { level: "medium", message: "Changes build, CI, deployment or environment config" },
  api: { level: "low", message: "Changes API routes or handlers" },
};

const DEFAULT_LEVEL: Record<Category, Level> = {
  security: "low",
  data: "low",
  config: "low",
  deps: "low",
  api: "low",
  source: "low",
  tests: "none",
  docs: "none",
  generated: "none",
};

const LARGE_CHANGE = 400;
const TEST_CASE = /\b(it|test)(\.each\([^)]*\))?\s*\(\s*["'`]/;

function analyzeFile(file: FileDiff, rules: Rule[], ignore: RegExp[], options: AnalyzeOptions): FileBrief {
  const category = classify(file.path);
  const brief: FileBrief = {
    path: file.path,
    ...(file.oldPath ? { oldPath: file.oldPath } : {}),
    status: file.status,
    category,
    level: "none",
    additions: file.additions,
    deletions: file.deletions,
    findings: [],
  };

  if (ignore.some((re) => re.test(file.path))) return { ...brief, collapsed: "ignored" };
  if (category === "generated") return { ...brief, collapsed: "generated" };
  if (options.formattingOnly?.has(file.path)) return { ...brief, collapsed: "formatting" };

  const add = (finding: Finding) => {
    const same = brief.findings.find((f) => f.rule === finding.rule && f.message === finding.message);
    if (same) same.lines.push(...finding.lines);
    else brief.findings.push(finding);
  };

  const base = CATEGORY_FINDINGS[category];
  if (base) add({ rule: `path:${category}`, level: base.level, message: base.message, lines: [] });

  const changed = file.additions + file.deletions;
  if (changed > LARGE_CHANGE && ["source", "api", "security", "data"].includes(category)) {
    add({ rule: "large-change", level: "medium", message: `Large change (${changed} lines). Consider splitting it`, lines: [] });
  }
  if (file.status === "deleted" && category === "tests") {
    add({ rule: "test-deleted", level: "medium", message: "Test file deleted", lines: [] });
  }

  for (const rule of rules) {
    if (!ruleApplies(rule, category, file.path)) continue;
    if (rule.on === "removed") {
      const removed = file.removed.filter((l) => rule.pattern.test(l.text));
      const readded = file.added.filter((l) => rule.pattern.test(l.text)).length;
      if (removed.length > readded) {
        add({ rule: rule.id, level: rule.level, message: rule.message, lines: removed.map((l) => l.line), side: "removed" });
      }
    } else {
      const hits = file.added.filter((l) => rule.pattern.test(l.text));
      if (hits.length) add({ rule: rule.id, level: rule.level, message: rule.message, lines: hits.map((l) => l.line) });
    }
  }

  if (category === "tests" && file.status !== "deleted") {
    const removed = file.removed.filter((l) => TEST_CASE.test(l.text)).length;
    const added = file.added.filter((l) => TEST_CASE.test(l.text)).length;
    if (removed > added) {
      const n = removed - added;
      add({ rule: "tests-removed", level: "medium", message: `${n} test case${n === 1 ? "" : "s"} removed`, lines: [] });
    }
  }

  if (/(^|\/)package\.json$/.test(file.path) && options.readFile && file.status !== "deleted") {
    const before = options.readFile("base", file.oldPath ?? file.path);
    const after = options.readFile("head", file.path);
    for (const finding of analyzeManifest(before, after, file.added)) add(finding);
  }

  brief.level = brief.findings.reduce<Level>((level, f) => max(level, f.level), DEFAULT_LEVEL[category]);
  if (brief.level === "none" && (category === "tests" || category === "docs")) brief.collapsed = category;
  brief.findings.sort((a, b) => rank(b.level) - rank(a.level));
  return brief;
}

function byRisk(a: FileBrief, b: FileBrief): number {
  return (
    rank(b.level) - rank(a.level) ||
    b.findings.filter((f) => f.level === b.level).length - a.findings.filter((f) => f.level === a.level).length ||
    b.additions + b.deletions - (a.additions + a.deletions) ||
    a.path.localeCompare(b.path)
  );
}

/** Build a brief from parsed diff files. Pure: no git or file system access unless `readFile` is given. */
export function analyzeDiff(files: FileDiff[], options: AnalyzeOptions = {}): Brief {
  const rules = [...BUILTIN_RULES, ...(options.rules ?? []).map(compileCustomRule)];
  const ignore = (options.ignore ?? []).map(globToRegExp);
  const briefs = files.map((file) => analyzeFile(file, rules, ignore, options));

  const reviewable = briefs.filter((b) => !b.collapsed).sort(byRisk);
  const collapsed = briefs.filter((b) => b.collapsed).sort((a, b) => a.path.localeCompare(b.path));
  const counts: Record<Level, number> = { high: 0, medium: 0, low: 0, none: 0 };
  for (const b of reviewable) counts[b.level]++;

  return {
    base: options.base ?? "base",
    head: options.head ?? "HEAD",
    risk: reviewable.reduce<Level>((level, b) => max(level, b.level), "none"),
    totals: {
      files: files.length,
      additions: files.reduce((n, f) => n + f.additions, 0),
      deletions: files.reduce((n, f) => n + f.deletions, 0),
    },
    counts,
    files: reviewable,
    collapsed,
  };
}
