import type { ReactNode } from 'react';

import { ActionSheetProvider } from './action-sheet';
import { ConfirmProvider } from './confirm-dialog';
import { PromptProvider } from './prompt-sheet';

/** Hosts `useConfirm`, `usePrompt` and `useActionSheet`. Mount once, inside ThemeProvider and SafeAreaProvider. */
export function DialogProvider({ children }: { children: ReactNode }) {
  return (
    <ConfirmProvider>
      <PromptProvider>
        <ActionSheetProvider>{children}</ActionSheetProvider>
      </PromptProvider>
    </ConfirmProvider>
  );
}
