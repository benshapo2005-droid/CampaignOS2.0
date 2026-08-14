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

export type ScenarioSeedMessage = {
  key: string;
  direction: "received" | "sent";
  from: string;
  to: string;
  subject: string;
  body: string;
  tsOffsetMinutes?: number;
  immutable?: boolean;
  status?: "received" | "sent";
};

export type ScenarioSeedTask = {
  key: string;
  title: string;
  owner: string;
  source: string;
  dueOffsetMinutes?: number | null;
  status?: "open" | "blocked" | "completed";
  blocker?: string | null;
};

export type ScenarioSeedCalendar = {
  key: string;
  title: string;
  startOffsetMinutes: number;
  endOffsetMinutes: number;
  location: string;
  status?: "scheduled" | "completed" | "cancelled";
};

export type ScenarioSeedPerson = {
  key: string;
  name: string;
  role: string;
  organization: string;
  lastInteractionOffsetMinutes?: number | null;
  relationshipEvidence?: string[];
};

export type ScenarioSeedMatter = {
  key: string;
  title: string;
  type: string;
  status?: "active" | "paused" | "closed";
  summary: string;
  linkedRecords?: string[];
};

export type ScenarioSeedDocument = {
  key: string;
  title: string;
  kind: string;
  status?: "draft" | "final" | "submitted";
  version?: number;
  body: string;
  provenance: string;
  createdOffsetMinutes?: number;
};

export type ScenarioSeedKnowledge = {
  key: string;
  classification: "FACT" | "REPORTED" | "RUMOR" | "INFERENCE" | "RESTRICTED" | "UNKNOWN";
  statement: string;
  provenance: string;
};

export type ScenarioSeedRelationship = {
  person: string;
  evidence: string[];
};

export type ScenarioSeedDependency = {
  key: string;
  type: "information_request" | "delegated_work" | "review" | "approval" | "rsvp" | "callback" | "external_decision";
  title: string;
  requestedFrom: string;
  createdOffsetMinutes?: number;
  dueOffsetMinutes?: number | null;
  status?: "pending" | "resolved" | "cancelled";
  resolvedOffsetMinutes?: number | null;
};

export type ScenarioSeedScheduledConsequence = {
  key: string;
  dueOffsetMinutes: number;
  ruleId: "scenario.dependency_response";
  dependency: string;
  message: {
    from: string;
    to: string;
    subject: string;
    body: string;
  };
};

export type ScenarioSeedSceneProfile = {
  person: string;
  responses: string[];
};

export type ScenarioSeed = {
  clock?: { ts?: string; timezone?: string; location?: string };
  messages?: ScenarioSeedMessage[];
  tasks?: ScenarioSeedTask[];
  calendar?: ScenarioSeedCalendar[];
  people?: ScenarioSeedPerson[];
  matters?: ScenarioSeedMatter[];
  documents?: ScenarioSeedDocument[];
  knowledge?: ScenarioSeedKnowledge[];
  relationships?: ScenarioSeedRelationship[];
  dependencies?: ScenarioSeedDependency[];
  scheduledConsequences?: ScenarioSeedScheduledConsequence[];
  sceneProfiles?: ScenarioSeedSceneProfile[];
};

export type ScenarioRecordStatusPredicate = { kind: "record_status"; record: string } & (
  | { recordType: "task"; status: "open" | "blocked" | "completed" }
  | { recordType: "calendar"; status: "scheduled" | "completed" | "cancelled" }
  | { recordType: "matter"; status: "active" | "paused" | "closed" }
  | { recordType: "document"; status: "draft" | "final" | "submitted" }
);

export type ScenarioEventCommittedPredicate = {
  kind: "event_committed";
  actionId: string;
};

export type ScenarioInteractionWithPredicate = {
  kind: "interaction_with";
  person: string;
};

export type ScenarioDependencyStatusPredicate = {
  kind: "dependency_status";
  dependency: string;
  status: "pending" | "resolved" | "cancelled";
};

export type ScenarioObjectivePredicate =
  | ScenarioRecordStatusPredicate
  | ScenarioEventCommittedPredicate
  | ScenarioInteractionWithPredicate
  | ScenarioDependencyStatusPredicate;

export type ScenarioObjective = {
  id: string;
  title: string;
  description: string;
  playerHint: string;
  order: number;
  dependsOn?: string[];
  allOf: ScenarioObjectivePredicate[];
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
  seed: ScenarioSeed;
  objectives?: ScenarioObjective[];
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
  defaultVersions: ScenarioPackDefaultVersions;
  getScenarioPack(id: string, version?: string): ScenarioPack;
};
