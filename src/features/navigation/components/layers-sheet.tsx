import { useTranslation } from 'react-i18next';

import { Sheet, SwitchRow } from '@/components/ui';
import { useSettingsStore } from '@/stores/settings-store';

export interface LayersSheetProps {
  visible: boolean;
  onClose: () => void;
}

/** Traffic, road reports and nearby users: each layer on or off, saved in the settings. */
export function LayersSheet({ visible, onClose }: LayersSheetProps) {
  const { t } = useTranslation('drive');
  const map = useSettingsStore((s) => s.map);
  const setMap = useSettingsStore((s) => s.setMap);
  return (
    <Sheet visible={visible} onClose={onClose} title={t('layers.title')} testID="layers-sheet">
      <SwitchRow
        title={t('layers.traffic')}
        subtitle={t('layers.trafficHint')}
        icon={{ name: 'git-network-outline' }}
        value={map.showTraffic}
        onValueChange={(showTraffic) => setMap({ showTraffic })}
      />
      <SwitchRow
        title={t('layers.reports')}
        subtitle={t('layers.reportsHint')}
        icon={{ name: 'alert-circle-outline' }}
        value={map.showReports}
        onValueChange={(showReports) => setMap({ showReports })}
      />
      <SwitchRow
        title={t('layers.nearby')}
        subtitle={t('layers.nearbyHint')}
        icon={{ name: 'people-outline' }}
        value={map.showNearby}
        onValueChange={(showNearby) => setMap({ showNearby })}
      />
    </Sheet>
  );
}
