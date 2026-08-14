import type { AuthenticatedActor } from "../adapters/authentication.ts";
import type { ClockSchedulerAdapter } from "../adapters/clock-scheduler.ts";
import type { FileStorageAdapter } from "../adapters/file-storage.ts";
import type { CampaignSummary, PersistenceAdapter } from "../adapters/persistence.ts";
import { orchestrateAI } from "../ai/orchestrator.ts";
import type { AIProposal, AIRequest } from "../ai/types.ts";
import {
  StateConflictError,
  commitAction,
  createCampaign,
  exportCampaign,
  findActionReplay,
  importCampaign,
  projectForDeveloper,
  projectForPlayer,
} from "../kernel/index.ts";
import type { ActionReceipt } from "../kernel/types.ts";
import { makeId } from "../kernel/util.ts";
import type { DeveloperSnapshot, PlayerCampaignProjection } from "../projections/types.ts";
import { getPreparationDescriptor, type PreparationDescriptor } from "../registries/preparation.ts";
import { ActionValidationError } from "../rules/action-validation.ts";
import { getScenarioPack, scenarioPackDefaultVersions, scenarioPacks } from "../scenario/registry.ts";
import type {
  ScenarioPack,
  ScenarioPackDefaultVersions,
  ScenarioPackRegistry,
} from "../scenario/types.ts";
import { buildCapabilityReport, hiddenStateBoundary } from "./capabilities.ts";
import type { AdvanceTimeCommand, AICommand, CommitCommand, CreateCampaignCommand } from "./commands.ts";
import { CampaignNotFoundError, StorageUnavailableError } from "./errors.ts";

export type SimulationBootstrap = {
  campaigns: CampaignSummary[];
  packs: typeof scenarioPacks;
  defaultVersions: ScenarioPackDefaultVersions;
  actor: AuthenticatedActor;
  capabilities: ReturnType<typeof buildCapabilityReport>;
};

export type CommitResponse = {
  campaign: PlayerCampaignProjection;
  receipt: Omit<ActionReceipt, "requestFingerprint">;
  replayed: boolean;
};

export type ActionPreparation = {
  campaignId: string;
  stateVersion: number;
  action: PreparationDescriptor;
};

export interface SimulationApplicationService {
  listCampaigns(actor: AuthenticatedActor): Promise<SimulationBootstrap>;
  createCampaign(actor: AuthenticatedActor, command: CreateCampaignCommand): Promise<PlayerCampaignProjection>;
  openCampaign(actor: AuthenticatedActor, campaignId: string): Promise<PlayerCampaignProjection>;
  prepareAction(actor: AuthenticatedActor, campaignId: string, actionId: string): Promise<ActionPreparation>;
  commit(actor: AuthenticatedActor, command: CommitCommand): Promise<CommitResponse>;
  advanceTime(actor: AuthenticatedActor, command: AdvanceTimeCommand): Promise<CommitResponse>;
  requestAI(actor: AuthenticatedActor, command: AICommand): Promise<AIProposal>;
  getDeveloperSnapshot(actor: AuthenticatedActor, campaignId: string): Promise<DeveloperSnapshot>;
  exportPlayerCampaign(actor: AuthenticatedActor, campaignId: string): Promise<string>;
  exportCampaign(actor: AuthenticatedActor, campaignId: string): Promise<string>;
  importCampaign(actor: AuthenticatedActor, serialized: string): Promise<PlayerCampaignProjection>;
}

type ServiceDependencies = {
  persistence: PersistenceAdapter;
  scheduler: ClockSchedulerAdapter;
  scenarioPackRegistry?: ScenarioPackRegistry;
  fileStorage?: FileStorageAdapter;
  aiOrchestrator?: (request: AIRequest) => Promise<AIProposal>;
  campaignIdFactory?: () => string;
};

export class DefaultSimulationApplicationService implements SimulationApplicationService {
  private readonly persistence: PersistenceAdapter;
  private readonly scheduler: ClockSchedulerAdapter;
  private readonly scenarioPackRegistry: ScenarioPackRegistry;
  private readonly fileStorage?: FileStorageAdapter;
  private readonly aiOrchestrator: (request: AIRequest) => Promise<AIProposal>;
  private readonly campaignIdFactory: () => string;

  constructor(dependencies: ServiceDependencies) {
    this.persistence = dependencies.persistence;
    this.scheduler = dependencies.scheduler;
    this.scenarioPackRegistry = dependencies.scenarioPackRegistry ?? {
      scenarioPacks,
      defaultVersions: scenarioPackDefaultVersions,
      getScenarioPack,
    };
    this.fileStorage = dependencies.fileStorage;
    this.aiOrchestrator = dependencies.aiOrchestrator ?? orchestrateAI;
    this.campaignIdFactory = dependencies.campaignIdFactory ?? newCampaignId;
  }

  async listCampaigns(actor: AuthenticatedActor): Promise<SimulationBootstrap> {
    const health = await this.persistence.checkHealth();
    if (!health.ok) throw new StorageUnavailableError("Simulation storage is unavailable");
    const owner = await this.persistence.resolveOwner(actor);
    return {
      campaigns: await this.persistence.listCampaigns(owner.id),
      packs: this.scenarioPackRegistry.scenarioPacks,
      defaultVersions: this.scenarioPackRegistry.defaultVersions,
      actor,
      capabilities: buildCapabilityReport(actor, health, await this.fileHealth()),
    };
  }

  async createCampaign(actor: AuthenticatedActor, command: CreateCampaignCommand): Promise<PlayerCampaignProjection> {
    const owner = await this.persistence.resolveOwner(actor);
    const pack = this.scenarioPackRegistry.getScenarioPack(command.packId);
    const campaign = createCampaign({
      campaignId: this.campaignIdFactory(),
      pack,
      roleId: command.roleId,
      identity: { displayName: command.displayName, pronouns: command.pronouns },
      startAt: command.startAt,
      title: command.title,
      settings: command.settings,
      initialConditions: { location: command.location, briefing: command.briefing },
    });
    await this.persistence.createCampaignBundle(owner.id, campaign, defaultHiddenGMState(campaign.scenarioPackId));
    return projectForPlayer(campaign, pack);
  }

  async openCampaign(actor: AuthenticatedActor, campaignId: string): Promise<PlayerCampaignProjection> {
    const owner = await this.persistence.resolveOwner(actor);
    let campaign = await this.requireCampaign(owner.id, campaignId);
    this.scenarioPackRegistry.getScenarioPack(campaign.scenarioPackId, campaign.scenarioPackVersion);
    if (this.scheduler.hasDueEvents(campaign)) {
      const expectedVersion = campaign.stateVersion;
      const result = this.scheduler.advance(campaign, 0, `catch-up-open-${campaign.stateVersion}-${campaign.clock.lastEvaluationAt}`);
      campaign = (await this.persistence.saveCampaignBundle(owner.id, result.campaign, expectedVersion))
        ? result.campaign
        : await this.requireCampaign(owner.id, campaignId);
    }
    return projectForPlayer(
      campaign,
      this.scenarioPackRegistry.getScenarioPack(campaign.scenarioPackId, campaign.scenarioPackVersion),
    );
  }

  async prepareAction(actor: AuthenticatedActor, campaignId: string, actionId: string): Promise<ActionPreparation> {
    const owner = await this.persistence.resolveOwner(actor);
    const campaign = await this.requireCampaign(owner.id, campaignId);
    const pack = this.scenarioPackRegistry.getScenarioPack(campaign.scenarioPackId, campaign.scenarioPackVersion);
    return {
      campaignId: campaign.campaignId,
      stateVersion: campaign.stateVersion,
      action: getPreparationDescriptor(pack, actionId),
    };
  }

  async commit(actor: AuthenticatedActor, command: CommitCommand): Promise<CommitResponse> {
    const owner = await this.persistence.resolveOwner(actor);
    const current = await this.requireCampaign(owner.id, command.campaignId);
    const pack = this.scenarioPackRegistry.getScenarioPack(current.scenarioPackId, current.scenarioPackVersion);
    const clientRequest = this.prepareClientCommit(command);
    const replayReceipt = findActionReplay(current, clientRequest);
    if (replayReceipt) return this.commitResponse(current, pack, replayReceipt, true);
    const request = await this.prepareTrustedCommit(current, pack, clientRequest);
    const result = commitAction(current, pack, request);
    if (!result.replayed) {
      const saved = await this.persistence.saveCampaignBundle(owner.id, result.campaign, current.stateVersion);
      if (!saved) {
        const latest = await this.requireCampaign(owner.id, command.campaignId);
        const latestPack = this.scenarioPackRegistry.getScenarioPack(latest.scenarioPackId, latest.scenarioPackVersion);
        const replay = commitAction(latest, latestPack, request);
        if (!replay.replayed) throw new StateConflictError(latest.stateVersion);
        return this.commitResponse(replay.campaign, latestPack, replay.receipt, true);
      }
    }
    return this.commitResponse(result.campaign, pack, result.receipt, result.replayed);
  }

  async advanceTime(actor: AuthenticatedActor, command: AdvanceTimeCommand): Promise<CommitResponse> {
    const owner = await this.persistence.resolveOwner(actor);
    const current = await this.requireCampaign(owner.id, command.campaignId);
    const pack = this.scenarioPackRegistry.getScenarioPack(current.scenarioPackId, current.scenarioPackVersion);
    const result = this.scheduler.advance(current, command.minutes, command.idempotencyKey);
    if (!result.replayed && current.stateVersion !== command.expectedVersion) {
      throw new StateConflictError(current.stateVersion);
    }
    if (!result.replayed) {
      const saved = await this.persistence.saveCampaignBundle(owner.id, result.campaign, current.stateVersion);
      if (!saved) {
        const latest = await this.requireCampaign(owner.id, command.campaignId);
        const latestPack = this.scenarioPackRegistry.getScenarioPack(latest.scenarioPackId, latest.scenarioPackVersion);
        const replay = this.scheduler.advance(latest, command.minutes, command.idempotencyKey);
        if (!replay.replayed) throw new StateConflictError(latest.stateVersion);
        return this.commitResponse(replay.campaign, latestPack, replay.receipt, true);
      }
    }
    return this.commitResponse(result.campaign, pack, result.receipt, result.replayed);
  }

  async requestAI(actor: AuthenticatedActor, command: AICommand): Promise<AIProposal> {
    const owner = await this.persistence.resolveOwner(actor);
    const campaign = await this.requireCampaign(owner.id, command.campaignId);
    const pack = this.scenarioPackRegistry.getScenarioPack(campaign.scenarioPackId, campaign.scenarioPackVersion);
    const hiddenGMState = command.role === "director"
      ? await this.persistence.loadHiddenGMState(owner.id, command.campaignId)
      : undefined;
    const role = pack.roles.find((candidate) => candidate.id === campaign.player.roleId);
    const selectedRecord = command.context?.selectedRecordId
      ? resolvePlayerVisibleRecord(campaign, pack, command.context.selectedRecordId)
      : undefined;
    const recentEvents = command.role === "director"
      ? campaign.eventLog
      : campaign.eventLog.filter((event) => event.visibility === "player");
    return this.aiOrchestrator({
      role: command.role,
      task: command.task,
      context: {
        simulationTime: campaign.clock.ts,
        playerRole: campaign.player.roleTitle,
        selectedRecord,
        recentEvents: recentEvents.slice(-8),
        availableActions: pack.actions.map(({ id, label, category }) => ({ id, label, category })),
        authorityTags: role?.authorityTags ?? [],
        knowledge: campaign.knowledge.filter((item) => item.classification !== "RESTRICTED").slice(-8),
        participant: command.context?.participant,
        purpose: command.context?.purpose,
        hiddenGMState,
      },
    });
  }

  async getDeveloperSnapshot(actor: AuthenticatedActor, campaignId: string): Promise<DeveloperSnapshot> {
    const owner = await this.persistence.resolveOwner(actor);
    const campaign = await this.requireCampaign(owner.id, campaignId);
    return projectForDeveloper(
      campaign,
      this.scenarioPackRegistry.getScenarioPack(campaign.scenarioPackId, campaign.scenarioPackVersion),
      buildCapabilityReport(actor, await this.persistence.checkHealth(), await this.fileHealth()),
      hiddenStateBoundary(),
    );
  }

  async exportCampaign(actor: AuthenticatedActor, campaignId: string) {
    const owner = await this.persistence.resolveOwner(actor);
    return exportCampaign(await this.requireCampaign(owner.id, campaignId));
  }

  async exportPlayerCampaign(actor: AuthenticatedActor, campaignId: string) {
    const owner = await this.persistence.resolveOwner(actor);
    const campaign = await this.requireCampaign(owner.id, campaignId);
    const pack = this.scenarioPackRegistry.getScenarioPack(campaign.scenarioPackId, campaign.scenarioPackVersion);
    return JSON.stringify({
      format: "simulation-os-player-export",
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      campaign: projectForPlayer(campaign, pack),
    });
  }

  async importCampaign(actor: AuthenticatedActor, serialized: string): Promise<PlayerCampaignProjection> {
    const owner = await this.persistence.resolveOwner(actor);
    const campaign = importCampaign(serialized, {
      campaignId: newCampaignId(),
      availablePacks: this.scenarioPackRegistry.scenarioPacks,
    });
    campaign.title = `${campaign.title} (Imported)`;
    await this.persistence.createCampaignBundle(owner.id, campaign, defaultHiddenGMState(campaign.scenarioPackId));
    return projectForPlayer(
      campaign,
      this.scenarioPackRegistry.getScenarioPack(campaign.scenarioPackId, campaign.scenarioPackVersion),
    );
  }

  private async requireCampaign(ownerId: string, campaignId: string) {
    const campaign = await this.persistence.loadCampaign(ownerId, campaignId);
    if (!campaign) throw new CampaignNotFoundError("Campaign not found");
    return campaign;
  }

  private prepareClientCommit(command: CommitCommand): CommitCommand {
    const payload = structuredClone(command.payload);
    delete payload.npcText;
    return {
      ...command,
      payload,
      trustedServerFields: command.actionId === "core.scene_turn" ? ["npcText"] : [],
    };
  }

  private async prepareTrustedCommit(
    campaign: Awaited<ReturnType<DefaultSimulationApplicationService["requireCampaign"]>>,
    pack: ScenarioPack,
    command: CommitCommand,
  ) {
    if (command.actionId !== "core.scene_turn") return command;
    const payload = command.payload;
    if (!campaign.activeScene) throw new Error("No live scene is active");
    const playerText = typeof payload.playerText === "string" ? payload.playerText.trim() : "";
    if (!playerText) throw new Error("playerText is required");
    const profiledResponse = selectSceneProfileResponse(campaign, pack);
    if (profiledResponse !== null) {
      return { ...command, payload: { ...payload, npcText: profiledResponse } };
    }
    const proposal = await this.aiOrchestrator({
      role: "sceneActor",
      task: playerText,
      context: {
        simulationTime: campaign.clock.ts,
        playerRole: campaign.player.roleTitle,
        participant: campaign.activeScene.participants[0],
        purpose: campaign.activeScene.purpose,
        selectedRecord: { id: campaign.activeScene.id, transcript: campaign.activeScene.transcript.slice(-6) },
        recentEvents: campaign.eventLog.slice(-5),
      },
    });
    const npcText = proposal.output.npcText;
    if (typeof npcText !== "string" || !npcText.trim()) throw new Error("Scene Actor returned an invalid NPC response");
    return { ...command, payload: { ...payload, npcText: npcText.trim() } };
  }

  private commitResponse(
    campaign: Parameters<typeof projectForPlayer>[0],
    pack: Parameters<typeof projectForPlayer>[1],
    receipt: ActionReceipt,
    replayed: boolean,
  ): CommitResponse {
    const publicReceipt: Omit<ActionReceipt, "requestFingerprint"> = {
      idempotencyKey: receipt.idempotencyKey,
      actionId: receipt.actionId,
      eventId: receipt.eventId,
      createdIds: structuredClone(receipt.createdIds),
      stateVersionAfter: receipt.stateVersionAfter,
      committedAt: receipt.committedAt,
    };
    return { campaign: projectForPlayer(campaign, pack), receipt: publicReceipt, replayed };
  }

  private async fileHealth() {
    return this.fileStorage ? this.fileStorage.checkHealth() : { ok: false, code: "R2_UNAVAILABLE" as const };
  }
}

function selectSceneProfileResponse(
  campaign: Parameters<typeof projectForPlayer>[0],
  pack: ScenarioPack,
): string | null {
  const seededPersonId = campaign.activeScene?.participantIds[0];
  if (!seededPersonId) return null;
  const profile = pack.seed.sceneProfiles?.find(
    (candidate) => makeId("person", campaign.seedIdScope ?? campaign.campaignId, candidate.person) === seededPersonId,
  );
  if (!profile) return null;
  const committedNpcTurns = campaign.activeScene?.transcript.filter((turn) => turn.speaker === "npc").length ?? 0;
  const response = profile.responses[committedNpcTurns];
  return typeof response === "string" && response.trim() ? response : null;
}

function newCampaignId() { return `cmp-${crypto.randomUUID()}`; }
function defaultHiddenGMState(scenarioPackId: string) {
  return { engineSchemaVersion: 1, scenarioPackId, npcMotives: {}, privateClocks: [], futurePlans: [] };
}

function resolvePlayerVisibleRecord(
  campaign: Parameters<typeof projectForPlayer>[0],
  pack: Parameters<typeof projectForPlayer>[1],
  selectedRecordId: string,
) {
  const projection = projectForPlayer(campaign, pack);
  const collections: unknown[][] = [
    ...Object.values(projection.records),
    projection.knowledge,
    projection.timeline,
    projection.dependencySummaries,
  ];
  for (const collection of collections) {
    const record = collection.find((candidate) =>
      typeof candidate === "object" && candidate !== null && "id" in candidate && candidate.id === selectedRecordId
    );
    if (record) return structuredClone(record);
  }
  if (projection.activeScene?.id === selectedRecordId) return structuredClone(projection.activeScene);
  throw new ActionValidationError("REFERENCE_NOT_VISIBLE", "Selected record is not available to the player");
}
