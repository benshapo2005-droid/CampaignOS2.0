import { DeterministicAIAdapter } from "./deterministic-adapter.ts";
import type { AIAdapter, AIContext, AIProposal, AIRequest, AIRole } from "./types.ts";

export const AI_ROLE_CONFIG: Record<AIRole, { modelRole: string; mayReceiveHiddenState: boolean }> = {
  director: { modelRole: "directorModel", mayReceiveHiddenState: true },
  sceneActor: { modelRole: "sceneModel", mayReceiveHiddenState: false },
  workAssistant: { modelRole: "assistModel", mayReceiveHiddenState: false },
  openActionInterpreter: { modelRole: "classifierModel", mayReceiveHiddenState: false },
};

export function assembleAIContext(
  role: AIRole,
  input: { task: string; campaign: AIContext },
): AIContext {
  const allowedKeys = [
    "simulationTime",
    "playerRole",
    "selectedRecord",
    "recentEvents",
    "availableActions",
    "participant",
    "purpose",
    "authorityTags",
    "knowledge",
  ];
  if (AI_ROLE_CONFIG[role].mayReceiveHiddenState) allowedKeys.push("hiddenGMState");
  return Object.fromEntries(
    allowedKeys
      .filter((key) => input.campaign[key] !== undefined)
      .map((key) => [key, structuredClone(input.campaign[key])]),
  );
}

export async function orchestrateAI(
  request: AIRequest,
  adapter: AIAdapter = new DeterministicAIAdapter(),
): Promise<AIProposal> {
  const context = assembleAIContext(request.role, { task: request.task, campaign: request.context });
  const output = await adapter.invoke({ ...request, context });
  validateProposal(request.role, output);
  return {
    role: request.role,
    authority: "proposal_only",
    provider: adapter.provider,
    modelRole: AI_ROLE_CONFIG[request.role].modelRole,
    output,
    contextSummary: {
      fieldsShared: Object.keys(context),
      hiddenStateIncluded: "hiddenGMState" in context,
    },
  };
}

function validateProposal(role: AIRole, output: Record<string, unknown>) {
  const forbidden = ["statePatch", "authoritativeState", "committed", "sent", "submitted"];
  for (const key of forbidden) {
    if (key in output) throw new Error(`AI ${role} output crossed the authority boundary: ${key}`);
  }
  if (role === "sceneActor" && "playerText" in output) {
    throw new Error("Scene Actor may not write player dialogue");
  }
}
