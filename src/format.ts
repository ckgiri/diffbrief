import type { Brief, CollapseReason, FileBrief, Finding, Level } from "./types.js";

export type OutputFormat = "terminal" | "markdown" | "json" | "github";

const LOW_LIMIT = 15;
const num = (n: number) => n.toLocaleString("en-US");
const stat = (f: FileBrief) => `+${num(f.additions)} −${num(f.deletions)}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function where(finding: Finding): string {
  if (finding.lines.length === 0) return "";
  const unique = [...new Set(finding.lines)].sort((a, b) => a - b);
  const shown = unique.slice(0, 5).join(", ") + (unique.length > 5 ? `, +${unique.length - 5} more` : "");
  const prefix = finding.side === "removed" ? "removed at old line" : "line";
  return `${prefix}${unique.length > 1 ? "s" : ""} ${shown}`;
}

function collapsedSummary(brief: Brief): string {
  const groups: Record<CollapseReason, number> = { generated: 0, formatting: 0, tests: 0, docs: 0, ignored: 0 };
  for (const f of brief.collapsed) groups[f.collapsed!]++;
  const labels: Record<CollapseReason, string> = {
    generated: "lockfiles/generated",
    formatting: "formatting-only",
    tests: "tests",
    docs: "docs",
    ignored: "ignored",
  };
  return (Object.keys(groups) as CollapseReason[])
    .filter((k) => groups[k] > 0)
    .map((k) => `${groups[k]} ${labels[k]}`)
    .join(" · ");
}

const RISK_LABEL: Record<Level, string> = { high: "HIGH", medium: "MEDIUM", low: "LOW", none: "NONE" };

// ---------- terminal ----------

function terminal(brief: Brief, color: boolean): string {
  const paint = (code: number) => (t: string) => (color ? `\x1b[${code}m${t}\x1b[0m` : t);
  const red = paint(31);
  const yellow = paint(33);
  const green = paint(32);
  const dim = paint(2);
  const bold = paint(1);
  const levelColor = { high: red, medium: yellow, low: green, none: dim };
  const icon = { high: "✖", medium: "▲", low: "•", none: " " };

  const out: string[] = [];
  const { totals } = brief;
  out.push(
    `${bold("diffbrief")} ${dim("·")} ${brief.base}...${brief.head} ${dim("·")} ${plural(totals.files, "file")} ${dim("·")} +${num(totals.additions)} −${num(totals.deletions)} ${dim("·")} Risk: ${levelColor[brief.risk](bold(RISK_LABEL[brief.risk]))}`,
  );

  if (brief.totals.files === 0) {
    out.push("", dim("No changes."));
    return out.join("\n");
  }

  const section = (level: Level, title: string) => {
    const files = brief.files.filter((f) => f.level === level);
    if (!files.length) return;
    out.push("", levelColor[level](bold(`${RISK_LABEL[level]}  ${title}`)) + dim(` (${files.length})`));
    const shown = level === "low" ? files.slice(0, LOW_LIMIT) : files;
    for (const f of shown) {
      const rename = f.oldPath ? dim(` (from ${f.oldPath})`) : "";
      out.push(`  ${bold(f.path)}${rename}  ${dim(`${stat(f)} · ${f.category}${f.status === "added" ? " · new" : f.status === "deleted" ? " · deleted" : ""}`)}`);
      for (const finding of f.findings.filter((x) => !x.rule.startsWith("path:") || level !== "low")) {
        const loc = where(finding);
        out.push(`    ${levelColor[finding.level](icon[finding.level])} ${finding.message}${loc ? dim(`  ${loc}`) : ""}`);
      }
    }
    if (files.length > shown.length) out.push(dim(`  …and ${files.length - shown.length} more`));
  };

  section("high", "Review first");
  section("medium", "Check carefully");
  section("low", "Quick look");
  if (brief.collapsed.length) out.push("", dim(`Collapsed ${brief.collapsed.length}: ${collapsedSummary(brief)}`));
  return out.join("\n");
}

// ---------- markdown ----------

const md = (text: string) => text.replace(/\|/g, "\\|");
const EMOJI: Record<Level, string> = { high: "🔴", medium: "🟠", low: "🟢", none: "⚪" };

function markdown(brief: Brief): string {
  const { totals } = brief;
  const out: string[] = [];
  out.push(`## diffbrief: ${EMOJI[brief.risk]} ${RISK_LABEL[brief.risk].toLowerCase()} risk`);
  out.push("");
  out.push(`\`${brief.base}...${brief.head}\` · ${plural(totals.files, "file")} · +${num(totals.additions)} −${num(totals.deletions)}`);

  for (const [level, title] of [["high", "Review first"], ["medium", "Check carefully"]] as const) {
    const files = brief.files.filter((f) => f.level === level);
    if (!files.length) continue;
    out.push("", `### ${EMOJI[level]} ${title}`, "", "| File | Why |", "|---|---|");
    for (const f of files) {
      const why = f.findings
        .filter((x) => x.level !== "low" && x.level !== "none")
        .map((x) => md(x.message) + (where(x) ? ` _(${where(x)})_` : ""))
        .join("<br>");
      out.push(`| \`${md(f.path)}\` ${stat(f)} | ${why} |`);
    }
  }

  const low = brief.files.filter((f) => f.level === "low");
  if (low.length) {
    out.push("", `<details><summary>${EMOJI.low} Quick look (${plural(low.length, "file")})</summary>`, "");
    for (const f of low) {
      const notes = f.findings.filter((x) => !x.rule.startsWith("path:")).map((x) => x.message);
      out.push(`- \`${f.path}\` ${stat(f)}${notes.length ? ` · ${notes.join(", ")}` : ""}`);
    }
    out.push("", "</details>");
  }

  if (brief.collapsed.length) {
    out.push("", `<details><summary>Collapsed (${collapsedSummary(brief)})</summary>`, "");
    for (const f of brief.collapsed) out.push(`- \`${f.path}\` ${stat(f)} · ${f.collapsed}`);
    out.push("", "</details>");
  }

  if (brief.totals.files === 0) out.push("", "No changes.");
  out.push("", "<sub>Generated by [diffbrief](https://github.com/ckgiri/diffbrief)</sub>");
  return out.join("\n");
}

// ---------- github annotations ----------

function github(brief: Brief): string {
  const escapeData = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const escapeProp = (s: string) => escapeData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
  const out: string[] = [];
  for (const f of brief.files) {
    for (const finding of f.findings) {
      if (finding.level !== "high" && finding.level !== "medium") continue;
      const command = finding.level === "high" ? "error" : "warning";
      const line = finding.side === "removed" ? undefined : finding.lines[0];
      const props = [`file=${escapeProp(f.path)}`, ...(line ? [`line=${line}`] : []), `title=${escapeProp(`diffbrief: ${finding.rule}`)}`];
      out.push(`::${command} ${props.join(",")}::${escapeData(finding.message + (finding.side === "removed" && where(finding) ? ` (${where(finding)})` : ""))}`);
    }
  }
  out.push(
    `diffbrief: risk ${brief.risk} · ${brief.counts.high} high, ${brief.counts.medium} medium, ${brief.counts.low} low · ${brief.collapsed.length} collapsed`,
  );
  return out.join("\n");
}

export function formatBrief(brief: Brief, format: OutputFormat = "terminal", color = false): string {
  if (format === "json") return JSON.stringify(brief, null, 2);
  if (format === "markdown") return markdown(brief);
  if (format === "github") return github(brief);
  return terminal(brief, color);
}
