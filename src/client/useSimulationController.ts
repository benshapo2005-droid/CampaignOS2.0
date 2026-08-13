"use client";

import { useCallback, useState } from "react";
import type { AIProposal, AIRole } from "../ai/types.ts";
import { ApiError, apiGet, apiPost } from "./api.ts";
import type { CampaignSummary, Capabilities, DeveloperSnapshot, PlayerCampaignProjection } from "./types.ts";

export type AppStatus =
  | { kind: "loading"; message: string }
  | { kind: "ready" }
  | { kind: "recoverable_error"; code: string; message: string; retry: "bootstrap" | "campaign" | "ai" | "none" }
  | { kind: "conflict"; message: string; draftPreserved: true };

type CommitInput = {
  campaignId: string;
  actionId: string;
  expectedVersion: number;
  idempotencyKey: string;
  confirmed?: boolean;
  payload: Record<string, unknown>;
};

type CommitResult = { campaign: PlayerCampaignProjection; replayed: boolean };

export function useSimulationController() {
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [campaign, setCampaign] = useState<PlayerCampaignProjection | null>(null);
  const [developerSnapshot, setDeveloperSnapshot] = useState<DeveloperSnapshot | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities>({});
  const [status, setStatus] = useState<AppStatus>({ kind: "loading", message: "Opening the operating environment" });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshIndex = useCallback(async (showLoading = true) => {
    if (showLoading) setStatus({ kind: "loading", message: "Opening the operating environment" });
    try {
      const data = await apiGet<{ campaigns: CampaignSummary[]; capabilities: Capabilities }>("/api/simulation");
      setCampaigns(data.campaigns);
      setCapabilities(data.capabilities);
      if (showLoading) setStatus({ kind: "ready" });
      return true;
    } catch (error) {
      setStatus(statusFromError(error, "bootstrap"));
      return false;
    }
  }, []);

  const openCampaign = useCallback(async (campaignId: string) => {
    setStatus({ kind: "loading", message: "Opening saved simulation" });
    try {
      const data = await apiGet<{ campaign: PlayerCampaignProjection }>(
        `/api/simulation?campaignId=${encodeURIComponent(campaignId)}`,
      );
      setCampaign(data.campaign);
      setDeveloperSnapshot(null);
      setStatus({ kind: "ready" });
      return data.campaign;
    } catch (error) {
      setStatus(statusFromError(error, "campaign"));
      return null;
    }
  }, []);

  const openDeveloperMode = useCallback(async (campaignId: string) => {
    setStatus({ kind: "loading", message: "Loading campaign diagnostics" });
    try {
      const [player, diagnostics] = await Promise.all([
        apiGet<{ campaign: PlayerCampaignProjection }>(`/api/simulation?campaignId=${encodeURIComponent(campaignId)}`),
        apiPost<{ developerSnapshot: DeveloperSnapshot }>({ operation: "developerSnapshot", campaignId }),
      ]);
      setCampaign(player.campaign);
      setDeveloperSnapshot(diagnostics.developerSnapshot);
      setStatus({ kind: "ready" });
      return { campaign: player.campaign, developerSnapshot: diagnostics.developerSnapshot };
    } catch (error) {
      setStatus(statusFromError(error, "campaign"));
      return null;
    }
  }, []);

  const createSimulation = useCallback(async (input: Record<string, unknown>) => {
    setSaving(true);
    setStatus({ kind: "ready" });
    try {
      const data = await apiPost<{ campaign: PlayerCampaignProjection }>({ operation: "create", input });
      setCampaign(data.campaign);
      setDeveloperSnapshot(null);
      setNotice("Simulation created and saved");
      await refreshIndex(false);
      return data.campaign;
    } catch (error) {
      setStatus(statusFromError(error, "none"));
      return null;
    } finally {
      setSaving(false);
    }
  }, [refreshIndex]);

  const commit = useCallback(async (input: CommitInput): Promise<CommitResult | null> => {
    setSaving(true);
    setStatus({ kind: "ready" });
    try {
      const data = await apiPost<CommitResult>({
        operation: "commit",
        campaignId: input.campaignId,
        request: {
          actionId: input.actionId,
          expectedVersion: input.expectedVersion,
          idempotencyKey: input.idempotencyKey,
          confirmed: input.confirmed === true,
          payload: input.payload,
        },
      });
      setCampaign(data.campaign);
      setNotice(data.replayed ? "Safe retry returned the original result" : "Action committed and propagated");
      await refreshIndex(false);
      return data;
    } catch (error) {
      if (error instanceof ApiError && error.code === "STATE_CONFLICT") {
        try {
          const latest = await apiGet<{ campaign: PlayerCampaignProjection }>(
            `/api/simulation?campaignId=${encodeURIComponent(input.campaignId)}`,
          );
          setCampaign(latest.campaign);
          setStatus({ kind: "conflict", message: "The world changed. Review the preserved preparation against the latest state.", draftPreserved: true });
        } catch (reloadError) {
          setStatus(statusFromError(reloadError, "campaign"));
        }
        return null;
      }
      setStatus(statusFromError(error, "none"));
      return null;
    } finally {
      setSaving(false);
    }
  }, [refreshIndex]);

  const advanceTime = useCallback(async (minutes: number) => {
    if (!campaign) return null;
    setSaving(true);
    setStatus({ kind: "ready" });
    try {
      const data = await apiPost<{ campaign: PlayerCampaignProjection }>({
        operation: "advance",
        campaignId: campaign.campaignId,
        expectedVersion: campaign.stateVersion,
        minutes,
        idempotencyKey: `advance-${crypto.randomUUID()}`,
      });
      setCampaign(data.campaign);
      setNotice("Simulation time advanced; due events evaluated");
      return data.campaign;
    } catch (error) {
      setStatus(statusFromError(error, "campaign"));
      return null;
    } finally {
      setSaving(false);
    }
  }, [campaign]);

  const requestAI = useCallback(async (role: AIRole, task: string, context: Record<string, unknown> = {}) => {
    if (!campaign || !task.trim()) return null;
    setSaving(true);
    try {
      const data = await apiPost<{ proposal: AIProposal }>({ operation: "ai", campaignId: campaign.campaignId, role, task, context });
      return data.proposal;
    } catch (error) {
      setStatus(statusFromError(error, "ai"));
      return null;
    } finally {
      setSaving(false);
    }
  }, [campaign]);

  const exportSerialized = useCallback(async () => {
    if (!campaign) return null;
    try {
      const data = await apiPost<{ serialized: string }>({ operation: "export", campaignId: campaign.campaignId });
      return data.serialized;
    } catch (error) {
      setStatus(statusFromError(error, "campaign"));
      return null;
    }
  }, [campaign]);

  const importSerialized = useCallback(async (serialized: string) => {
    setSaving(true);
    setStatus({ kind: "ready" });
    try {
      const data = await apiPost<{ campaign: PlayerCampaignProjection }>({ operation: "import", serialized });
      setCampaign(data.campaign);
      setDeveloperSnapshot(null);
      setNotice("Campaign imported and saved as a new campaign");
      await refreshIndex(false);
      return data.campaign;
    } catch (error) {
      setStatus(statusFromError(error, "none"));
      return null;
    } finally {
      setSaving(false);
    }
  }, [refreshIndex]);

  const closeCampaign = useCallback(() => {
    setCampaign(null);
    setDeveloperSnapshot(null);
    setStatus({ kind: "ready" });
  }, []);

  const clearStatus = useCallback(() => setStatus({ kind: "ready" }), []);
  const clearNotice = useCallback(() => setNotice(null), []);
  const announce = useCallback((message: string) => setNotice(message), []);

  return {
    campaigns,
    campaign,
    developerSnapshot,
    capabilities,
    status,
    loading: status.kind === "loading",
    saving,
    notice,
    refreshIndex,
    openCampaign,
    openDeveloperMode,
    createSimulation,
    commit,
    advanceTime,
    requestAI,
    exportSerialized,
    importSerialized,
    closeCampaign,
    clearStatus,
    clearNotice,
    announce,
  };
}

function statusFromError(error: unknown, retry: Extract<AppStatus, { kind: "recoverable_error" }>["retry"]): AppStatus {
  if (error instanceof ApiError) {
    if (error.code === "STORAGE_UNAVAILABLE") {
      return { kind: "recoverable_error", code: error.code, message: "Durable campaign storage is unavailable. No local substitute was used.", retry: "bootstrap" };
    }
    if (error.code === "AUTHENTICATION_REQUIRED") {
      return { kind: "recoverable_error", code: error.code, message: "Your authenticated Sites session is required to access campaigns.", retry: "bootstrap" };
    }
    if (error.code === "VALIDATION_FAILED" || error.status === 422) {
      return { kind: "recoverable_error", code: error.code, message: `The request was not committed: ${error.message}`, retry: "none" };
    }
    return { kind: "recoverable_error", code: error.code, message: error.message, retry };
  }
  return { kind: "recoverable_error", code: "NETWORK_UNAVAILABLE", message: "Simulation OS could not reach its server boundary.", retry };
}
