import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { rank } from "./analyze.js";
import { formatBrief, type OutputFormat } from "./format.js";
import { createBrief } from "./git.js";
import type { CustomRule, Level } from "./types.js";

declare const __VERSION__: string;
const VERSION = typeof __VERSION__ !== "undefined" ? __VERSION__ : "dev";

const HELP = `diffbrief - a risk-ranked review brief for your branch

Usage
  npx diffbrief [options]

Options
  --base <ref>          Branch or commit to compare against (default: main, master, origin/main, origin/master)
  --head <ref>          Default: HEAD
  --working             Include uncommitted changes
  --format <type>       terminal | markdown | json | github (default: terminal)
  --output <file>       Write the brief to a file instead of stdout
  --fail-on <level>     Exit 1 when risk is at least high | medium | low (default: never)
  --ignore <glob>       Collapse matching files as noise (repeatable)
  --cwd <dir>           Repository directory
  -h, --help            Show help
  -v, --version         Show version

Config
  diffbrief.config.json: { "base": "develop", "ignore": ["src/gen/**"], "failOn": "high",
  "rules": [{ "id": "no-legacy", "pattern": "legacyClient", "level": "medium", "message": "Uses the legacy client" }] }

Exit codes
  0  ok   1  risk at or above --fail-on   2  error`;

interface FileConfig {
  base?: string;
  ignore?: string[];
  failOn?: Level;
  rules?: CustomRule[];
  format?: OutputFormat;
}

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  color: boolean;
  env: Record<string, string | undefined>;
}

const defaultIO: CliIO = {
  stdout: (t) => console.log(t),
  stderr: (t) => console.error(t),
  color: process.stdout.isTTY === true && !process.env.NO_COLOR,
  env: process.env,
};

function loadConfig(cwd: string): FileConfig {
  try {
    return JSON.parse(readFileSync(resolve(cwd, "diffbrief.config.json"), "utf8")) as FileConfig;
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return {};
    throw new Error(`Invalid diffbrief.config.json: ${(error as Error).message}`);
  }
}

export async function runCli(argv: string[], io: CliIO = defaultIO): Promise<number> {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        base: { type: "string" },
        head: { type: "string" },
        working: { type: "boolean" },
        format: { type: "string" },
        output: { type: "string" },
        "fail-on": { type: "string" },
        ignore: { type: "string", multiple: true },
        cwd: { type: "string" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
    if (values.help) {
      io.stdout(HELP);
      return 0;
    }
    if (values.version) {
      io.stdout(VERSION);
      return 0;
    }

    const cwd = resolve(values.cwd ?? process.cwd());
    const config = loadConfig(cwd);
    const format = (values.format ?? config.format ?? "terminal") as OutputFormat;
    if (!["terminal", "markdown", "json", "github"].includes(format)) throw new Error("--format must be terminal, markdown, json or github");
    const failOn = (values["fail-on"] ?? config.failOn) as Level | undefined;
    if (failOn && !["high", "medium", "low"].includes(failOn)) throw new Error("--fail-on must be high, medium or low");

    const brief = createBrief({
      cwd,
      base: values.base ?? config.base,
      head: values.head,
      working: values.working,
      ignore: [...(config.ignore ?? []), ...(values.ignore ?? [])],
      rules: config.rules,
    });

    const text = formatBrief(brief, format, format === "terminal" && io.color && !values.output);
    if (values.output) writeFileSync(resolve(cwd, values.output), `${text}\n`);
    else io.stdout(text);

    // In GitHub Actions, also add the brief to the job summary.
    if (format === "github" && io.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(io.env.GITHUB_STEP_SUMMARY, `${formatBrief(brief, "markdown")}\n`);
    }

    return failOn && rank(brief.risk) >= rank(failOn) ? 1 : 0;
  } catch (error) {
    io.stderr(`diffbrief: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}
