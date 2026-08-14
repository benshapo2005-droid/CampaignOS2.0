import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

function powerShellFunction(source, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const declaration = new RegExp(`function\\s+${escapedName}\\s*\\{`, "i").exec(source);
  assert.ok(declaration, `PowerShell function ${name} must exist`);
  const openBrace = source.indexOf("{", declaration.index);
  let depth = 0;
  for (let index = openBrace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] !== "}") continue;
    depth -= 1;
    if (depth === 0) {
      return {
        body: source.slice(openBrace + 1, index),
        end: index + 1,
      };
    }
  }
  assert.fail(`PowerShell function ${name} has no balanced closing brace`);
}

function mainTail(source, functionNames) {
  const end = Math.max(...functionNames.map((name) => powerShellFunction(source, name).end));
  return source.slice(end);
}

function assertInOrder(source, ...fragments) {
  let cursor = -1;
  for (const fragment of fragments) {
    const next = source.indexOf(fragment, cursor + 1);
    assert.ok(next > cursor, `Expected ${JSON.stringify(fragment)} after index ${cursor}`);
    cursor = next;
  }
}

test("launcher preflight couples exact Node and occupied-port failures before start", async () => {
  const launcher = await readFile("scripts/local-demo/Start-SimulationOSDemo.ps1", "utf8");
  const main = mainTail(launcher, ["Test-LoopbackPortOccupied", "Wait-ForBackendHealth"]);
  const pinnedNodeBlock = main.match(/if \(\$nodeVersion -cne "22\.13\.0"\) \{([\s\S]*?)\}/);
  assert.ok(pinnedNodeBlock, "exact Node comparison conditional must exist");
  assert.match(pinnedNodeBlock[1], /throw "Node 22\.13\.0 is required/);
  assert.doesNotMatch(main, /if \(\s*\$false\s*\)/i);

  const occupiedBlock = main.match(/if \(Test-LoopbackPortOccupied\) \{([\s\S]*?)\}/);
  assert.ok(occupiedBlock, "occupied-port conditional must exist");
  assert.match(occupiedBlock[1], /throw "TCP port 8788 is already occupied/);
  assert.ok(main.indexOf(occupiedBlock[0]) < main.indexOf("$backend = Start-Process"));
});

test("launcher health helper is bounded and called between backend and Godot starts", async () => {
  const launcher = await readFile("scripts/local-demo/Start-SimulationOSDemo.ps1", "utf8");
  const health = powerShellFunction(launcher, "Wait-ForBackendHealth").body;
  assert.match(health, /http:\/\/127\.0\.0\.1:8788\/healthz/);
  assert.match(health, /ElapsedMilliseconds -lt 15000/);
  assert.match(health, /\[int\]\$response\.StatusCode -eq 200/);
  assert.match(health, /Start-Sleep -Milliseconds \$sleepMilliseconds/);
  assert.match(health, /throw "The local demo backend did not become healthy within 15 seconds\."\s*$/);
  assertInOrder(health, "while ($timer.ElapsedMilliseconds -lt 15000)", "if ([int]$response.StatusCode -eq 200)", "Start-Sleep", "throw \"The local demo backend did not become healthy");

  const main = mainTail(launcher, ["Test-LoopbackPortOccupied", "Wait-ForBackendHealth"]);
  assertInOrder(main, "$backend = Start-Process", "Wait-ForBackendHealth -BackendProcess $backend", "$demoProcess = Start-Process");
});

test("launcher owns one exact backend cleanup and propagates the Godot exit", async () => {
  const launcher = await readFile("scripts/local-demo/Start-SimulationOSDemo.ps1", "utf8");
  const main = mainTail(launcher, ["Test-LoopbackPortOccupied", "Wait-ForBackendHealth"]);
  const stopCommands = launcher.match(/^[ \t]*Stop-Process[^\r\n]*/gm) ?? [];
  assert.equal(stopCommands.length, 1);
  assert.match(stopCommands[0], /^\s*Stop-Process -Id \$backend\.Id -Force(?:\s|$)/);
  assert.doesNotMatch(launcher, /Stop-Process[^\r\n]*-Name|\|\s*Stop-Process|Get-Process[^\r\n]*node|taskkill/i);

  const godotStart = main.match(/\$demoProcess = Start-Process[\s\S]*?\$demoProcess\.WaitForExit\(\)/);
  assert.ok(godotStart, "Godot start and wait block must exist");
  assert.match(godotStart[0], /-PassThru/);
  assertInOrder(main, "$demoProcess = Start-Process", "$demoProcess.WaitForExit()", "$exitCode = $demoProcess.ExitCode", "exit $exitCode");
  assert.match(main, /exit \$exitCode\s*$/);
  assert.doesNotMatch(main, /exit\s+0\b/);
  assert.doesNotMatch(launcher, /wrangler|cloudflare|d1|r2|deploy|publish/i);
});

test("Windows command wrapper is exact and bypasses execution policy", async () => {
  const wrapper = await readFile("scripts/local-demo/Start-SimulationOSDemo.cmd", "utf8");
  assert.equal(
    wrapper.replaceAll("\r\n", "\n"),
    "@echo off\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File \"%~dp0Start-SimulationOSDemo.ps1\"\nexit /b %ERRORLEVEL%\n",
  );
});

test("builder resolves exact entries by enumerating the validated parent", async () => {
  const builder = await readFile("scripts/local-demo/Build-SimulationOSDemo.ps1", "utf8");
  const exactEntry = powerShellFunction(builder, "Get-ExactBundleEntry").body;
  assert.match(exactEntry, /Get-ChildItem -LiteralPath \$BundleDir -Force/);
  assert.match(exactEntry, /Where-Object \{ \$_\.Name -ceq \$FileName \}/);
  assert.match(exactEntry, /if \(\$entries\.Count -gt 1\)[\s\S]*?throw/);
  assert.match(exactEntry, /return \$entries\[0\]/);
  assert.doesNotMatch(exactEntry, /Test-Path/);

  const parent = powerShellFunction(builder, "Assert-ExactBundleDirectory").body;
  assert.match(parent, /Resolve-Path -LiteralPath \$BundleDir/);
  assert.match(parent, /Equals\(\$ExpectedBundleDir, \[StringComparison\]::OrdinalIgnoreCase\)/);
  assert.match(parent, /Attributes -band \[IO\.FileAttributes\]::ReparsePoint/);
});

test("builder unlinks and proves absence by exact parent enumeration", async () => {
  const builder = await readFile("scripts/local-demo/Build-SimulationOSDemo.ps1", "utf8");
  const remove = powerShellFunction(builder, "Remove-ExactBundleEntry").body;
  assertInOrder(remove, "Get-ExactBundleEntry", "Remove-Item -LiteralPath $entry.FullName -Force", "Get-ExactBundleEntry", "throw");
  assert.doesNotMatch(remove, /Test-Path|-Recurse|\*/);

  const absent = powerShellFunction(builder, "Assert-BundleEntryAbsent").body;
  assert.match(absent, /Get-ExactBundleEntry/);
  assert.match(absent, /throw/);
  assert.doesNotMatch(absent, /Test-Path/);

  const removeCommands = builder.match(/^[ \t]*Remove-Item[^\r\n]*/gm) ?? [];
  assert.equal(removeCommands.length, 1);
  assert.match(removeCommands[0], /Remove-Item -LiteralPath \$entry\.FullName -Force/);
  assert.doesNotMatch(builder, /Remove-Item[^\r\n]*(?:-Recurse|\*)/);
  assert.doesNotMatch(builder, /Test-Path -LiteralPath \$(?:destination|demoExecutable|demoPack)/);
});

test("builder rechecks parent and destinations immediately around each writer", async () => {
  const builder = await readFile("scripts/local-demo/Build-SimulationOSDemo.ps1", "utf8");
  const copy = powerShellFunction(builder, "Copy-BundleFileSafely").body;
  assertInOrder(copy, "Assert-ExactBundleDirectory", "Remove-ExactBundleEntry", "Assert-BundleEntryAbsent", "Copy-Item -LiteralPath");

  const functionNames = [
    "Resolve-RequiredFile",
    "Get-ExactBundleEntry",
    "Assert-ExactBundleDirectory",
    "Remove-ExactBundleEntry",
    "Assert-BundleEntryAbsent",
    "Copy-BundleFileSafely",
  ];
  const main = mainTail(builder, functionNames);
  const allowlist = main.match(/\$bundleFilenames\s*=\s*@\(([\s\S]*?)\)/);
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
  assert.match(main, /foreach \(\$filename in \$bundleFilenames\)[\s\S]*?Remove-ExactBundleEntry/);

  const exportIndex = main.indexOf('--export-release "Local Demo Windows Desktop"');
  const parentRecheck = main.lastIndexOf("Assert-ExactBundleDirectory", exportIndex);
  const executableCheck = main.lastIndexOf('Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName "SimulationOSLocalDemo.exe"', exportIndex);
  const packCheck = main.lastIndexOf('Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName "SimulationOSLocalDemo.pck"', exportIndex);
  assert.ok(parentRecheck >= 0 && parentRecheck < executableCheck && executableCheck < packCheck && packCheck < exportIndex);
  assert.equal((main.match(/Copy-BundleFileSafely/g) ?? []).length, 3);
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
