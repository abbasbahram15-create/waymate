/**
 * Fallback for a render error in any route (exported as `ErrorBoundary` from the root layout, which is the
 * expo-router contract). It brings its own providers because the error may have unmounted the app's.
 */
import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';

import { ErrorState, Screen } from '@/components/ui';
import { AppProviders } from '@/providers/app-providers';
import { logger } from '@/utils/logger';

export function RouteError({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    logger.error('route render error', { name: error.name, message: error.message });
  }, [error]);
  return (
    <AppProviders>
      <Screen>
        <ErrorState onRetry={() => void retry()} />
      </Screen>
    </AppProviders>
  );
}
