export { createBrief, DiffbriefError } from "./git.js";
export { analyzeDiff, type AnalyzeOptions } from "./analyze.js";
export { parseUnifiedDiff } from "./parse.js";
export { classify } from "./classify.js";
export { formatBrief, type OutputFormat } from "./format.js";
export { BUILTIN_RULES, type Rule } from "./rules.js";
export type {
  Brief,
  BriefOptions,
  Category,
  CollapseReason,
  CustomRule,
  DiffLine,
  FileBrief,
  FileDiff,
  Finding,
  Level,
} from "./types.js";
