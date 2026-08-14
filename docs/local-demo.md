# Simulation OS local Windows demo

This owner demo is an unsigned Windows build of the Godot client backed by the repository's loopback-only, in-memory service. Run it from a trusted checkout; it is not a distributable release.

## Prerequisites

- Windows 10 or 11 on x86-64.
- Node.js exactly `22.13.0`, available as `node.exe` on `PATH`.
- Godot exactly `4.7.1.stable` for Windows, with the matching Windows export templates installed.
- A local checkout of this repository. Building and launching do not require cloud credentials or an internet connection.

## Build

From the repository root, either pass the Godot executable explicitly:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/local-demo/Build-SimulationOSDemo.ps1 -GodotPath "C:\path\to\Godot_v4.7.1-stable_win64_console.exe"
```

or set `GODOT_4_7_1` to that executable and omit `-GodotPath`:

```powershell
$env:GODOT_4_7_1 = "C:\path\to\Godot_v4.7.1-stable_win64_console.exe"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/local-demo/Build-SimulationOSDemo.ps1
```

The builder accepts only Godot `4.7.1.stable` and writes the bundle to `artifacts/local-demo/`. That directory is ignored by Git.
If Windows reports that script execution is disabled, use the commands above exactly: `-ExecutionPolicy Bypass` applies only to that PowerShell process and is the verified execution-policy recovery for this trusted local script.

## Launch

Double-click `artifacts\local-demo\Start-SimulationOSDemo.cmd`. Keep this checkout in place: the bundle starts the local service from the repository and then opens `SimulationOSLocalDemo.exe`.

The supported Navy JAG journey is to open the seeded Navy JAG Career campaign, inspect its role-safe workspace, prepare and confirm a message, start a call with the Supervisor, conduct and close the live scene, review the resulting interaction and follow-up, work with dependencies, and advance the campaign clock. Changes are authoritative only inside the running in-memory service.

Closing the Godot window stops the exact backend process started by the launcher. The next launch constructs a fresh service and restores the original version-0 Navy JAG seed. Closing the console window instead of the Godot window can interrupt cleanup, so close the Godot application normally.

## Troubleshooting

If startup reports that TCP port `8788` is occupied, close another running local-demo launcher or identify and stop the program that owns port `8788`, then launch again. The launcher never selects a fallback port.

Windows SmartScreen or antivirus software may warn because this executable is unsigned. Confirm that you built it from this trusted checkout before choosing the Windows option to run it. Code signing and distribution require a later release review.

This local demo does not deploy or connect to Sites, Cloudflare Access, D1, R2, staging, production, or an external AI provider. Closing the demo discards all campaign changes. Encrypted local saving is a later, separately reviewed phase.
