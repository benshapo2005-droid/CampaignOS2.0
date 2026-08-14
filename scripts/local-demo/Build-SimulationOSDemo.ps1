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

function Get-ExactBundleEntry {
    param(
        [Parameter(Mandatory = $true)]
        [string]$BundleDir,

        [Parameter(Mandatory = $true)]
        [string]$FileName
    )

    $children = @(Get-ChildItem -LiteralPath $BundleDir -Force)
    $entries = @($children | Where-Object { $_.Name -ceq $FileName })
    $caseCollisions = @($children | Where-Object { $_.Name -ieq $FileName -and $_.Name -cne $FileName })
    if ($caseCollisions.Count -gt 0) {
        throw "Refusing an entry whose casing collides with '$FileName' in $BundleDir."
    }
    if ($entries.Count -gt 1) {
        throw "Multiple exact entries named '$FileName' exist in $BundleDir."
    }
    if ($entries.Count -eq 1) {
        return $entries[0]
    }
    return $null
}

function Assert-ExactBundleDirectory {
    param(
        [Parameter(Mandatory = $true)]
        [string]$BundleDir,

        [Parameter(Mandatory = $true)]
        [string]$ExpectedBundleDir
    )

    $resolvedBundleDir = (Resolve-Path -LiteralPath $BundleDir).Path
    $bundleItem = Get-Item -LiteralPath $resolvedBundleDir -Force
    if (-not $resolvedBundleDir.Equals($ExpectedBundleDir, [StringComparison]::OrdinalIgnoreCase) -or
        -not $bundleItem.PSIsContainer -or
        ($bundleItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Refusing to write to an unexpected or redirected bundle directory: $resolvedBundleDir"
    }
    return $resolvedBundleDir
}

function Remove-ExactBundleEntry {
    param(
        [Parameter(Mandatory = $true)]
        [string]$BundleDir,

        [Parameter(Mandatory = $true)]
        [string]$FileName
    )

    $entry = Get-ExactBundleEntry -BundleDir $BundleDir -FileName $FileName
    if ($null -ne $entry) {
        Remove-Item -LiteralPath $entry.FullName -Force
    }

    $remainingEntry = Get-ExactBundleEntry -BundleDir $BundleDir -FileName $FileName
    if ($null -ne $remainingEntry) {
        throw "Refusing to write because an old bundle entry could not be unlinked: $($remainingEntry.FullName)"
    }
}

function Assert-BundleEntryAbsent {
    param(
        [Parameter(Mandatory = $true)]
        [string]$BundleDir,

        [Parameter(Mandatory = $true)]
        [string]$FileName
    )

    $entry = Get-ExactBundleEntry -BundleDir $BundleDir -FileName $FileName
    if ($null -ne $entry) {
        throw "Refusing to write through an existing bundle entry: $($entry.FullName)"
    }
}

function Copy-BundleFileSafely {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Source,

        [Parameter(Mandatory = $true)]
        [string]$BundleDir,

        [Parameter(Mandatory = $true)]
        [string]$ExpectedBundleDir,

        [Parameter(Mandatory = $true)]
        [string]$FileName
    )

    $validatedBundleDir = Assert-ExactBundleDirectory -BundleDir $BundleDir -ExpectedBundleDir $ExpectedBundleDir
    Remove-ExactBundleEntry -BundleDir $validatedBundleDir -FileName $FileName
    Assert-BundleEntryAbsent -BundleDir $validatedBundleDir -FileName $FileName
    $destination = Join-Path $validatedBundleDir $FileName
    Copy-Item -LiteralPath $Source -Destination $destination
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
$artifactParentEntry = Get-ExactBundleEntry -BundleDir $repositoryRoot -FileName "artifacts"
if ($null -eq $artifactParentEntry) {
    New-Item -ItemType Directory -Path $artifactParent | Out-Null
}
elseif (-not $artifactParentEntry.PSIsContainer -or
    ($artifactParentEntry.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw "Refusing to use an unexpected or redirected artifact parent: $($artifactParentEntry.FullName)"
}

$resolvedArtifactParent = (Resolve-Path -LiteralPath $artifactParent).Path
if (-not $resolvedArtifactParent.Equals($artifactParent, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to use an artifact parent outside the repository: $resolvedArtifactParent"
}

$bundleDirectoryEntry = Get-ExactBundleEntry -BundleDir $resolvedArtifactParent -FileName "local-demo"
if ($null -eq $bundleDirectoryEntry) {
    New-Item -ItemType Directory -Path $artifactDirectory | Out-Null
}
elseif (-not $bundleDirectoryEntry.PSIsContainer -or
    ($bundleDirectoryEntry.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw "Refusing to use an unexpected or redirected bundle directory: $($bundleDirectoryEntry.FullName)"
}

$resolvedArtifactDirectory = Assert-ExactBundleDirectory -BundleDir $artifactDirectory -ExpectedBundleDir $expectedArtifactDirectory

$bundleFilenames = @(
    "SimulationOSLocalDemo.exe",
    "SimulationOSLocalDemo.pck",
    "Start-SimulationOSDemo.ps1",
    "Start-SimulationOSDemo.cmd",
    "local-demo.md"
)

foreach ($filename in $bundleFilenames) {
    Remove-ExactBundleEntry -BundleDir $resolvedArtifactDirectory -FileName $filename
    Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName $filename
}

$demoExecutable = Join-Path $resolvedArtifactDirectory "SimulationOSLocalDemo.exe"

& $GodotPath --headless --editor --quit-after 1 --path $godotProject
if ($LASTEXITCODE -ne 0) {
    throw "Godot project import failed with exit code $LASTEXITCODE."
}

$resolvedArtifactDirectory = Assert-ExactBundleDirectory -BundleDir $artifactDirectory -ExpectedBundleDir $expectedArtifactDirectory
Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName "SimulationOSLocalDemo.exe"
Assert-BundleEntryAbsent -BundleDir $resolvedArtifactDirectory -FileName "SimulationOSLocalDemo.pck"
& $GodotPath --headless --path $godotProject --export-release "Local Demo Windows Desktop" $demoExecutable
if ($LASTEXITCODE -ne 0) {
    throw "Godot local demo export failed with exit code $LASTEXITCODE."
}

foreach ($filename in @("SimulationOSLocalDemo.exe", "SimulationOSLocalDemo.pck")) {
    $output = Get-ExactBundleEntry -BundleDir $resolvedArtifactDirectory -FileName $filename
    if ($null -eq $output -or $output.PSIsContainer -or $output.Length -le 0) {
        throw "Godot export did not create a nonempty required file: $filename"
    }
}

$launcherScript = Resolve-RequiredFile -Path (Join-Path $PSScriptRoot "Start-SimulationOSDemo.ps1") -Description "PowerShell launcher"
$launcherCommand = Resolve-RequiredFile -Path (Join-Path $PSScriptRoot "Start-SimulationOSDemo.cmd") -Description "command launcher"
$ownerGuide = Resolve-RequiredFile -Path (Join-Path $repositoryRoot "docs\local-demo.md") -Description "owner guide"

Copy-BundleFileSafely -Source $launcherScript -BundleDir $artifactDirectory -ExpectedBundleDir $expectedArtifactDirectory -FileName "Start-SimulationOSDemo.ps1"
Copy-BundleFileSafely -Source $launcherCommand -BundleDir $artifactDirectory -ExpectedBundleDir $expectedArtifactDirectory -FileName "Start-SimulationOSDemo.cmd"
Copy-BundleFileSafely -Source $ownerGuide -BundleDir $artifactDirectory -ExpectedBundleDir $expectedArtifactDirectory -FileName "local-demo.md"

Write-Host "Local demo bundle created at $resolvedArtifactDirectory"
