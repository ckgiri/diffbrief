import type { DiffLine, Finding } from "./types.js";

const DEP_FIELDS = ["dependencies", "optionalDependencies", "peerDependencies", "devDependencies"] as const;
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepare", "prepublish"];

type Manifest = Partial<Record<(typeof DEP_FIELDS)[number], Record<string, string>>> & { scripts?: Record<string, string> };

function parse(text: string | undefined): Manifest | undefined {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as Manifest;
  } catch {
    return undefined;
  }
}

function collect(manifest: Manifest | undefined): Map<string, { spec: string; dev: boolean }> {
  const deps = new Map<string, { spec: string; dev: boolean }>();
  for (const field of DEP_FIELDS) {
    for (const [name, spec] of Object.entries(manifest?.[field] ?? {})) {
      if (!deps.has(name) || field !== "devDependencies") deps.set(name, { spec: String(spec), dev: field === "devDependencies" });
    }
  }
  return deps;
}

const isRemote = (spec: string) =>
  /^(git\+|git:|github:|gitlab:|bitbucket:|https?:|file:|link:)/.test(spec) || /^[\w.-]+\/[\w.-]+(#.+)?$/.test(spec);

function major(spec: string): number | undefined {
  const m = /(\d+)/.exec(spec.replace(/^npm:[^@]+@/, ""));
  return m ? Number(m[1]) : undefined;
}

/** Compare package.json before and after. */
export function analyzeManifest(baseText: string | undefined, headText: string | undefined, added: DiffLine[]): Finding[] {
  const head = parse(headText);
  if (!head) return [];
  const base = parse(baseText);
  const before = collect(base);
  const after = collect(head);
  const findings: Finding[] = [];
  const lineOf = (needle: string) => {
    const hit = added.find((l) => l.text.includes(`"${needle}"`));
    return hit ? [hit.line] : [];
  };

  for (const [name, { spec, dev }] of after) {
    const previous = before.get(name);
    if (isRemote(spec) && previous?.spec !== spec) {
      findings.push({ rule: "dep-remote", level: "high", message: `Dependency installed from git/URL/file: ${name}@${spec}`, lines: lineOf(name) });
    } else if (!previous) {
      findings.push({
        rule: "dep-added",
        level: dev ? "low" : "medium",
        message: `New ${dev ? "dev " : ""}dependency: ${name}@${spec}`,
        lines: lineOf(name),
      });
    } else if (previous.spec !== spec) {
      const from = major(previous.spec);
      const to = major(spec);
      if (from !== undefined && to !== undefined && from !== to) {
        findings.push({ rule: "dep-major", level: "medium", message: `Major version change: ${name} ${previous.spec} → ${spec}`, lines: lineOf(name) });
      }
    }
  }

  for (const script of INSTALL_SCRIPTS) {
    const now = head.scripts?.[script];
    const was = base?.scripts?.[script];
    if (now && now !== was) {
      findings.push({
        rule: "install-script",
        level: script === "prepare" ? "medium" : "high",
        message: `Install script ${was ? "changed" : "added"}: "${script}": "${now}"`,
        lines: lineOf(script),
      });
    }
  }
  return findings;
}
