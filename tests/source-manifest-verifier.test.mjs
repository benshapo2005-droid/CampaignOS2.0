import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const verifier = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../scripts/verify-source-manifest.mjs",
);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    ...options,
  });

  if (result.error) {
    throw result.error;
  }

  return result;
}

function git(repo, ...args) {
  const result = run("git", ["-C", repo, ...args]);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function createFixture() {
  const repo = mkdtempSync(join(tmpdir(), "source-manifest-verifier-"));
  git(repo, "init", "--quiet");
  git(repo, "config", "user.name", "Manifest Verifier Test");
  git(repo, "config", "user.email", "manifest-verifier@example.invalid");
  git(repo, "config", "core.filemode", "true");
  writeFileSync(join(repo, "sample.txt"), "baseline\n", "utf8");
  git(repo, "add", "sample.txt");
  git(repo, "commit", "--quiet", "-m", "fixture baseline");

  const manifest = join(repo, "source-tree-manifest.txt");
  writeFileSync(
    manifest,
    `${git(repo, "ls-tree", "-r", "--full-tree", "HEAD", "--", "sample.txt")}\n`,
    "utf8",
  );

  return { manifest, repo };
}

function verify({ manifest, repo }) {
  const manifestSha256 = createHash("sha256")
    .update(readFileSync(manifest))
    .digest("hex");
  return run(process.execPath, [
    verifier,
    "--repo",
    repo,
    "--manifest",
    manifest,
    "--expected-manifest-sha256",
    manifestSha256,
    "--treeish",
    "HEAD",
  ]);
}

test("passes when the committed mode, blob, and path match", () => {
  const fixture = createFixture();
  const result = verify(fixture);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 source path matched/);
});

test("fails when a disposable committed blob changes", () => {
  const fixture = createFixture();
  writeFileSync(join(fixture.repo, "sample.txt"), "changed\n", "utf8");
  git(fixture.repo, "add", "sample.txt");
  git(fixture.repo, "commit", "--quiet", "-m", "change blob");

  const result = verify(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sample\.txt/);
});

test("fails when a disposable committed mode changes", () => {
  const fixture = createFixture();
  git(fixture.repo, "update-index", "--chmod=+x", "sample.txt");
  git(fixture.repo, "commit", "--quiet", "-m", "change mode");

  const result = verify(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sample\.txt/);
});

test("fails when a disposable committed path changes", () => {
  const fixture = createFixture();
  git(fixture.repo, "mv", "sample.txt", "renamed.txt");
  git(fixture.repo, "commit", "--quiet", "-m", "change path");

  const result = verify(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sample\.txt/);
});
