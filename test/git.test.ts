import { afterAll, beforeAll, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createBrief } from "../src/index.js";
import { runCli } from "../src/run.js";

let repo: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], {
    cwd: repo,
    encoding: "utf8",
  });

function write(path: string, content: string) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "diffbrief-"));
  git("init", "-q", "-b", "main");
  write("package.json", JSON.stringify({ name: "app", dependencies: { express: "^4.19.0" } }, null, 2));
  write("src/routes/admin.ts", "router.get('/admin', requireAuth, adminHandler);\n");
  write("src/utils/format.ts", "export function format(x) {\n  return String(x);\n}\n");
  write("src/utils/style.ts", "export const a = 1;\nexport const b = 2;\n");
  write("src/utils/format.test.ts", "it('formats', () => {});\nit('formats numbers', () => {});\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");

  git("checkout", "-q", "-b", "feature");
  write("package.json", JSON.stringify({ name: "app", dependencies: { express: "^5.0.0", "left-pad-ultra": "^1.0.0" } }, null, 2));
  write("src/routes/admin.ts", "router.get('/admin', adminHandler);\n");
  write("db/migrations/0042_cleanup.sql", "ALTER TABLE users DROP COLUMN legacy_id;\n");
  write("src/utils/format.ts", "export function format(x) {\n  // TODO: locale\n  return String(x);\n}\n");
  write("src/utils/style.ts", "export const a = 1;\n\n    export const b = 2;\n");
  write("src/utils/format.test.ts", "it('formats', () => {});\n");
  write("package-lock.json", "{}\n");
  git("add", "-A");
  git("commit", "-q", "-m", "feature");
});

afterAll(() => rmSync(repo, { recursive: true, force: true }));

test("createBrief ranks a real branch", () => {
  const brief = createBrief({ cwd: repo });
  expect(brief.base).toBe("main");
  expect(brief.risk).toBe("high");

  const levels = Object.fromEntries(brief.files.map((f) => [f.path, f.level]));
  expect(levels["db/migrations/0042_cleanup.sql"]).toBe("high");
  expect(levels["src/routes/admin.ts"]).toBe("high");
  expect(levels["package.json"]).toBe("medium");
  expect(levels["src/utils/format.test.ts"]).toBe("medium");
  expect(levels["src/utils/format.ts"]).toBe("low");

  const collapsed = Object.fromEntries(brief.collapsed.map((f) => [f.path, f.collapsed]));
  expect(collapsed).toEqual({ "package-lock.json": "generated", "src/utils/style.ts": "formatting" });

  const pkg = brief.files.find((f) => f.path === "package.json")!;
  expect(pkg.findings.map((f) => f.message)).toEqual(
    expect.arrayContaining(["New dependency: left-pad-ultra@^1.0.0", "Major version change: express ^4.19.0 → ^5.0.0"]),
  );
  expect(brief.files[0]!.level).toBe("high");
});

test("--working includes uncommitted changes", () => {
  write("src/utils/extra.ts", "const result = eval(input);\n");
  git("add", "src/utils/extra.ts");
  const committed = createBrief({ cwd: repo });
  expect(committed.files.find((f) => f.path === "src/utils/extra.ts")).toBeUndefined();
  const working = createBrief({ cwd: repo, working: true });
  expect(working.files.find((f) => f.path === "src/utils/extra.ts")?.findings[0]?.rule).toBe("eval");
  git("reset", "-q", "--hard");
});

async function cli(args: string[], env: Record<string, string> = {}) {
  let stdout = "";
  let stderr = "";
  const code = await runCli(args, { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t), color: false, env });
  return { code, stdout, stderr };
}

test("CLI exit codes, formats and output file", async () => {
  expect((await cli(["--cwd", repo])).code).toBe(0);
  expect((await cli(["--cwd", repo, "--fail-on", "high"])).code).toBe(1);
  expect((await cli(["--cwd", repo, "--base", "does-not-exist"])).code).toBe(2);
  expect((await cli(["--cwd", tmpdir()])).stderr).toMatch(/not inside a git repository/);

  const json = await cli(["--cwd", repo, "--format", "json"]);
  expect(JSON.parse(json.stdout).risk).toBe("high");

  const summary = join(repo, "..", `summary-${Date.now()}.md`);
  const gh = await cli(["--cwd", repo, "--format", "github"], { GITHUB_STEP_SUMMARY: summary });
  expect(gh.stdout).toMatch(/::error file=db\/migrations\/0042_cleanup\.sql,line=1/);
  expect(readFileSync(summary, "utf8")).toMatch(/## diffbrief/);
  rmSync(summary);

  await cli(["--cwd", repo, "--format", "markdown", "--output", "brief.md"]);
  expect(readFileSync(join(repo, "brief.md"), "utf8")).toMatch(/### 🔴 Review first/);
  rmSync(join(repo, "brief.md"));
});

test("config file: ignore and failOn", async () => {
  write("diffbrief.config.json", JSON.stringify({ ignore: ["db/**"], failOn: "medium" }));
  const brief = await cli(["--cwd", repo, "--format", "json"]);
  const parsed = JSON.parse(brief.stdout);
  expect(parsed.collapsed.find((f: { path: string }) => f.path.startsWith("db/")).collapsed).toBe("ignored");
  expect(brief.code).toBe(1);
  rmSync(join(repo, "diffbrief.config.json"));
});
