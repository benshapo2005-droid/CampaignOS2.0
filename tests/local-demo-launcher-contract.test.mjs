import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import test from "node:test";

function balancedBlockAt(source, openBrace, label) {
  let depth = 0;
  for (let index = openBrace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] !== "}") continue;
    depth -= 1;
    if (depth === 0) {
      return { body: source.slice(openBrace + 1, index), start: openBrace, end: index + 1 };
    }
  }
  assert.fail(`${label} has no balanced closing brace`);
}

function statementBlock(source, pattern, label) {
  const match = pattern.exec(source);
  assert.ok(match, `${label} must exist`);
  const openBrace = source.indexOf("{", match.index);
  assert.ok(openBrace >= 0, `${label} must open a block`);
  return balancedBlockAt(source, openBrace, label);
}

function powerShellFunction(source, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return statementBlock(source, new RegExp(`function\\s+${escapedName}\\s*\\{`, "i"), `PowerShell function ${name}`);
}

function finalFinallyBlock(source) {
  const matches = [...source.matchAll(/\bfinally\s*\{/gi)];
  assert.ok(matches.length > 0, "launcher finally block must exist");
  const match = matches.at(-1);
  return balancedBlockAt(source, source.indexOf("{", match.index), "launcher finally block");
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

function commandThrough(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `${label} must exist before ${endMarker}`);
  return source.slice(start, end);
}

function powerShellCode(source) {
  let code = "";
  let quote = null;
  let comment = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (comment) {
      if (character === "\n") {
        comment = false;
        code += character;
      } else {
        code += " ";
      }
      continue;
    }

    if (quote) {
      if (quote === '"' && character === "`") {
        code += " ";
        if (index + 1 < source.length) {
          index += 1;
          code += source[index] === "\n" ? "\n" : " ";
        }
        continue;
      }
      if (character === quote) {
        if (quote === "'" && source[index + 1] === "'") {
          code += "  ";
          index += 1;
          continue;
        }
        quote = null;
      }
      code += character === "\n" ? "\n" : " ";
      continue;
    }

    if (character === "#") {
      comment = true;
      code += " ";
    } else if (character === '"' || character === "'") {
      quote = character;
      code += " ";
    } else {
      code += character;
    }
  }

  return code;
}

function commandTokens(source, names) {
  const alternatives = names
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .sort((left, right) => right.length - left.length)
    .join("|");
  return [...powerShellCode(source).matchAll(new RegExp(`(?<![\\w-])(?:${alternatives})(?![\\w-])`, "gi"))]
    .map((match) => match[0].toLowerCase());
}

function callOperators(source) {
  return powerShellCode(source).match(/(?<![>&])&(?![>&])/g) ?? [];
}

function redirectionOperators(source) {
  return powerShellCode(source).match(/(?:\d+)?>{1,2}(?:&\d+)?/g) ?? [];
}

function analyzeLauncher(launcher) {
  const port = powerShellFunction(launcher, "Test-LoopbackPortOccupied").body;
  const health = powerShellFunction(launcher, "Wait-ForBackendHealth").body;
  const main = mainTail(launcher, ["Test-LoopbackPortOccupied", "Wait-ForBackendHealth"]);

  const nodeInvocation = main.search(/\$nodeVersion\s*=\s*\(\s*&\s+\$nodeCommand\.Source\s+-p "process\.versions\.node"/);
  const nodeBlock = statementBlock(main, /if \(\$nodeVersion -cne "22\.13\.0"\)\s*\{/, "exact Node validation");
  assert.ok(nodeInvocation >= 0 && nodeInvocation < nodeBlock.start);
  assert.match(nodeBlock.body, /throw "Node 22\.13\.0 is required/);
  assert.doesNotMatch(main, /\$nodeVersion\s*=\s*["']/);
  assert.doesNotMatch(main.slice(nodeInvocation, nodeBlock.end), /\$false/i);

  const portReturns = port.match(/\breturn\b/g) ?? [];
  assert.equal(portReturns.length, 1);
  assert.match(port, /return\s+Test-NetConnection -ComputerName "?127\.0\.0\.1"? -Port 8788 -InformationLevel Quiet/);
  assert.doesNotMatch(port, /\$false|return\s+(?:false|0)\b/i);
  const occupied = statementBlock(main, /if \(Test-LoopbackPortOccupied\)\s*\{/, "occupied-port guard");
  assert.match(occupied.body, /throw "TCP port 8788 is already occupied/);
  assert.ok(occupied.start < main.indexOf("$backend = Start-Process"));

  const deadline = health.indexOf("$deadlineMilliseconds = 15000");
  const loop = statementBlock(health, /while \(\$timer\.ElapsedMilliseconds -lt \$deadlineMilliseconds\)\s*\{/, "bounded health loop");
  assert.ok(deadline >= 0 && deadline < loop.start);
  assert.doesNotMatch(health.slice(0, loop.start), /\breturn\b/);
  const status = statementBlock(loop.body, /if \(\[int\]\$response\.StatusCode -eq 200\)\s*\{/, "HTTP 200 health success");
  assert.equal((health.match(/\breturn\b/g) ?? []).length, 1);
  assert.equal((status.body.match(/\breturn\b/g) ?? []).length, 1);
  assert.match(loop.body, /Start-Sleep -Milliseconds \$sleepMilliseconds/);
  const terminalHealthThrow = health.indexOf('throw "The local demo backend did not become healthy within 15 seconds."');
  assert.ok(terminalHealthThrow > loop.end);

  const backendStart = main.indexOf("$backend = Start-Process");
  const healthCall = main.indexOf("Wait-ForBackendHealth -BackendProcess $backend");
  const godotStart = main.indexOf("$godot = Start-Process");
  assert.ok(backendStart >= 0 && backendStart < healthCall && healthCall < godotStart);
  assert.deepEqual(commandTokens(launcher, ["Start-Process", "start", "saps"]), ["start-process", "start-process"]);
  assert.equal(callOperators(launcher).length, 1);
  const backendCommand = commandThrough(main, "$backend = Start-Process", "Wait-ForBackendHealth", "backend start");
  assert.match(backendCommand, /-FilePath \$nodeCommand\.Source/);
  assert.match(backendCommand, /-ArgumentList "--experimental-strip-types", "tools\/local-demo\/cli\.ts"/);
  assert.match(backendCommand, /-PassThru/);
  assert.match(backendCommand, /-WindowStyle Hidden/);

  const finallyBlock = finalFinallyBlock(launcher);
  const stopCommands = launcher.match(/^[ \t]*Stop-Process[^\r\n]*/gm) ?? [];
  assert.equal(stopCommands.length, 1);
  assert.match(stopCommands[0], /^\s*Stop-Process -Id \$backend\.Id -Force(?:\s|$)/);
  const stopIndex = launcher.indexOf(stopCommands[0].trim());
  assert.ok(stopIndex > finallyBlock.start && stopIndex < finallyBlock.end);
  assert.doesNotMatch(launcher, /Stop-Process[^\r\n]*-Name|\|\s*Stop-Process|Get-Process[^\r\n]*node|taskkill/i);

  const godotCommand = commandThrough(main, "$godot = Start-Process", "$godot.WaitForExit()", "Godot start");
  assert.match(godotCommand, /-FilePath \$demoExecutable/);
  assert.match(godotCommand, /-PassThru/);

  const backendExitCaptures = [...launcher.matchAll(/^\s*\$backendExitedBeforeClientShutdown\s*=\s*([^\r\n]+)$/gm)];
  assert.equal(backendExitCaptures.length, 1);
  assert.equal(backendExitCaptures[0][1].trim(), "$backend.HasExited");
  const backendFailure = statementBlock(main, /if \(\$backendExitedBeforeClientShutdown\)\s*\{/, "backend crash result");
  assert.match(backendFailure.body, /\[Console\]::Error\.WriteLine\("The local demo backend exited while the client was running\."\)/);
  assert.match(backendFailure.body, /\$exitCode\s*=\s*1/);
  assert.match(main.slice(backendFailure.end), /else\s*\{\s*\$exitCode\s*=\s*\$godot\.ExitCode\s*\}/);
  const exitAssignments = [...launcher.matchAll(/^\s*\$exitCode\s*=\s*([^\r\n]+)$/gm)];
  assert.deepEqual(exitAssignments.map((match) => match[1].trim()), ["1", "$godot.ExitCode"]);
  assertInOrder(main, "$godot = Start-Process", "$godot.WaitForExit()", "$backendExitedBeforeClientShutdown = $backend.HasExited", "if ($backendExitedBeforeClientShutdown)", "$exitCode = 1", "else", "$exitCode = $godot.ExitCode", "exit $exitCode");
  const exits = launcher.match(/^\s*exit\s+[^\r\n]+$/gm) ?? [];
  assert.deepEqual(exits.map((line) => line.trim()), ["exit $exitCode"]);
  assert.match(main, /exit \$exitCode\s*$/);
  assert.doesNotMatch(launcher, /wrangler|cloudflare|d1|r2|deploy|publish/i);
}

function analyzeBuilder(builder) {
  const exactEntry = powerShellFunction(builder, "Get-ExactBundleEntry").body;
  assert.match(exactEntry, /Get-ChildItem -LiteralPath \$BundleDir -Force/);
  assert.match(exactEntry, /Where-Object \{ \$_\.Name -ceq \$FileName \}/);
  assert.match(exactEntry, /if \(\$entries\.Count -gt 1\)[\s\S]*?throw/);
  assert.doesNotMatch(exactEntry, /Test-Path/);

  const parent = powerShellFunction(builder, "Assert-ExactBundleDirectory").body;
  assert.match(parent, /Resolve-Path -LiteralPath \$BundleDir/);
  assert.match(parent, /Equals\(\$ExpectedBundleDir, \[StringComparison\]::OrdinalIgnoreCase\)/);
  assert.match(parent, /Attributes -band \[IO\.FileAttributes\]::ReparsePoint/);

  const removeBlock = powerShellFunction(builder, "Remove-ExactBundleEntry");
  assertInOrder(removeBlock.body, "Get-ExactBundleEntry", "Remove-Item -LiteralPath $entry.FullName -Force", "Get-ExactBundleEntry", "throw");
  assert.doesNotMatch(removeBlock.body, /Test-Path|-Recurse|\*/);
  const removes = [...builder.matchAll(/^[ \t]*Remove-Item[^\r\n]*/gm)];
  assert.equal(removes.length, 1);
  assert.match(removes[0][0], /Remove-Item -LiteralPath \$entry\.FullName -Force/);
  assert.ok(removes[0].index > removeBlock.start && removes[0].index < removeBlock.end);

  const copyBlock = powerShellFunction(builder, "Copy-BundleFileSafely");
  assertInOrder(copyBlock.body, "Assert-ExactBundleDirectory", "Remove-ExactBundleEntry", "Assert-BundleEntryAbsent", "Copy-Item -LiteralPath");
  const copies = [...builder.matchAll(/\bCopy-Item\b/g)];
  assert.equal(copies.length, 1);
  assert.ok(copies[0].index > copyBlock.start && copies[0].index < copyBlock.end);

  const functionNames = ["Resolve-RequiredFile", "Get-ExactBundleEntry", "Assert-ExactBundleDirectory", "Remove-ExactBundleEntry", "Assert-BundleEntryAbsent", "Copy-BundleFileSafely"];
  const main = mainTail(builder, functionNames);
  assert.doesNotMatch(main, /\bCopy-Item\b|\bRemove-Item\b/);
  const allowlist = main.match(/\$bundleFilenames\s*=\s*@\(([\s\S]*?)\)/);
  assert.ok(allowlist);
  assert.deepEqual([...allowlist[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]), ["SimulationOSLocalDemo.exe", "SimulationOSLocalDemo.pck", "Start-SimulationOSDemo.ps1", "Start-SimulationOSDemo.cmd", "local-demo.md"]);
  const exportLine = '& $GodotPath --headless --path $godotProject --export-release "Local Demo Windows Desktop" $demoExecutable';
  const exportIndex = main.indexOf(exportLine);
  assert.ok(exportIndex >= 0);
  const priorLines = main.slice(0, exportIndex).split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(-3);
  assert.deepEqual(priorLines, [
    "$resolvedArtifactDirectory = Assert-ExactBundleDirectory -BundleDir $artifactDirectory -ExpectedBundleDir $expectedArtifactDirectory",
    'Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName "SimulationOSLocalDemo.exe"',
    'Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName "SimulationOSLocalDemo.pck"',
  ]);
  assert.doesNotMatch(builder, /Test-Path -LiteralPath \$(?:destination|demoExecutable|demoPack)/);
  assert.deepEqual(commandTokens(builder, ["Copy-Item", "copy", "cp", "cpi"]), ["copy-item"]);
  assert.deepEqual(commandTokens(builder, ["Remove-Item", "del", "erase", "rd", "ri", "rm", "rmdir"]), ["remove-item"]);
  assert.deepEqual(commandTokens(builder, ["Add-Content", "Clear-Content", "Move-Item", "Out-File", "Rename-Item", "Set-Content", "Tee-Object", "ac", "clc", "mi", "move", "mv", "ren", "rni", "sc"]), []);
  assert.deepEqual(commandTokens(builder, ["New-Item", "ni"]), ["new-item", "new-item"]);
  assert.equal(callOperators(builder).length, 3);
  assert.deepEqual(redirectionOperators(builder), ["2>&1"]);
  assert.doesNotMatch(powerShellCode(builder), /::\s*(?:Copy|Delete|Move|Write(?:AllBytes|AllLines|AllText|Bytes|Line|Text)?)\s*\(/i);
}

function changed(source, before, after) {
  assert.ok(source.includes(before), `mutation target must exist: ${before}`);
  return source.replace(before, after);
}

const launcher = await readFile("scripts/local-demo/Start-SimulationOSDemo.ps1", "utf8");
const builder = await readFile("scripts/local-demo/Build-SimulationOSDemo.ps1", "utf8");

test("launcher control-flow contract passes", () => analyzeLauncher(launcher));

const launcherMutants = [
  ["literal Node version", '$nodeVersion = (& $nodeCommand.Source -p "process.versions.node" 2>&1 | Out-String).Trim()', '$nodeVersion = "22.13.0"'],
  ["disabled Node guard", 'if ($nodeVersion -cne "22.13.0")', "if ($false)"],
  ["literal false port probe", 'return Test-NetConnection -ComputerName "127.0.0.1" -Port 8788 -InformationLevel Quiet -WarningAction SilentlyContinue', "return $false"],
  ["second port return", 'return Test-NetConnection -ComputerName "127.0.0.1" -Port 8788 -InformationLevel Quiet -WarningAction SilentlyContinue', 'return Test-NetConnection -ComputerName "127.0.0.1" -Port 8788 -InformationLevel Quiet -WarningAction SilentlyContinue\n    return $true'],
  ["health return before loop", "    while ($timer.ElapsedMilliseconds -lt $deadlineMilliseconds)", "    return\n    while ($timer.ElapsedMilliseconds -lt $deadlineMilliseconds)"],
  ["health success outside status guard", 'if ([int]$response.StatusCode -eq 200) {\n                    return\n                }', "return"],
  ["unbounded health deadline", "$deadlineMilliseconds = 15000", "$deadlineMilliseconds = 60000"],
  ["missing health sleep", "Start-Sleep -Milliseconds $sleepMilliseconds", "Write-Host waiting"],
  ["missing health terminal throw", 'throw "The local demo backend did not become healthy within 15 seconds."', "Write-Host unhealthy"],
  ["missing backend arguments", '-ArgumentList "--experimental-strip-types", "tools/local-demo/cli.ts"', '-ArgumentList "tools/local-demo/cli.ts"'],
  ["visible backend", "-WindowStyle Hidden", "-WindowStyle Normal"],
  ["extra process start", "exit $exitCode", '$extra = Start-Process -FilePath "cmd.exe"\nexit $exitCode'],
  ["unassigned extra process start", "exit $exitCode", 'Start-Process -FilePath "calc.exe"\nexit $exitCode'],
  ["process-start alias", "exit $exitCode", 'saps -FilePath "calc.exe"\nexit $exitCode'],
  ["quoted process command", "exit $exitCode", '& "Start-Process" -FilePath "calc.exe"\nexit $exitCode'],
  ["name-based cleanup", "Stop-Process -Id $backend.Id -Force", 'Stop-Process -Name "node" -Force'],
  ["pipeline cleanup", "Stop-Process -Id $backend.Id -Force", 'Get-Process node | Stop-Process -Force'],
  ["disabled backend crash capture", "$backendExitedBeforeClientShutdown = $backend.HasExited", "$backendExitedBeforeClientShutdown = $false"],
  ["disabled backend crash branch", "if ($backendExitedBeforeClientShutdown)", "if ($false)"],
  ["successful backend crash exit", "$exitCode = 1", "$exitCode = 0"],
  ["wrong Godot exit assignment", "$exitCode = $godot.ExitCode", "$exitCode = 0"],
  ["extra exit assignment", "$exitCode = $godot.ExitCode", '$exitCode = $godot.ExitCode\n        $exitCode = 0'],
  ["Godot does not pass through", '$godot = Start-Process -FilePath $demoExecutable `\n        -WorkingDirectory (Split-Path -Parent $demoExecutable) `\n        -PassThru', '$godot = Start-Process -FilePath $demoExecutable `\n        -WorkingDirectory (Split-Path -Parent $demoExecutable)'],
  ["literal terminal exit", "exit $exitCode", "exit 0"],
];

for (const [name, before, after] of launcherMutants) {
  test(`launcher analyzer rejects ${name} mutant`, () => {
    assert.throws(() => analyzeLauncher(changed(launcher, before, after)));
  });
}

test("builder writer-boundary contract passes", () => analyzeBuilder(builder));

const builderMutants = [
  ["direct main copy", 'Write-Host "Local demo bundle created', 'Copy-Item -LiteralPath $ownerGuide -Destination $artifactDirectory\nWrite-Host "Local demo bundle created'],
  ["copy alias writer", 'Write-Host "Local demo bundle created', 'cp $ownerGuide $artifactDirectory\nWrite-Host "Local demo bundle created'],
  ["quoted copy command", 'Write-Host "Local demo bundle created', '& "cp" $ownerGuide $artifactDirectory\nWrite-Host "Local demo bundle created'],
  ["alternate file writer", 'Write-Host "Local demo bundle created', 'Set-Content -LiteralPath (Join-Path $artifactDirectory "shadow.txt") -Value "shadow"\nWrite-Host "Local demo bundle created'],
  ["redirection writer", 'Write-Host "Local demo bundle created', '"shadow" > (Join-Path $artifactDirectory "shadow.txt")\nWrite-Host "Local demo bundle created'],
  ["second copy helper writer", "Copy-Item -LiteralPath $Source -Destination $destination", 'Copy-Item -LiteralPath $Source -Destination $destination\n    Copy-Item -LiteralPath $Source -Destination $destination'],
  ["copy before absence proof", "Assert-BundleEntryAbsent -BundleDir $validatedBundleDir -FileName $FileName\n    $destination", "Copy-Item -LiteralPath $Source -Destination $destination\n    Assert-BundleEntryAbsent -BundleDir $validatedBundleDir -FileName $FileName\n    $destination"],
  ["recursive removal", "Remove-Item -LiteralPath $entry.FullName -Force", "Remove-Item -LiteralPath $entry.FullName -Force -Recurse"],
  ["wildcard removal", "Remove-Item -LiteralPath $entry.FullName -Force", 'Remove-Item -Path "$BundleDir\\*" -Force'],
  ["removal alias", 'Write-Host "Local demo bundle created', 'rm (Join-Path $artifactDirectory "SimulationOSLocalDemo.exe")\nWrite-Host "Local demo bundle created'],
  ["missing export absence guard", 'Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName "SimulationOSLocalDemo.pck"\n& $GodotPath --headless --path', "& $GodotPath --headless --path"],
  ["interposed export statement", 'Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName "SimulationOSLocalDemo.pck"\n& $GodotPath --headless --path', 'Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName "SimulationOSLocalDemo.pck"\nWrite-Host unsafe\n& $GodotPath --headless --path'],
];

for (const [name, before, after] of builderMutants) {
  test(`builder analyzer rejects ${name} mutant`, () => {
    assert.throws(() => analyzeBuilder(changed(builder, before, after)));
  });
}

test("Windows command wrapper is exact and bypasses execution policy", async () => {
  const wrapper = await readFile("scripts/local-demo/Start-SimulationOSDemo.cmd", "utf8");
  assert.equal(wrapper.replaceAll("\r\n", "\n"), "@echo off\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File \"%~dp0Start-SimulationOSDemo.ps1\"\nexit /b %ERRORLEVEL%\n");
});

test("owner commands and artifact ignore boundary remain explicit", async () => {
  const [guide, ignore] = await Promise.all([readFile("docs/local-demo.md", "utf8"), readFile(".gitignore", "utf8")]);
  assert.equal(guide.match(/powershell -NoProfile -ExecutionPolicy Bypass -File scripts\/local-demo\/Build-SimulationOSDemo\.ps1/g)?.length, 2);
  assert.match(ignore, /^\/artifacts\/local-demo\/$/m);
});

test("launcher returns nonzero when the healthy backend crashes before a zero-exit client closes", {
  skip: process.platform !== "win32" || process.versions.node !== "22.13.0",
  timeout: 15_000,
}, async (context) => {
  const repositoryRoot = await mkdtemp(join(tmpdir(), "simulation-os-launcher-crash-"));
  context.after(async () => rm(repositoryRoot, { recursive: true, force: true }));

  const scriptsDirectory = join(repositoryRoot, "scripts", "local-demo");
  const toolsDirectory = join(repositoryRoot, "tools", "local-demo");
  const artifactDirectory = join(repositoryRoot, "artifacts", "local-demo");
  await Promise.all([
    mkdir(scriptsDirectory, { recursive: true }),
    mkdir(toolsDirectory, { recursive: true }),
    mkdir(artifactDirectory, { recursive: true }),
  ]);

  const copiedLauncher = join(scriptsDirectory, "Start-SimulationOSDemo.ps1");
  await copyFile("scripts/local-demo/Start-SimulationOSDemo.ps1", copiedLauncher);
  await writeFile(join(toolsDirectory, "cli.ts"), `
import { createServer } from "node:http";
const server = createServer((request, response) => {
  if (request.url !== "/healthz") {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "content-type": "application/json" });
  response.end("{}");
  setTimeout(() => process.exit(23), 250);
});
server.listen(8788, "127.0.0.1");
`, "utf8");

  const clientSource = join(repositoryRoot, "client.cs");
  const clientExecutable = join(artifactDirectory, "SimulationOSLocalDemo.exe");
  const compilerScript = join(repositoryRoot, "compile-client.ps1");
  await writeFile(clientSource, `
using System.Threading;
public static class Program {
    public static int Main() {
        Thread.Sleep(1500);
        return 0;
    }
}
`, "utf8");
  await writeFile(compilerScript, "param([string]$Source, [string]$Output)\nAdd-Type -Path $Source -OutputAssembly $Output -OutputType ConsoleApplication\n", "utf8");
  const compiled = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", compilerScript, clientSource, clientExecutable], {
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(compiled.status, 0, compiled.stderr || compiled.stdout);

  const launched = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", copiedLauncher], {
    cwd: repositoryRoot,
    encoding: "utf8",
    env: { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}` },
    timeout: 10_000,
  });
  assert.notEqual(launched.status, 0, `launcher stdout:\n${launched.stdout}`);
  assert.match(launched.stderr, /The local demo backend exited while the client was running\./);
});
