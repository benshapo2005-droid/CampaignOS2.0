import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

function createFixture(context) {
  const repo = mkdtempSync(join(tmpdir(), "source-manifest-verifier-"));
  context.after(() => rmSync(repo, { force: true, recursive: true }));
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

function verify({ expectedCommit, manifest, repo, treeish = "HEAD" }) {
  const manifestSha256 = createHash("sha256")
    .update(readFileSync(manifest))
    .digest("hex");
  const args = [
    verifier,
    "--repo",
    repo,
    "--manifest",
    manifest,
    "--expected-manifest-sha256",
    manifestSha256,
    "--treeish",
    treeish,
  ];
  if (expectedCommit) {
    args.push("--expected-commit", expectedCommit);
  }
  return run(process.execPath, args);
}

test("passes when the committed mode, blob, and path match", (context) => {
  const fixture = createFixture(context);
  const result = verify(fixture);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 source path matched/);
});

test("fails when a disposable committed blob changes", (context) => {
  const fixture = createFixture(context);
  writeFileSync(join(fixture.repo, "sample.txt"), "changed\n", "utf8");
  git(fixture.repo, "add", "sample.txt");
  git(fixture.repo, "commit", "--quiet", "-m", "change blob");

  const result = verify(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sample\.txt/);
});

test("fails when a disposable committed mode changes", (context) => {
  const fixture = createFixture(context);
  git(fixture.repo, "update-index", "--chmod=+x", "sample.txt");
  git(fixture.repo, "commit", "--quiet", "-m", "change mode");

  const result = verify(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sample\.txt/);
});

test("fails when a disposable committed path changes", (context) => {
  const fixture = createFixture(context);
  git(fixture.repo, "mv", "sample.txt", "renamed.txt");
  git(fixture.repo, "commit", "--quiet", "-m", "change path");

  const result = verify(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sample\.txt/);
});

test("verifies an immutable baseline commit instead of mutable HEAD", (context) => {
  const fixture = createFixture(context);
  const baselineCommit = git(fixture.repo, "rev-parse", "HEAD");
  git(fixture.repo, "tag", "-a", "baseline", "-m", "verified baseline", baselineCommit);
  writeFileSync(join(fixture.repo, "sample.txt"), "evolved\n", "utf8");
  git(fixture.repo, "add", "sample.txt");
  git(fixture.repo, "commit", "--quiet", "-m", "evolve main");

  const result = verify({
    ...fixture,
    expectedCommit: baselineCommit,
    treeish: "refs/tags/baseline",
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, new RegExp(`resolved to commit ${baselineCommit}`));
});

test("fails when a treeish resolves to a different commit with the same source tree", (context) => {
  const fixture = createFixture(context);
  const baselineCommit = git(fixture.repo, "rev-parse", "HEAD");
  git(fixture.repo, "commit", "--allow-empty", "--quiet", "-m", "retarget only");
  const movedCommit = git(fixture.repo, "rev-parse", "HEAD");
  git(fixture.repo, "tag", "-a", "moved", "-m", "moved baseline", movedCommit);

  const result = verify({
    ...fixture,
    expectedCommit: baselineCommit,
    treeish: "refs/tags/moved",
  });

  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    new RegExp(
      `Expected refs/tags/moved to resolve to commit ${baselineCommit}, got ${movedCommit}`,
    ),
  );
});
