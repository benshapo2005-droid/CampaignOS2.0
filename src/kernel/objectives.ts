import type {
  ScenarioObjective,
  ScenarioObjectivePredicate,
  ScenarioPack,
} from "../scenario/types.ts";
import type { CampaignState } from "./types.ts";
import { makeId } from "./util.ts";

export type ObjectiveStatus = "locked" | "active" | "completed";

export type PlayerObjectiveProgress = {
  status: "in_progress" | "complete";
  completed: number;
  total: number;
  objectives: Array<{
    id: string;
    title: string;
    description: string;
    playerHint: string;
    status: ObjectiveStatus;
  }>;
};

export function evaluateObjectiveProgress(
  campaign: CampaignState,
  pack: ScenarioPack,
): PlayerObjectiveProgress {
  requireExactPack(campaign, pack);
  const objectives = [...(pack.objectives ?? [])].toSorted((left, right) => left.order - right.order);
  const byId = new Map(objectives.map((objective) => [objective.id, objective]));
  const statuses = new Map<string, ObjectiveStatus>();

  const evaluate = (objective: ScenarioObjective): ObjectiveStatus => {
    const cached = statuses.get(objective.id);
    if (cached) return cached;
    const dependenciesComplete = (objective.dependsOn ?? []).every((id) => {
      const dependency = byId.get(id);
      return dependency !== undefined && evaluate(dependency) === "completed";
    });
    const status = !dependenciesComplete
      ? "locked"
      : objective.allOf.every((predicate) => predicateSatisfied(campaign, predicate))
        ? "completed"
        : "active";
    statuses.set(objective.id, status);
    return status;
  };

  const projected = objectives.map(({ id, title, description, playerHint }) => ({
    id,
    title,
    description,
    playerHint,
    status: evaluate(byId.get(id)!),
  }));
  const completed = projected.filter((objective) => objective.status === "completed").length;
  return {
    status: completed === projected.length ? "complete" : "in_progress",
    completed,
    total: projected.length,
    objectives: projected,
  };
}

function requireExactPack(campaign: CampaignState, pack: ScenarioPack) {
  if (pack.id === campaign.scenarioPackId && pack.version === campaign.scenarioPackVersion) return;
  throw new Error(
    `Player projection requires exact Scenario Pack ${campaign.scenarioPackId}@${campaign.scenarioPackVersion}`,
  );
}

function predicateSatisfied(campaign: CampaignState, predicate: ScenarioObjectivePredicate): boolean {
  const seedIdScope = campaign.seedIdScope ?? campaign.campaignId;
  switch (predicate.kind) {
    case "record_status": {
      const collection = {
        task: campaign.records.tasks,
        calendar: campaign.records.calendar,
        matter: campaign.records.matters,
        document: campaign.records.documents,
      }[predicate.recordType];
      const recordId = makeId(predicate.recordType, seedIdScope, predicate.record);
      return collection.some((record) => record.id === recordId && record.status === predicate.status);
    }
    case "event_committed":
      return campaign.eventLog.some((event) => event.source === predicate.actionId);
    case "interaction_with": {
      const personId = makeId("person", seedIdScope, predicate.person);
      const person = campaign.records.people.find((candidate) => candidate.id === personId);
      if (!person) return false;
      return person.lastInteractionAt !== null || campaign.records.interactions.some(
        (interaction) => interaction.participants.includes(person.name),
      );
    }
    case "dependency_status": {
      const dependencyId = makeId("dependency", seedIdScope, predicate.dependency);
      return campaign.dependencies.some(
        (dependency) => dependency.id === dependencyId && dependency.status === predicate.status,
      );
    }
  }
}
