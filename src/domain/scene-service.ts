import type { CampaignState, CommitRequest } from "../kernel/types.ts";
import { addMinutes, makeId, requireText } from "../kernel/util.ts";
import type { DomainMutationResult } from "./types.ts";

const emptyConsequences: never[] = [];

export class SceneService {
  start(campaign: CampaignState, request: CommitRequest): DomainMutationResult {
    if (campaign.activeScene) throw new Error("Close the current live scene before starting another");
    const participant = requireText(request.payload.participant, "participant");
    const purpose = requireText(request.payload.purpose, "purpose");
    const person = campaign.records.people.find((candidate) => candidate.name === participant);
    const sceneId = makeId("scene", campaign.campaignId, request.idempotencyKey);
    campaign.activeScene = {
      id: sceneId,
      participantIds: person ? [person.id] : [],
      participants: [participant],
      purpose,
      location: typeof request.payload.location === "string" && request.payload.location.trim()
        ? request.payload.location.trim()
        : campaign.clock.location,
      startedAt: campaign.clock.ts,
      transcript: [],
    };
    campaign.clock.mode = "SCENE";
    return {
      affectedIds: [sceneId, ...(person ? [person.id] : [])],
      createdIds: [sceneId],
      publicEventPayload: { participant, purpose, location: campaign.activeScene.location },
      scheduledConsequences: emptyConsequences,
    };
  }

  turn(campaign: CampaignState, request: CommitRequest): DomainMutationResult {
    if (!campaign.activeScene) throw new Error("No live scene is active");
    const playerText = requireText(request.payload.playerText, "playerText");
    const npcText = requireText(request.payload.npcText, "npcText");
    const playerTurnId = makeId("turn", request.idempotencyKey, "player");
    const npcTurnId = makeId("turn", request.idempotencyKey, "npc");
    campaign.activeScene.transcript.push(
      { id: playerTurnId, speaker: "player", text: playerText, ts: campaign.clock.ts },
      { id: npcTurnId, speaker: "npc", text: npcText, ts: addMinutes(campaign.clock.ts, 1) },
    );
    return {
      affectedIds: [campaign.activeScene.id, playerTurnId, npcTurnId],
      createdIds: [playerTurnId, npcTurnId],
      publicEventPayload: { playerText, npcText },
      scheduledConsequences: emptyConsequences,
    };
  }

  close(campaign: CampaignState, request: CommitRequest): DomainMutationResult {
    const scene = campaign.activeScene;
    if (!scene) throw new Error("No live scene is active");
    const interactionId = makeId("interaction", campaign.campaignId, request.idempotencyKey);
    const elapsedMinutes = Math.max(
      10,
      Math.round((new Date(campaign.clock.ts).getTime() - new Date(scene.startedAt).getTime()) / 60_000) + 10,
    );
    const playerTurns = scene.transcript.filter((turn) => turn.speaker === "player").map((turn) => turn.text);
    const npcTurns = scene.transcript.filter((turn) => turn.speaker === "npc").map((turn) => turn.text);
    const followUpIds: string[] = [];
    const createdIds: string[] = [];
    if (request.payload.createFollowUp !== false) {
      const taskId = makeId("task", interactionId, "follow-up");
      campaign.records.tasks.push({
        id: taskId,
        title: typeof request.payload.followUpTitle === "string" && request.payload.followUpTitle.trim()
          ? request.payload.followUpTitle.trim()
          : `Follow up after ${scene.purpose}`,
        owner: campaign.player.displayName,
        source: interactionId,
        dueAt: addMinutes(campaign.clock.ts, 1_440),
        status: "open",
        blocker: null,
      });
      followUpIds.push(taskId);
      createdIds.push(taskId);
    }
    const factsLearned = stringArray(request.payload.factsLearned) ??
      npcTurns.slice(-1).map((text) => `Counterpart stated: ${text}`);
    const commitments = stringArray(request.payload.commitments) ??
      (followUpIds.length ? ["Player follow-up recorded"] : []);
    const relationshipSignals = stringArray(request.payload.relationshipSignals) ??
      ["Direct interaction recorded; no hidden relationship score exposed."];
    campaign.records.interactions.push({
      id: interactionId,
      participants: [campaign.player.displayName, ...scene.participants],
      purpose: scene.purpose,
      startedAt: scene.startedAt,
      endedAt: campaign.clock.ts,
      elapsedMinutes,
      summary: typeof request.payload.summary === "string" && request.payload.summary.trim()
        ? request.payload.summary.trim()
        : `The player contributed ${playerTurns.length} turn(s); the counterpart contributed ${npcTurns.length} response(s).`,
      factsLearned,
      commitments,
      relationshipSignals,
      followUpIds,
    });
    for (const personId of scene.participantIds) {
      const person = campaign.records.people.find((candidate) => candidate.id === personId);
      if (person) {
        person.lastInteractionAt = campaign.clock.ts;
        person.relationshipEvidence.push(`Participated in ${scene.purpose}.`);
      }
    }
    campaign.clock.mode = campaign.settings.timeGranularity.toUpperCase() as CampaignState["clock"]["mode"];
    campaign.activeScene = null;
    createdIds.push(interactionId);
    return {
      affectedIds: [interactionId, ...scene.participantIds, ...followUpIds],
      createdIds,
      publicEventPayload: { summary: campaign.records.interactions.at(-1)!.summary, factsLearned, commitments, relationshipSignals, followUpIds },
      scheduledConsequences: emptyConsequences,
    };
  }
}

function stringArray(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : null;
}
