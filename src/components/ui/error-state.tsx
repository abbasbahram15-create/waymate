import { useTranslation } from 'react-i18next';
import type { StyleProp, ViewStyle } from 'react-native';

import { isServiceError } from '@/services/contracts';
import type { ServiceErrorCode } from '@/services/types';

import { EmptyState } from './empty-state';

export interface ErrorStateProps {
  error?: unknown;
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function errorCodeOf(error: unknown): ServiceErrorCode {
  return isServiceError(error) ? error.code : 'unknown';
}

/** Plain message for the error (`errors:<code>`) and a Retry button. `network` gets the offline wording. */
export function ErrorState({ error, onRetry, style }: ErrorStateProps) {
  const { t } = useTranslation('errors');
  const { t: tc } = useTranslation('common');
  const code = errorCodeOf(error);
  const offline = code === 'network';
  return (
    <EmptyState
      illustration={offline ? 'offline' : 'error'}
      title={offline ? t('title.offline') : t('title.generic')}
      message={t(code)}
      action={onRetry ? { label: tc('actions.retry'), onPress: onRetry } : undefined}
      style={style}
    />
  );
}
