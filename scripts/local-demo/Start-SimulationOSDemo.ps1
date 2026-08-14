Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Test-LoopbackPortOccupied {
    return Test-NetConnection -ComputerName "127.0.0.1" -Port 8788 -InformationLevel Quiet -WarningAction SilentlyContinue
}

function Wait-ForBackendHealth {
    param(
        [Parameter(Mandatory = $true)]
        [Diagnostics.Process]$BackendProcess
    )

    $healthUri = "http://127.0.0.1:8788/healthz"
    $deadlineMilliseconds = 15000
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.ElapsedMilliseconds -lt $deadlineMilliseconds) {
        if ($BackendProcess.HasExited) {
            throw "The local demo backend exited before it became healthy."
        }

        $remainingMilliseconds = $deadlineMilliseconds - [int]$timer.ElapsedMilliseconds
        $requestTimeout = [Math]::Max(1, [Math]::Min(1000, $remainingMilliseconds))
        $request = [Net.HttpWebRequest]::CreateHttp($healthUri)
        $request.Method = "GET"
        $request.Proxy = $null
        $request.Timeout = $requestTimeout
        $request.ReadWriteTimeout = $requestTimeout

        try {
            $response = $request.GetResponse()
            try {
                if ([int]$response.StatusCode -eq 200) {
                    return
                }
            }
            finally {
                $response.Dispose()
            }
        }
        catch {
            # The backend may still be starting. Retry only within the fixed deadline.
        }

        $sleepMilliseconds = [Math]::Min(200, $deadlineMilliseconds - [int]$timer.ElapsedMilliseconds)
        if ($sleepMilliseconds -gt 0) {
            Start-Sleep -Milliseconds $sleepMilliseconds
        }
    }

    throw "The local demo backend did not become healthy within 15 seconds."
}

$backend = $null

try {
    $repositoryRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\..")).Path
    $nodeCommand = Get-Command "node.exe" -CommandType Application -ErrorAction Stop
    $nodeVersion = (& $nodeCommand.Source -p "process.versions.node" 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) {
        throw "Node version check failed with exit code $LASTEXITCODE."
    }
    if ($nodeVersion -cne "22.13.0") {
        throw "Node 22.13.0 is required; found '$nodeVersion'."
    }

    $demoExecutable = Join-Path $repositoryRoot "artifacts\local-demo\SimulationOSLocalDemo.exe"
    if (-not (Test-Path -LiteralPath $demoExecutable -PathType Leaf)) {
        throw "The local demo executable is missing. Run scripts\local-demo\Build-SimulationOSDemo.ps1 first."
    }

    if (Test-LoopbackPortOccupied) {
        throw "TCP port 8788 is already occupied. Stop the process using it and try again."
    }

    $backend = Start-Process -FilePath $nodeCommand.Source `
        -ArgumentList "--experimental-strip-types", "tools/local-demo/cli.ts" `
        -WorkingDirectory $repositoryRoot `
        -PassThru `
        -WindowStyle Hidden

    Wait-ForBackendHealth -BackendProcess $backend

    $godot = Start-Process -FilePath $demoExecutable `
        -WorkingDirectory (Split-Path -Parent $demoExecutable) `
        -PassThru
    $godot.WaitForExit()
    $backendExitedBeforeClientShutdown = $backend.HasExited
    $godot.Refresh()
    if ($backendExitedBeforeClientShutdown) {
        [Console]::Error.WriteLine("The local demo backend exited while the client was running.")
        $exitCode = 1
    }
    else {
        $exitCode = $godot.ExitCode
    }
}
finally {
    if ($null -ne $backend) {
        try {
            if (-not $backend.HasExited) {
                Stop-Process -Id $backend.Id -Force -ErrorAction Stop
                Wait-Process -Id $backend.Id -Timeout 5 -ErrorAction SilentlyContinue
            }
        }
        catch {
            [Console]::Error.WriteLine("The local demo backend process $($backend.Id) could not be stopped: $($_.Exception.Message)")
            throw
        }
    }
}

exit $exitCode
