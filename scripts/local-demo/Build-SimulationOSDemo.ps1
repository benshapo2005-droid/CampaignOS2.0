[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$GodotPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Resolve-RequiredFile {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,

        [Parameter(Mandatory = $true)]
        [string]$Description
    )

    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "$Description was not found: $Path"
    }

    return (Resolve-Path -LiteralPath $Path).Path
}

if ([string]::IsNullOrWhiteSpace($GodotPath)) {
    $GodotPath = $env:GODOT_4_7_1
}
if ([string]::IsNullOrWhiteSpace($GodotPath)) {
    throw "Godot 4.7.1 is required. Pass -GodotPath or set GODOT_4_7_1."
}

$GodotPath = Resolve-RequiredFile -Path $GodotPath -Description "Godot executable"
$versionOutput = (& $GodotPath --version 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0) {
    throw "Godot version check failed with exit code $LASTEXITCODE."
}
if (-not $versionOutput.StartsWith("4.7.1.stable", [StringComparison]::Ordinal)) {
    throw "Godot 4.7.1.stable is required; found '$versionOutput'."
}

$repositoryRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\..")).Path
$godotProject = (Resolve-Path -LiteralPath (Join-Path $repositoryRoot "clients\godot")).Path
$artifactDirectory = [IO.Path]::GetFullPath((Join-Path $repositoryRoot "artifacts\local-demo"))
$expectedArtifactDirectory = [IO.Path]::GetFullPath("$repositoryRoot$([IO.Path]::DirectorySeparatorChar)artifacts$([IO.Path]::DirectorySeparatorChar)local-demo")
$repositoryPrefix = $repositoryRoot.TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar

if (-not $artifactDirectory.StartsWith($repositoryPrefix, [StringComparison]::OrdinalIgnoreCase) -or
    -not $artifactDirectory.Equals($expectedArtifactDirectory, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to create an artifact directory outside the repository: $artifactDirectory"
}

$artifactParent = Split-Path -Parent $artifactDirectory
foreach ($candidate in @($artifactParent, $artifactDirectory)) {
    if (Test-Path -LiteralPath $candidate) {
        $item = Get-Item -LiteralPath $candidate -Force
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Refusing to write through a reparse point: $candidate"
        }
    }
}

New-Item -ItemType Directory -Path $artifactDirectory -Force | Out-Null
$resolvedArtifactDirectory = (Resolve-Path -LiteralPath $artifactDirectory).Path
$artifactItem = Get-Item -LiteralPath $resolvedArtifactDirectory -Force
if (-not $resolvedArtifactDirectory.Equals($expectedArtifactDirectory, [StringComparison]::OrdinalIgnoreCase) -or
    ($artifactItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw "Refusing to write to an unexpected or redirected artifact directory: $resolvedArtifactDirectory"
}

$bundleFilenames = @(
    "SimulationOSLocalDemo.exe",
    "SimulationOSLocalDemo.pck",
    "Start-SimulationOSDemo.ps1",
    "Start-SimulationOSDemo.cmd",
    "local-demo.md"
)

foreach ($filename in $bundleFilenames) {
    $destination = Join-Path $resolvedArtifactDirectory $filename
    if (Test-Path -LiteralPath $destination) {
        Remove-Item -LiteralPath $destination -Force
    }
    if (Test-Path -LiteralPath $destination) {
        throw "Refusing to write because an old bundle entry could not be unlinked: $destination"
    }
}

$demoExecutable = Join-Path $resolvedArtifactDirectory "SimulationOSLocalDemo.exe"
$demoPack = Join-Path $resolvedArtifactDirectory "SimulationOSLocalDemo.pck"

& $GodotPath --headless --editor --quit-after 1 --path $godotProject
if ($LASTEXITCODE -ne 0) {
    throw "Godot project import failed with exit code $LASTEXITCODE."
}

& $GodotPath --headless --path $godotProject --export-release "Local Demo Windows Desktop" $demoExecutable
if ($LASTEXITCODE -ne 0) {
    throw "Godot local demo export failed with exit code $LASTEXITCODE."
}

foreach ($output in @($demoExecutable, $demoPack)) {
    if (-not (Test-Path -LiteralPath $output -PathType Leaf) -or (Get-Item -LiteralPath $output).Length -le 0) {
        throw "Godot export did not create a nonempty required file: $output"
    }
}

$launcherScript = Resolve-RequiredFile -Path (Join-Path $PSScriptRoot "Start-SimulationOSDemo.ps1") -Description "PowerShell launcher"
$launcherCommand = Resolve-RequiredFile -Path (Join-Path $PSScriptRoot "Start-SimulationOSDemo.cmd") -Description "command launcher"
$ownerGuide = Resolve-RequiredFile -Path (Join-Path $repositoryRoot "docs\local-demo.md") -Description "owner guide"

Copy-Item -LiteralPath $launcherScript -Destination (Join-Path $resolvedArtifactDirectory "Start-SimulationOSDemo.ps1")
Copy-Item -LiteralPath $launcherCommand -Destination (Join-Path $resolvedArtifactDirectory "Start-SimulationOSDemo.cmd")
Copy-Item -LiteralPath $ownerGuide -Destination (Join-Path $resolvedArtifactDirectory "local-demo.md")

Write-Host "Local demo bundle created at $resolvedArtifactDirectory"
