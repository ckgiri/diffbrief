import type { Category, CustomRule, Level } from "./types.js";

export interface Rule {
  id: string;
  level: Exclude<Level, "none">;
  message: string;
  pattern: RegExp;
  /** Match added (default) or removed lines. Removed-line rules fire only if more matches were removed than added. */
  on?: "added" | "removed";
  /** Only these categories. */
  only?: Category[];
  /** Skip these categories (docs and generated are always skipped). */
  skip?: Category[];
  /** Only paths matching this regex. */
  files?: RegExp;
}

export const BUILTIN_RULES: Rule[] = [
  // ----- high -----
  {
    id: "private-key",
    level: "high",
    message: "Private key committed",
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/,
  },
  {
    id: "api-key",
    level: "high",
    message: "Looks like a real API key or token",
    pattern:
      /\b(AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}|sk_live_[0-9a-zA-Z]{16,}|rk_live_[0-9a-zA-Z]{16,}|xox[abpr]-[0-9A-Za-z-]{10,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36}|sk-ant-[A-Za-z0-9_-]{20,}|sk-proj-[A-Za-z0-9_-]{20,})\b/,
  },
  {
    id: "tls-disabled",
    level: "high",
    message: "TLS certificate verification disabled",
    pattern:
      /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0|InsecureSkipVerify\s*:\s*true|\bverify\s*=\s*False\b|strictSSL\s*:\s*false/,
  },
  {
    id: "destructive-sql",
    level: "high",
    message: "Destructive schema or data change (hard to undo)",
    pattern: /\b(DROP\s+(TABLE|COLUMN|DATABASE|SCHEMA)|TRUNCATE\s+(TABLE\s+)?\w|ALTER\s+TABLE\s+\S+\s+DROP\b|DELETE\s+FROM\s+[\w."`]+\s*;)/i,
    skip: ["tests"],
  },
  {
    id: "destructive-migration",
    level: "high",
    message: "Migration drops or renames a table or column",
    pattern: /\.(dropTable|dropColumn|dropColumns|removeColumn|dropSchema|renameColumn|renameTable)\s*\(|\bop\.drop_(table|column)\b|\b(remove_column|drop_table|rename_column)\b/,
    skip: ["tests"],
  },
  {
    id: "eval",
    level: "high",
    message: "Dynamic code execution (eval / new Function)",
    pattern: /(^|[^.\w])eval\s*\(|\bnew\s+Function\s*\(/,
    skip: ["tests"],
  },
  {
    id: "removed-auth-check",
    level: "high",
    message: "Removed an auth, permission or rate-limit check",
    pattern:
      /\b(authorize|authenticate|requireAuth|requireUser|requireRole|isAuthenticated|ensureAuthenticated|ensureLoggedIn|verifyToken|verifyJwt|checkPermissions?|hasPermission|hasRole|csrfProtection|csrf\(|rateLimit|rateLimiter)\b/i,
    on: "removed",
    skip: ["tests"],
  },
  // ----- medium -----
  {
    id: "hardcoded-credential",
    level: "medium",
    message: "Hard-coded credential",
    pattern: /\b(api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token|client[_-]?secret)\b["']?\s*[:=]\s*["'][^"'\s$]{8,}["']/i,
    skip: ["tests"],
  },
  {
    id: "shell-exec",
    level: "medium",
    message: "Runs shell commands",
    pattern:
      /\b(execSync|execFileSync|spawnSync)\s*\(|require\(\s*["'](node:)?child_process["']\s*\)|from\s+["'](node:)?child_process["']|\bshell\s*:\s*true\b|\bos\.system\s*\(|\bsubprocess\.(run|call|Popen|check_output)\s*\(/,
    skip: ["tests"],
  },
  {
    id: "sql-injection",
    level: "medium",
    message: "SQL built from string concatenation or interpolation (injection risk)",
    pattern: /\b(SELECT\s.+\sFROM|INSERT\s+INTO|UPDATE\s+\S+\s+SET|DELETE\s+FROM)\b[^;\n]*(\$\{|["'`]\s*\+\s*\w)|\$(queryRawUnsafe|executeRawUnsafe)\b/i,
    skip: ["tests"],
  },
  {
    id: "xss",
    level: "medium",
    message: "Raw HTML injection (XSS risk)",
    pattern: /dangerouslySetInnerHTML|\.(innerHTML|outerHTML)\s*=[^=]|\bv-html\s*=|\[innerHTML\]|document\.write\s*\(|\binsertAdjacentHTML\s*\(|\{@html\s/,
    skip: ["tests"],
  },
  {
    id: "cors-any-origin",
    level: "medium",
    message: "CORS allows any origin",
    pattern: /Access-Control-Allow-Origin["']?\s*[:,]\s*["']\*["']|\bcors\(\s*\)|\borigin\s*:\s*(["']\*["']|true)\s*[,}]/,
    skip: ["tests"],
  },
  {
    id: "auth-disabled",
    level: "medium",
    message: "Authentication switched off or bypassed",
    pattern: /\b(skipAuth|disableAuth|noAuth|bypassAuth|allowAnonymous)\b|\b(authRequired|requireAuth|authenticated|auth)\s*:\s*false\b/,
    skip: ["tests"],
  },
  {
    id: "weak-hash",
    level: "medium",
    message: "Weak hash (MD5 / SHA-1)",
    pattern: /createHash\(\s*["'](md5|sha1)["']|hashlib\.(md5|sha1)\(|\bMessageDigest\.getInstance\(\s*"(MD5|SHA-1)"/i,
    skip: ["tests"],
  },
  {
    id: "insecure-random",
    level: "medium",
    message: "Math.random() in security code (not cryptographically secure)",
    pattern: /\bMath\.random\(\)/,
    only: ["security"],
  },
  {
    id: "focused-test",
    level: "medium",
    message: "Focused test (.only) skips the rest of the suite",
    pattern: /\b(it|test|describe|context)\.only\s*\(|\b(fit|fdescribe)\s*\(/,
    only: ["tests"],
  },
  // ----- low -----
  {
    id: "skipped-test",
    level: "low",
    message: "Test skipped",
    pattern: /\b(it|test|describe)\.skip\s*\(|\b(xit|xdescribe)\s*\(|@pytest\.mark\.skip/,
    only: ["tests"],
  },
  {
    id: "suppression",
    level: "low",
    message: "Type or lint check suppressed",
    pattern: /@ts-ignore|@ts-nocheck|@ts-expect-error|eslint-disable|#\s*type:\s*ignore|#\s*noqa|@SuppressWarnings/,
  },
  {
    id: "debug-output",
    level: "low",
    message: "Debug output left in",
    pattern: /\bconsole\.(log|debug)\s*\(|\bdebugger\b|\bbinding\.pry\b|\bdd\(/,
    skip: ["tests", "config"],
  },
  {
    id: "todo",
    level: "low",
    message: "TODO / FIXME added",
    pattern: /\b(TODO|FIXME|HACK|XXX)\b/,
  },
];

export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
        i += glob[i + 2] === "/" ? 2 : 1;
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export function compileCustomRule(rule: CustomRule): Rule {
  if (!rule.id || !rule.pattern || !rule.message || !["high", "medium", "low"].includes(rule.level)) {
    throw new Error(`Invalid custom rule ${JSON.stringify(rule)}: needs id, pattern, level (high|medium|low) and message`);
  }
  return {
    id: rule.id,
    level: rule.level,
    message: rule.message,
    pattern: new RegExp(rule.pattern, rule.flags ?? "i"),
    on: rule.on,
    files: rule.files ? globToRegExp(rule.files) : undefined,
  };
}

const ALWAYS_SKIPPED: Category[] = ["docs", "generated"];

export function ruleApplies(rule: Rule, category: Category, path: string): boolean {
  if (rule.files && !rule.files.test(path)) return false;
  if (rule.only) return rule.only.includes(category);
  if (ALWAYS_SKIPPED.includes(category)) return false;
  return !rule.skip?.includes(category);
}
