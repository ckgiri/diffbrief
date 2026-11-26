import type { FileDiff } from "./types.js";

function unquote(path: string): string {
  if (path.startsWith('"') && path.endsWith('"')) {
    try {
      return JSON.parse(path) as string;
    } catch {
      return path.slice(1, -1);
    }
  }
  return path;
}

const stripPrefix = (path: string) => unquote(path.trim()).replace(/^[ab]\//, "");

/** Parse `git diff` unified output into files with added and removed lines. */
export function parseUnifiedDiff(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  let file: FileDiff | undefined;
  let inHunk = false;
  let oldLine = 0;
  let newLine = 0;

  for (const raw of text.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;

    if (line.startsWith("diff --git ")) {
      const match = /^diff --git (?:"?a\/)(.+?)"? (?:"?b\/)(.+?)"?$/.exec(line);
      file = {
        path: match?.[2] ?? "",
        status: "modified",
        binary: false,
        additions: 0,
        deletions: 0,
        added: [],
        removed: [],
      };
      if (match?.[1] && match[1] !== match[2]) file.oldPath = match[1];
      files.push(file);
      inHunk = false;
      continue;
    }
    if (!file) continue;

    if (!inHunk) {
      if (line.startsWith("new file mode")) file.status = "added";
      else if (line.startsWith("deleted file mode")) file.status = "deleted";
      else if (line.startsWith("rename from ")) {
        file.oldPath = unquote(line.slice("rename from ".length));
        file.status = "renamed";
      } else if (line.startsWith("rename to ")) {
        file.path = unquote(line.slice("rename to ".length));
        file.status = "renamed";
      } else if (line.startsWith("Binary files ") || line === "GIT binary patch") file.binary = true;
      else if (line.startsWith("--- ")) {
        const p = line.slice(4);
        if (p !== "/dev/null" && file.status !== "renamed") file.oldPath = undefined;
      } else if (line.startsWith("+++ ")) {
        const p = line.slice(4);
        if (p !== "/dev/null") file.path = stripPrefix(p);
      }
    }

    if (line.startsWith("@@")) {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (hunk) {
        oldLine = Number(hunk[1]);
        newLine = Number(hunk[2]);
        inHunk = true;
      }
      continue;
    }
    if (!inHunk) continue;

    if (line.startsWith("+")) {
      file.added.push({ line: newLine++, text: line.slice(1) });
      file.additions++;
    } else if (line.startsWith("-")) {
      file.removed.push({ line: oldLine++, text: line.slice(1) });
      file.deletions++;
    } else if (line.startsWith(" ")) {
      oldLine++;
      newLine++;
    }
  }

  for (const f of files) {
    if (f.status !== "renamed") delete f.oldPath;
  }
  return files;
}
