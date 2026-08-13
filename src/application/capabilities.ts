import type { AuthenticatedActor } from "../adapters/authentication.ts";
import type { FileStorageHealth } from "../adapters/file-storage.ts";
import type { PersistenceHealth } from "../adapters/persistence-types.ts";
import type { CapabilityReport, HiddenStateBoundaryReport } from "../projections/types.ts";

export function buildCapabilityReport(
  actor: AuthenticatedActor,
  persistence: PersistenceHealth,
  files: FileStorageHealth,
  checkedAt = new Date().toISOString(),
): CapabilityReport {
  const hasStablePlatformId = Boolean(actor.platformAccountId);
  return {
    persistence: { adapter: "Cloudflare D1", durable: true, level: persistence.ok ? "active" : "unavailable", status: persistence.ok ? "read-only health check passed" : persistence.code, checkedAt },
    fileStorage: { adapter: "Cloudflare R2", durable: true, level: files.ok ? "active" : "unavailable", status: files.ok ? "read-only health check passed" : files.code, checkedAt },
    authentication: { adapter: "Sites access policy + stable internal owner aliases", level: actor.source === "local_preview" ? "degraded" : hasStablePlatformId ? "active" : "degraded", status: actor.source === "local_preview" ? "local preview identity is isolated" : hasStablePlatformId ? "immutable platform account evidence available" : "verified email alias available", limitation: hasStablePlatformId ? null : "A future email change cannot be linked automatically until Sites supplies an immutable account ID or another alias is administratively verified.", checkedAt },
    scheduler: { adapter: "Durable queue + catch-up", level: "degraded", backgroundWorkers: false, status: "catch-up on campaign open and time advance", checkedAt },
    ai: { adapter: "Central AI orchestrator", provider: "deterministic_phase_1", level: "degraded", roles: ["directorModel", "sceneModel", "assistModel", "classifierModel"], nativeModelRuntime: false, status: "mocked; proposal boundary enforced", checkedAt },
  };
}

export function hiddenStateBoundary(): HiddenStateBoundaryReport {
  return {
    storage: "Separate campaign_secrets table in server-side D1",
    includedInPlayerAPI: false,
    includedInExport: false,
    browserSecurityClaim: "Protected by the server route and campaign ownership check.",
  };
}
