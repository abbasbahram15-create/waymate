import { i18n } from '@/i18n';

import type { Instruction } from '../engine/instructions';

/** The instruction in the current language. (Keys are built from the step, so they are typed as strings.) */
export function translateInstruction(instruction: Instruction): string {
  const translate = i18n.t as unknown as (key: string, options?: Record<string, string | number>) => string;
  return translate(instruction.key, instruction.params);
}
