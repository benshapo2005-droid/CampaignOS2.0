export type AIRole = "director" | "sceneActor" | "workAssistant" | "openActionInterpreter";

export type AIContext = {
  simulationTime?: string;
  playerRole?: string;
  selectedRecord?: unknown;
  recentEvents?: unknown[];
  availableActions?: Array<{ id: string; label: string; category: string }>;
  participant?: string;
  purpose?: string;
  authorityTags?: string[];
  knowledge?: unknown[];
  hiddenGMState?: unknown;
  [key: string]: unknown;
};

export type AIRequest = {
  role: AIRole;
  task: string;
  context: AIContext;
};

export type AIProposal = {
  role: AIRole;
  authority: "proposal_only";
  provider: string;
  modelRole: string;
  output: Record<string, unknown>;
  contextSummary: { fieldsShared: string[]; hiddenStateIncluded: boolean };
};

export interface AIAdapter {
  readonly provider: string;
  invoke(request: AIRequest): Promise<Record<string, unknown>>;
}
