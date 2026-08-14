import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Windows launcher enforces the pinned local preflight and health deadline", async () => {
  const launcher = await readFile("scripts/local-demo/Start-SimulationOSDemo.ps1", "utf8");
  assert.match(launcher, /-p "process\.versions\.node"/);
  assert.match(launcher, /\$nodeVersion -cne "22\.13\.0"/);
  assert.match(
    launcher,
    /Test-NetConnection -ComputerName "127\.0\.0\.1" -Port 8788 -InformationLevel Quiet/,
  );
  assert.match(launcher, /TCP port 8788 is already occupied/);
  assert.match(launcher, /127\.0\.0\.1:8788\/healthz/);
  assert.match(launcher, /ElapsedMilliseconds -lt 15000/);
});

test("Windows launcher supervises exact backend and Godot process lifecycles", async () => {
  const launcher = await readFile("scripts/local-demo/Start-SimulationOSDemo.ps1", "utf8");
  const backendStart = launcher.match(/\$backend = Start-Process[\s\S]*?Wait-ForBackendHealth/);
  assert.ok(backendStart, "backend start block must exist");
  assert.match(backendStart[0], /--experimental-strip-types/);
  assert.match(backendStart[0], /tools\/local-demo\/cli\.ts/);
  assert.match(backendStart[0], /-PassThru/);
  assert.match(backendStart[0], /-WindowStyle Hidden/);
  assert.match(launcher, /Stop-Process -Id \$backend\.Id/);
  assert.doesNotMatch(launcher, /Stop-Process[^\r\n]*-Name/);
  assert.match(launcher, /\$demoProcess\.WaitForExit\(\)/);
  assert.match(launcher, /\$exitCode = \$demoProcess\.ExitCode/);
  assert.doesNotMatch(launcher, /wrangler|cloudflare|d1|r2|deploy|publish/i);
});

test("Windows command wrapper is exact and bypasses execution policy", async () => {
  const wrapper = await readFile("scripts/local-demo/Start-SimulationOSDemo.cmd", "utf8");
  assert.equal(
    wrapper.replaceAll("\r\n", "\n"),
    "@echo off\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File \"%~dp0Start-SimulationOSDemo.ps1\"\nexit /b %ERRORLEVEL%\n",
  );
});

test("builder unlinks only allowlisted bundle entries before writing", async () => {
  const builder = await readFile("scripts/local-demo/Build-SimulationOSDemo.ps1", "utf8");
  const allowlist = builder.match(/\$bundleFilenames\s*=\s*@\(([\s\S]*?)\)/);
  assert.ok(allowlist, "explicit bundle filename allowlist must exist");
  assert.deepEqual(
    [...allowlist[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]),
    [
      "SimulationOSLocalDemo.exe",
      "SimulationOSLocalDemo.pck",
      "Start-SimulationOSDemo.ps1",
      "Start-SimulationOSDemo.cmd",
      "local-demo.md",
    ],
  );
  assert.match(builder, /\$resolvedArtifactDirectory\s*=\s*\(Resolve-Path -LiteralPath \$artifactDirectory\)\.Path/);
  assert.match(builder, /\$artifactItem\.Attributes -band \[IO\.FileAttributes\]::ReparsePoint/);
  assert.match(builder, /foreach \(\$filename in \$bundleFilenames\)/);
  assert.match(builder, /Remove-Item -LiteralPath \$destination -Force/);
  assert.ok(
    builder.match(/Test-Path -LiteralPath \$destination/g)?.length >= 2,
    "builder must check each entry before removal and verify absence afterward",
  );
  assert.doesNotMatch(builder, /Remove-Item[^\r\n]*(?:-Recurse|\*)/);

  const unlink = builder.indexOf("Remove-Item -LiteralPath $destination");
  assert.ok(unlink >= 0 && unlink < builder.indexOf("--export-release"));
  assert.ok(unlink < builder.indexOf("Copy-Item -LiteralPath"));
});

test("owner build commands use the verified execution-policy recovery", async () => {
  const guide = await readFile("docs/local-demo.md", "utf8");
  assert.equal(
    guide.match(/powershell -NoProfile -ExecutionPolicy Bypass -File scripts\/local-demo\/Build-SimulationOSDemo\.ps1/g)?.length,
    2,
  );
  assert.match(guide, /execution[- ]policy/i);
});

test("local demo artifacts are ignored", async () => {
  const ignore = await readFile(".gitignore", "utf8");
  assert.match(ignore, /^\/artifacts\/local-demo\/$/m);
});
