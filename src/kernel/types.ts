import type { ScenarioModule } from "../scenario/types.ts";

export const ENGINE_SCHEMA_VERSION = 1;

export type CampaignSettings = {
  realism: "strict" | "balanced" | "cinematic";
  directorMode: "quiet" | "active" | "intense";
  worldAutonomy: "reactive" | "contextual" | "active";
  timeGranularity: "scene" | "workday" | "week" | "transition";
};

export type SimulationClock = {
  ts: string;
  timezone: string;
  location: string;
  mode: "SCENE" | "WORKDAY" | "WEEK" | "TRANSITION";
  lastEvaluationAt: string;
};

export type CanonicalEvent = {
  id: string;
  ts: string;
  type: string;
  actor: string;
  source: string;
  affectedIds: string[];
  payload: Record<string, unknown>;
  visibility: "player" | "developer";
  causationId: string | null;
  correlationId: string | null;
  stateVersionBefore: number;
  stateVersionAfter: number;
};

export type MessageRecord = {
  id: string;
  direction: "received" | "sent";
  from: string;
  to: string;
  subject: string;
  body: string;
  ts: string;
  immutable: boolean;
  status: "received" | "sent";
};

export type TaskRecord = {
  id: string;
  title: string;
  owner: string;
  source: string;
  dueAt: string | null;
  status: "open" | "blocked" | "completed";
  blocker: string | null;
};

export type CalendarRecord = {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  location: string;
  status: "scheduled" | "completed" | "cancelled";
};

export type PersonRecord = {
  id: string;
  name: string;
  role: string;
  organization: string;
  lastInteractionAt: string | null;
  relationshipEvidence: string[];
};

export type MatterRecord = {
  id: string;
  title: string;
  type: string;
  status: "active" | "paused" | "closed";
  summary: string;
  linkedIds: string[];
};

export type DocumentRecord = {
  id: string;
  title: string;
  kind: string;
  status: "draft" | "final" | "submitted";
  version: number;
  body: string;
  provenance: string;
  createdAt: string;
};

export type InteractionRecord = {
  id: string;
  participants: string[];
  purpose: string;
  startedAt: string;
  endedAt: string;
  elapsedMinutes: number;
  summary: string;
  factsLearned: string[];
  commitments: string[];
  relationshipSignals: string[];
  followUpIds: string[];
};

export type ActiveScene = {
  id: string;
  participantIds: string[];
  participants: string[];
  purpose: string;
  location: string;
  startedAt: string;
  transcript: Array<{
    id: string;
    speaker: "player" | "npc" | "environment";
    text: string;
    ts: string;
  }>;
};

export type DependencyRecord = {
  id: string;
  type: "information_request" | "delegated_work" | "review" | "approval" | "rsvp" | "callback" | "external_decision";
  title: string;
  requestedFrom: string;
  createdAt: string;
  dueAt: string | null;
  status: "pending" | "resolved" | "cancelled";
  resolvedAt: string | null;
  sourceEventId: string;
};

export type ScheduledEvent = {
  id: string;
  dueAt: string;
  ruleId: string;
  causeEventId: string;
  status: "pending" | "processed" | "cancelled";
  payload: Record<string, unknown>;
  fingerprint: string;
};

export type ActionReceipt = {
  idempotencyKey: string;
  requestFingerprint: string;
  actionId: string;
  eventId: string;
  createdIds: string[];
  stateVersionAfter: number;
  committedAt: string;
};

export type MigrationRecord = {
  id: string;
  fromVersion: number;
  toVersion: number;
  appliedAt: string;
};

export type CampaignState = {
  engineSchemaVersion: number;
  campaignId: string;
  seedIdScope?: string;
  title: string;
  scenarioPackId: string;
  scenarioPackVersion: string;
  stateVersion: number;
  clock: SimulationClock;
  player: {
    displayName: string;
    pronouns: string;
    roleId: string;
    roleTitle: string;
    organization: string;
  };
  navigation: ScenarioModule[];
  records: {
    messages: MessageRecord[];
    tasks: TaskRecord[];
    calendar: CalendarRecord[];
    people: PersonRecord[];
    matters: MatterRecord[];
    documents: DocumentRecord[];
    interactions: InteractionRecord[];
  };
  knowledge: Array<{
    id: string;
    classification: "FACT" | "REPORTED" | "RUMOR" | "INFERENCE" | "RESTRICTED" | "UNKNOWN";
    statement: string;
    provenance: string;
  }>;
  relationships: Record<string, { evidence: string[] }>;
  dependencies: DependencyRecord[];
  scheduledEvents: ScheduledEvent[];
  eventLog: CanonicalEvent[];
  actionReceipts: ActionReceipt[];
  activeScene: ActiveScene | null;
  settings: CampaignSettings;
  migrations: MigrationRecord[];
  validationFailures: string[];
};

export type CommitRequest = {
  actionId: string;
  expectedVersion: number;
  idempotencyKey: string;
  confirmed?: boolean;
  trustedServerFields?: string[];
  payload: Record<string, unknown>;
};

export type CommitResult = {
  campaign: CampaignState;
  receipt: ActionReceipt;
  replayed: boolean;
};
