export const REGISTERED_MODULE_RENDERERS = [
  "home",
  "inbox",
  "task_queue",
  "matter_workspace",
  "people",
  "calendar",
  "files",
  "timeline",
  "director",
  "knowledge",
  "world",
  "generic",
] as const;

export type ModuleRendererId = (typeof REGISTERED_MODULE_RENDERERS)[number];

export function isRegisteredModuleRenderer(value: string): value is ModuleRendererId {
  return REGISTERED_MODULE_RENDERERS.includes(value as ModuleRendererId);
}
