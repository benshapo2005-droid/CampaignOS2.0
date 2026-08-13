import { validateActionCommand } from "../rules/action-validation.ts";
import type { ActionValidationContext } from "../rules/types.ts";

const ACTION_VALIDATORS = {
  default: validateActionCommand,
} satisfies Record<string, (context: ActionValidationContext) => void>;

export type ActionValidatorId = keyof typeof ACTION_VALIDATORS;

class ActionValidatorRegistry {
  evaluate(id: string, context: ActionValidationContext) {
    const validator = ACTION_VALIDATORS[id as ActionValidatorId];
    if (!validator) throw new Error(`No action validator is registered for ${id}`);
    validator(context);
  }

  isRegistered(id: string): id is ActionValidatorId {
    return id in ACTION_VALIDATORS;
  }
}

export const actionValidatorRegistry = new ActionValidatorRegistry();
