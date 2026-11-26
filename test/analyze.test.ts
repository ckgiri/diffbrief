import { describe, expect, test } from "vitest";
import { analyzeDiff, classify, formatBrief, parseUnifiedDiff, type FileDiff } from "../src/index.js";

function fd(path: string, added: string[] = [], removed: string[] = [], status: FileDiff["status"] = "modified"): FileDiff {
  return {
    path,
    status,
    binary: false,
    additions: added.length,
    deletions: removed.length,
    added: added.map((text, i) => ({ line: i + 1, text })),
    removed: removed.map((text, i) => ({ line: i + 1, text })),
  };
}

const rulesFor = (file: FileDiff) => {
  const brief = analyzeDiff([file]);
  const all = [...brief.files, ...brief.collapsed][0]!;
  return all.findings.map((f) => f.rule);
};

describe("parseUnifiedDiff", () => {
  const diff = [
    "diff --git a/src/app.ts b/src/app.ts",
    "index 111..222 100644",
    "--- a/src/app.ts",
    "+++ b/src/app.ts",
    "@@ -10,2 +10,3 @@ function x() {",
    "-const a = 1;",
    "-const b = 2;",
    "+const a = 10;",
    "+const b = 20;",
    "+const c = 30;",
    "@@ -40 +41 @@",
    "-old();",
    "+fresh();",
    "diff --git a/new.ts b/new.ts",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/new.ts",
    "@@ -0,0 +1 @@",
    "+export const x = 1;",
    "diff --git a/gone.ts b/gone.ts",
    "deleted file mode 100644",
    "--- a/gone.ts",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "---removed line that starts with dashes",
    "diff --git a/old/name.ts b/new/name.ts",
    "similarity index 90%",
    "rename from old/name.ts",
    "rename to new/name.ts",
    "diff --git a/logo.png b/logo.png",
    "Binary files a/logo.png and b/logo.png differ",
  ].join("\n");

  const files = parseUnifiedDiff(diff);

  test("statuses, paths and counts", () => {
    expect(files.map((f) => [f.path, f.status, f.additions, f.deletions])).toEqual([
      ["src/app.ts", "modified", 4, 3],
      ["new.ts", "added", 1, 0],
      ["gone.ts", "deleted", 0, 1],
      ["new/name.ts", "renamed", 0, 0],
      ["logo.png", "modified", 0, 0],
    ]);
    expect(files[3]!.oldPath).toBe("old/name.ts");
    expect(files[4]!.binary).toBe(true);
    expect(files[0]!.oldPath).toBeUndefined();
  });

  test("line numbers follow hunk headers", () => {
    expect(files[0]!.added.map((l) => l.line)).toEqual([10, 11, 12, 41]);
    expect(files[0]!.removed.map((l) => l.line)).toEqual([10, 11, 40]);
    expect(files[2]!.removed[0]!.text).toBe("--removed line that starts with dashes");
  });
});

describe("classify", () => {
  test.each([
    ["package-lock.json", "generated"],
    ["apps/web/dist/main.js", "generated"],
    ["src/__snapshots__/a.snap", "generated"],
    ["src/auth/session.ts", "security"],
    ["src/middleware/csrf.ts", "security"],
    ["db/migrations/0042_drop.sql", "data"],
    ["prisma/schema.prisma", "data"],
    [".github/workflows/deploy.yml", "config"],
    ["Dockerfile", "config"],
    [".env.production", "config"],
    ["package.json", "deps"],
    ["src/routes/users.ts", "api"],
    ["src/utils/format.ts", "source"],
    ["src/utils/format.test.ts", "tests"],
    ["tests/e2e/login.spec.ts", "tests"],
    ["README.md", "docs"],
  ])("%s -> %s", (path, category) => {
    expect(classify(path)).toBe(category);
  });
});

describe("rules", () => {
  test.each([
    ["eval", "src/a.ts", ["const fn = eval(code);"]],
    ["private-key", "src/a.ts", ["-----BEGIN RSA PRIVATE KEY-----"]],
    ["api-key", "src/a.ts", ["const key = 'AKIAABCDEFGHIJKLMNOP';"]],
    ["tls-disabled", "src/a.ts", ["https.request({ rejectUnauthorized: false })"]],
    ["destructive-sql", "db/migrations/1.sql", ["ALTER TABLE users DROP COLUMN legacy_id;"]],
    ["destructive-migration", "db/migrations/1.ts", ["await knex.schema.dropTable('orders')"]],
    ["hardcoded-credential", "src/a.ts", ['const password = "hunter2hunter2";']],
    ["shell-exec", "src/a.ts", ["import { execSync } from 'node:child_process'"]],
    ["sql-injection", "src/a.ts", ["db.query(`SELECT * FROM users WHERE id = ${id}`)"]],
    ["xss", "src/a.tsx", ["<div dangerouslySetInnerHTML={{ __html: html }} />"]],
    ["cors-any-origin", "src/a.ts", ["app.use(cors())"]],
    ["auth-disabled", "src/routes/a.ts", ["router.get('/admin', { auth: false }, handler)"]],
    ["weak-hash", "src/a.ts", ["crypto.createHash('md5')"]],
    ["insecure-random", "src/auth/reset.ts", ["const token = Math.random().toString(36)"]],
    ["focused-test", "src/a.test.ts", ["it.only('works', () => {})"]],
    ["skipped-test", "src/a.test.ts", ["it.skip('works', () => {})"]],
    ["suppression", "src/a.ts", ["// @ts-ignore"]],
    ["debug-output", "src/a.ts", ["console.log(user)"]],
    ["todo", "src/a.ts", ["// TODO: handle errors"]],
  ])("%s", (rule, path, added) => {
    expect(rulesFor(fd(path, added))).toContain(rule);
  });

  test("no false positives on ordinary code", () => {
    const rules = rulesFor(
      fd("src/utils/math.ts", [
        "export const sum = (a: number, b: number) => a + b;",
        "const re = /x/; re.exec(text);",
        "const evaluate = (expr) => parse(expr);",
        "const options = { origin: 'https://app.example.com' };",
      ]),
    );
    expect(rules).toEqual([]);
  });

  test("removed auth check flags only when not re-added", () => {
    const removed = fd("src/routes/admin.ts", ["router.get('/admin', handler)"], ["router.get('/admin', requireAuth, handler)"]);
    expect(rulesFor(removed)).toContain("removed-auth-check");
    const moved = fd("src/routes/admin.ts", ["router.use(requireAuth)"], ["router.get('/admin', requireAuth, handler)"]);
    expect(rulesFor(moved)).not.toContain("removed-auth-check");
  });

  test("tests removed and test file deleted", () => {
    expect(rulesFor(fd("src/a.test.ts", [], ["it('a', () => {})", "it('b', () => {})"]))).toContain("tests-removed");
    expect(rulesFor(fd("src/b.test.ts", [], ["test('x', () => {})"], "deleted"))).toContain("test-deleted");
  });

  test("docs never trigger code rules", () => {
    const brief = analyzeDiff([fd("docs/guide.md", ["eval(x) and console.log and AKIAABCDEFGHIJKLMNOP"])]);
    expect(brief.collapsed[0]).toMatchObject({ collapsed: "docs" });
  });

  test("custom rules with file globs", () => {
    const rules = [{ id: "no-legacy", pattern: "legacyClient", level: "medium" as const, message: "Uses legacy client", files: "src/payments/**" }];
    const hit = analyzeDiff([fd("src/payments/charge.ts", ["legacyClient.charge()"])], { rules });
    expect(hit.files[0]!.findings.map((f) => f.rule)).toContain("no-legacy");
    const miss = analyzeDiff([fd("src/other.ts", ["legacyClient.charge()"])], { rules });
    expect(miss.files[0]!.findings.map((f) => f.rule)).not.toContain("no-legacy");
  });
});

describe("package.json analysis", () => {
  const base = JSON.stringify({ dependencies: { react: "^18.2.0", lodash: "^4.17.21" }, scripts: { build: "tsc" } });
  const head = JSON.stringify({
    dependencies: { react: "^19.0.0", lodash: "^4.17.21", "left-pad-ultra": "^1.0.0", forked: "github:someone/forked#main" },
    devDependencies: { vitest: "^2.1.0" },
    scripts: { build: "tsc", postinstall: "node setup.js" },
  });
  const file = fd("package.json", ['    "left-pad-ultra": "^1.0.0",', '    "postinstall": "node setup.js"']);
  const brief = analyzeDiff([file], { readFile: (side) => (side === "base" ? base : head) });
  const findings = brief.files[0]!.findings;

  test("detects new, remote and major-bumped dependencies and install scripts", () => {
    const byRule = (rule: string) => findings.filter((f) => f.rule === rule).map((f) => [f.level, f.message]);
    expect(byRule("dep-added")).toEqual([
      ["medium", "New dependency: left-pad-ultra@^1.0.0"],
      ["low", "New dev dependency: vitest@^2.1.0"],
    ]);
    expect(byRule("dep-remote")).toEqual([["high", "Dependency installed from git/URL/file: forked@github:someone/forked#main"]]);
    expect(byRule("dep-major")).toEqual([["medium", "Major version change: react ^18.2.0 → ^19.0.0"]]);
    expect(byRule("install-script")).toEqual([["high", 'Install script added: "postinstall": "node setup.js"']]);
    expect(findings.find((f) => f.rule === "dep-added")!.lines).toEqual([1]);
    expect(brief.risk).toBe("high");
  });
});

describe("brief", () => {
  const brief = analyzeDiff(
    [
      fd("src/utils/format.ts", ["const x = 1;"]),
      fd("db/migrations/0042.sql", ["DROP TABLE legacy_users;"]),
      fd("package-lock.json", ["{}"]),
      fd("src/auth/session.ts", ["const ttl = 30 * DAY;"]),
      fd("src/style.ts", ["  const y = 2;"]),
    ],
    { formattingOnly: new Set(["src/style.ts"]), base: "main", head: "feature" },
  );

  test("review order and overall risk", () => {
    expect(brief.risk).toBe("high");
    expect(brief.files.map((f) => [f.path, f.level])).toEqual([
      ["db/migrations/0042.sql", "high"],
      ["src/auth/session.ts", "medium"],
      ["src/utils/format.ts", "low"],
    ]);
    expect(brief.collapsed.map((f) => [f.path, f.collapsed])).toEqual([
      ["package-lock.json", "generated"],
      ["src/style.ts", "formatting"],
    ]);
    expect(brief.counts).toEqual({ high: 1, medium: 1, low: 1, none: 0 });
  });

  test("formats", () => {
    const text = formatBrief(brief, "terminal");
    expect(text).toMatch(/Risk: HIGH/);
    expect(text.indexOf("0042.sql")).toBeLessThan(text.indexOf("session.ts"));
    expect(text).toMatch(/Collapsed 2: 1 lockfiles\/generated · 1 formatting-only/);

    const markdown = formatBrief(brief, "markdown");
    expect(markdown).toMatch(/^## diffbrief: 🔴 high risk/);
    expect(markdown).toMatch(/\| `db\/migrations\/0042\.sql` \+1 −0 \| Destructive schema or data change/);

    const gh = formatBrief(brief, "github");
    expect(gh).toMatch(/^::error file=db\/migrations\/0042\.sql,line=1,title=diffbrief%3A destructive-sql::/m);
    expect(gh).toMatch(/^::warning file=src\/auth\/session\.ts,title=diffbrief%3A path%3Asecurity::/m);

    expect(JSON.parse(formatBrief(brief, "json")).risk).toBe("high");
  });

  test("empty diff", () => {
    const empty = analyzeDiff([]);
    expect(empty.risk).toBe("none");
    expect(formatBrief(empty)).toMatch(/No changes/);
  });
});
