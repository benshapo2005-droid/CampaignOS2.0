export type ActionCategory =
  | "inspect"
  | "prepare"
  | "commit"
  | "live_scene"
  | "external_prepare";

export type ScenarioRole = {
  id: string;
  title: string;
  organization?: string;
  authorityTags?: string[];
  accessTags?: string[];
  startingResponsibilities?: string[];
};

export type ScenarioModule = {
  id: string;
  label: string;
  renderer: string;
};

export type ScenarioAction = {
  id: string;
  label: string;
  category: ActionCategory;
  handler: string;
  recordTypes?: string[];
  requiredFields?: string[];
  validator?: string;
  prerequisiteRules?: string[];
  authorityRule?: string | null;
  timeCostMinutes?: number | null;
  explicitConfirmation?: boolean;
  aiAssistAllowed?: boolean;
  commitActionId?: string | null;
};

export type ScenarioPack = {
  id: string;
  name: string;
  version: string;
  family: string;
  description?: string;
  roles: ScenarioRole[];
  modules: ScenarioModule[];
  actions: ScenarioAction[];
  seed: {
    clock?: { ts?: string; timezone?: string; location?: string };
    [key: string]: unknown;
  };
  recordTypes?: Array<Record<string, unknown>>;
  authorityRules?: Array<Record<string, unknown>>;
  relationshipDimensions?: string[];
  worldRules?: Array<Record<string, unknown>>;
  ai?: Record<string, unknown>;
  settingsDefaults?: Record<string, unknown>;
  theme?: Record<string, unknown>;
  migrations?: Array<Record<string, unknown>>;
};

export type ScenarioPackDefaultVersions = Readonly<Record<string, string>>;

export type ScenarioPackRegistry = {
  scenarioPacks: ScenarioPack[];
  getScenarioPack(id: string, version?: string): ScenarioPack;
};
