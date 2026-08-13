import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const canonicalManifestSha256 =
  "63c2803e403783668ca038bb05eaa71281d6d4414d43438c057783cc9925e033";

function parseArguments(argv) {
  const options = {
    expectedCommit: null,
    expectedManifestSha256: canonicalManifestSha256,
    manifest: "docs/transfer/source-tree-manifest.txt",
    repo: ".",
    treeish: "HEAD",
  };

  const names = new Map([
    ["--expected-commit", "expectedCommit"],
    ["--expected-manifest-sha256", "expectedManifestSha256"],
    ["--manifest", "manifest"],
    ["--repo", "repo"],
    ["--treeish", "treeish"],
  ]);

  for (let index = 0; index < argv.length; index += 2) {
    const name = names.get(argv[index]);
    const value = argv[index + 1];
    if (!name || value === undefined) {
      throw new Error(`Invalid argument: ${argv[index] ?? "<missing>"}`);
    }
    options[name] = value;
  }

  return options;
}

function resolveCommit(repo, treeish) {
  const result = spawnSync(
    "git",
    ["-C", repo, "rev-parse", "--verify", `${treeish}^{commit}`],
    { encoding: "utf8" },
  );

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `Could not resolve ${treeish} to a commit`);
  }
  return result.stdout.trim();
}

function parseManifest(bytes) {
  const text = bytes.toString("utf8");
  const lines = text.split(/\r?\n/u).filter((line) => line.length > 0);
  const entries = new Map();

  for (const line of lines) {
    const match = /^(\d{6}) blob ([0-9a-f]{40})\t(.+)$/u.exec(line);
    if (!match) {
      throw new Error(`Invalid source manifest row: ${line}`);
    }

    const [, mode, blob, path] = match;
    if (entries.has(path)) {
      throw new Error(`Duplicate source manifest path: ${path}`);
    }
    entries.set(path, { blob, mode });
  }

  if (entries.size === 0) {
    throw new Error("Source manifest is empty");
  }

  return entries;
}

function readTree(repo, treeish) {
  const result = spawnSync(
    "git",
    ["-C", repo, "ls-tree", "-z", "-r", "--full-tree", treeish],
    { encoding: "utf8" },
  );

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `git ls-tree exited ${result.status}`);
  }

  const entries = new Map();
  for (const row of result.stdout.split("\0")) {
    if (row.length === 0) {
      continue;
    }
    const match = /^(\d{6}) ([^ ]+) ([0-9a-f]{40})\t(.+)$/u.exec(row);
    if (!match) {
      throw new Error(`Unexpected git ls-tree row: ${row}`);
    }
    const [, mode, type, blob, path] = match;
    entries.set(path, { blob, mode, type });
  }
  return entries;
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const repo = resolve(options.repo);
  const manifestPath = resolve(repo, options.manifest);
  const manifestBytes = readFileSync(manifestPath);
  const manifestSha256 = createHash("sha256").update(manifestBytes).digest("hex");

  if (manifestSha256 !== options.expectedManifestSha256) {
    throw new Error(
      `Source manifest SHA-256 mismatch: expected ${options.expectedManifestSha256}, got ${manifestSha256}`,
    );
  }

  let resolvedCommit = null;
  if (options.expectedCommit !== null) {
    if (!/^[0-9a-f]{40}$/u.test(options.expectedCommit)) {
      throw new Error(`Invalid expected commit: ${options.expectedCommit}`);
    }
    resolvedCommit = resolveCommit(repo, options.treeish);
    if (resolvedCommit !== options.expectedCommit) {
      throw new Error(
        `Expected ${options.treeish} to resolve to commit ${options.expectedCommit}, got ${resolvedCommit}`,
      );
    }
  }

  const expected = parseManifest(manifestBytes);
  const actual = readTree(repo, options.treeish);
  const mismatches = [];

  for (const [path, wanted] of expected) {
    const found = actual.get(path);
    if (!found) {
      mismatches.push(`${path}: missing (expected ${wanted.mode} blob ${wanted.blob})`);
      continue;
    }
    if (found.type !== "blob" || found.mode !== wanted.mode || found.blob !== wanted.blob) {
      mismatches.push(
        `${path}: expected ${wanted.mode} blob ${wanted.blob}, got ${found.mode} ${found.type} ${found.blob}`,
      );
    }
  }

  if (mismatches.length > 0) {
    throw new Error(`Source subset mismatch:\n${mismatches.join("\n")}`);
  }

  const pathLabel = expected.size === 1 ? "source path" : "source paths";
  console.log(
    `Source manifest verified: ${expected.size} ${pathLabel} matched ${options.treeish} ` +
      `(manifest SHA-256 ${manifestSha256})` +
      (resolvedCommit === null ? "." : ` and resolved to commit ${resolvedCommit}.`),
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
