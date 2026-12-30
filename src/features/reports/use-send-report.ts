import { useTranslation } from 'react-i18next';

import { useToast } from '@/components/ui';
import { useCreateReport, useRemoveReport } from '@/services/queries';
import type { NewReportInput } from '@/services/types';
import { haptic } from '@/utils/haptics';

import { UNDO_WINDOW_MS } from './report-format';

export interface SendReport {
  /** Sends a report and shows "Report sent · Undo" for 4 s. Never throws: failures become toasts. */
  send(input: NewReportInput): Promise<boolean>;
  sending: boolean;
}

function errorCode(error: unknown): string | null {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') return error.code;
  return null;
}

export function useSendReport(): SendReport {
  const { t } = useTranslation('reports');
  const toast = useToast();
  const create = useCreateReport();
  const remove = useRemoveReport();

  const send = async (input: NewReportInput): Promise<boolean> => {
    try {
      const report = await create.mutateAsync(input);
      const sentAt = Date.now();
      haptic('success');
      toast.show({
        message: t('toast.sent'),
        tone: 'success',
        durationMs: UNDO_WINDOW_MS,
        action: {
          label: t('toast.undo'),
          onPress: () => {
            // The undo is only honoured inside its window, even if a screen reader keeps the toast longer.
            if (Date.now() - sentAt > UNDO_WINDOW_MS) return;
            remove.mutate(report.id, { onSuccess: () => toast.show({ message: t('toast.undone'), tone: 'neutral' }) });
          },
        },
      });
      return true;
    } catch (error) {
      haptic('warning');
      const code = errorCode(error);
      toast.show({ message: code === 'rate_limited' ? t('toast.rateLimited') : t('toast.failed'), tone: 'warning' });
      return false;
    }
  };

  return { send, sending: create.isPending };
}
