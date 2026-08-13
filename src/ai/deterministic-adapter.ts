import type { AIAdapter, AIRequest } from "./types.ts";

export class DeterministicAIAdapter implements AIAdapter {
  readonly provider = "deterministic_phase_1";

  async invoke(request: AIRequest): Promise<Record<string, unknown>> {
    switch (request.role) {
      case "openActionInterpreter":
        return interpretOpenAction(request);
      case "sceneActor":
        return sceneResponse(request);
      case "workAssistant":
        return workDraft(request);
      case "director":
        return directorProposal(request);
    }
  }
}

function interpretOpenAction(request: AIRequest): Record<string, unknown> {
  const intent = request.task.toLowerCase();
  const actions = request.context.availableActions ?? [];
  const wantsScene = /call|meet|interview|speak|negotiate|briefing/.test(intent);
  const wantsCommit = /send|submit|approve|decide|schedule|delegate|publish|email/.test(intent);
  const wantsInspect = /read|review|inspect|find|search|compare/.test(intent);
  const actionClass = wantsCommit ? "commit" : wantsScene ? "live_scene" : wantsInspect ? "inspect" : "prepare";
  const closest =
    actions.find((action) => action.category === actionClass) ??
    actions.find((action) => intent.includes(action.label.toLowerCase().split(" ")[0] ?? "")) ??
    null;
  return {
    actionClass,
    closestActionId: closest?.id ?? null,
    affectedRecords: [],
    missingDetails: wantsCommit && !/to |with |for /.test(intent) ? ["Recipient or target"] : [],
    authorityWarnings: wantsCommit ? ["Consequential action requires explicit confirmation."] : [],
    interpretation: request.task,
  };
}

function sceneResponse(request: AIRequest): Record<string, unknown> {
  const participant = String(request.context.participant ?? "The counterpart");
  const purpose = String(request.context.purpose ?? "the matter at hand");
  const urgency = /today|urgent|immediately|deadline/i.test(request.task);
  const npcText = urgency
    ? `${participant} pauses to check the record. “I understand the timing. I can review it today, but I need the supporting material and the exact decision you need from me.”`
    : `${participant} considers the request. “Let’s make sure I understand what you need on ${purpose}, and what remains unresolved.”`;
  return {
    npcText,
    environment: "The conversation remains focused; no external interruption changes the scene.",
    factsProposed: urgency ? ["The counterpart is willing to review the material today if prerequisites arrive."] : [],
    commitmentsProposed: [],
    relationshipSignals: ["The counterpart responded directly and asked for a clearer record."],
  };
}

function workDraft(request: AIRequest): Record<string, unknown> {
  return {
    title: "Prepared working draft",
    body: `Purpose\n${request.task.trim()}\n\nKnown record\nThis draft uses only the selected player-visible context.\n\nOpen questions\nConfirm the recipient, authority, factual support, and desired deadline before commitment.`,
    status: "draft",
    warnings: ["Review facts and authority before sending or submitting."],
  };
}

function directorProposal(request: AIRequest): Record<string, unknown> {
  const recentEvents = request.context.recentEvents ?? [];
  return {
    headline: recentEvents.length ? "A committed action may require follow-through" : "No intervention is required",
    rationale: recentEvents.length
      ? "The Director found recent committed activity or an unresolved dependency worth reviewing."
      : "Routine navigation alone does not trigger intervention.",
    suggestedActions: recentEvents.length ? ["Review dependencies and the next scheduled event."] : [],
    proposedOnly: true,
  };
}
