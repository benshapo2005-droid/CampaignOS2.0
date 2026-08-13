import { CalendarService } from "../domain/calendar-service.ts";
import { CorrespondenceService } from "../domain/correspondence-service.ts";
import { DependencyService } from "../domain/dependency-service.ts";
import { DocumentService } from "../domain/document-service.ts";
import { SceneService } from "../domain/scene-service.ts";
import { TaskService } from "../domain/task-service.ts";
import type { DomainMutationResult } from "../domain/types.ts";
import type { CampaignState, CommitRequest } from "../kernel/types.ts";
import {
  actionMetadataRegistry,
  type ActionHandlerId,
  type GenericActionMetadata,
} from "./action-metadata.ts";

export type RegisteredActionHandler = GenericActionMetadata & {
  execute?: (campaign: CampaignState, request: CommitRequest, eventId: string) => DomainMutationResult;
};

const correspondence = new CorrespondenceService();
const documents = new DocumentService();
const scenes = new SceneService();
const tasks = new TaskService();
const calendar = new CalendarService();
const dependencies = new DependencyService();

const ACTION_EXECUTORS: Partial<Record<ActionHandlerId, NonNullable<RegisteredActionHandler["execute"]>>> = {
  sendMessage: (campaign, request, eventId) => correspondence.send(campaign, request, eventId),
  submitDocument: (campaign, request, eventId) => documents.submit(campaign, request, eventId),
  createTask: (campaign, request) => tasks.create(campaign, request),
  startScene: (campaign, request) => scenes.start(campaign, request),
  sceneTurn: (campaign, request) => scenes.turn(campaign, request),
  closeScene: (campaign, request) => scenes.close(campaign, request),
  scheduleCalendar: (campaign, request) => calendar.schedule(campaign, request),
  rescheduleCalendar: (campaign, request) => calendar.reschedule(campaign, request),
  cancelCalendar: (campaign, request) => calendar.cancel(campaign, request),
  conductCalendar: (campaign, request) => calendar.conduct(campaign, request),
  requestDependency: (campaign, request, eventId) => dependencies.create(campaign, request, eventId),
  cancelDependency: (campaign, request) => dependencies.cancel(campaign, request),
};

class ActionHandlerRegistry {
  resolve(id: string): RegisteredActionHandler {
    const metadata = actionMetadataRegistry.resolve(id);
    return { ...metadata, execute: ACTION_EXECUTORS[id as ActionHandlerId] };
  }
}

export const actionHandlerRegistry = new ActionHandlerRegistry();
