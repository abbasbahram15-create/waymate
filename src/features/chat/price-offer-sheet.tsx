import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, Chip, SegmentedControl, Sheet, Text, TextField } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { parseIntLoose } from '@/utils/digits';
import { spacing } from '@/theme/tokens';

import { MAX_OFFER, MIN_OFFER, OFFER_CURRENCY, PRICE_PRESETS } from './constants';
import { priceText } from './system-text';

export interface PriceOfferSheetProps {
  visible: boolean;
  onClose: () => void;
  onSend: (offer: { amount: number; per: 'seat' | 'trip' }) => void;
  /** First suggestion, e.g. the amount already agreed or the last offer. */
  initial?: { amount: number; per: 'seat' | 'trip' };
}

type Choice = number | 'custom';

/** Pick an amount (IQD presets or your own) and whether it is per seat or for the whole trip. */
export function PriceOfferSheet({ visible, onClose, onSend, initial }: PriceOfferSheetProps) {
  const { t } = useTranslation('chat');
  const f = useFormat();
  const [choice, setChoice] = useState<Choice>(initial?.amount ?? 3000);
  const [custom, setCustom] = useState('');
  const [per, setPer] = useState<'seat' | 'trip'>(initial?.per ?? 'seat');

  const customAmount = parseIntLoose(custom);
  const customValid = customAmount != null && customAmount >= MIN_OFFER && customAmount <= MAX_OFFER;
  const customError = choice === 'custom' && custom.length > 0 && !customValid ? t('offer.customError', { min: f.number(MIN_OFFER), max: f.number(MAX_OFFER) }) : null;
  const amount = choice === 'custom' ? (customValid ? customAmount : null) : choice;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('offer.sheetTitle')}
      snap="auto"
      footer={
        <Button
          title={t('offer.send')}
          icon={{ name: 'pricetag' }}
          disabled={amount == null}
          onPress={() => {
            if (amount == null) return;
            onSend({ amount, per });
            onClose();
          }}
          testID="offer-send"
        />
      }
    >
      <Text variant="callout" color="textSecondary">
        {t('offer.presets')}
      </Text>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {PRICE_PRESETS.map((p) => (
          <Chip key={p} label={f.number(p)} selected={choice === p} onPress={() => setChoice(p)} testID={`preset-${p}`} />
        ))}
        <Chip label={t('offer.custom')} selected={choice === 'custom'} onPress={() => setChoice('custom')} testID="preset-custom" />
      </View>
      {choice === 'custom' ? (
        <TextField
          label={t('offer.customLabel')}
          value={custom}
          onChangeText={setCustom}
          placeholder={t('offer.customPlaceholder')}
          keyboardType="number-pad"
          inputMode="numeric"
          direction="ltr"
          maxLength={7}
          error={customError}
          autoFocus
          testID="offer-custom"
        />
      ) : null}
      <View style={styles.per}>
        <Text variant="callout" color="textSecondary">
          {t('offer.per')}
        </Text>
        <SegmentedControl<'seat' | 'trip'>
          options={[
            { value: 'seat' as const, label: t('offer.perSeat') },
            { value: 'trip' as const, label: t('offer.perTrip') },
          ]}
          value={per}
          onChange={setPer}
        />
      </View>
      <Text variant="bodyStrong" align="center" accessibilityLiveRegion="polite">
        {amount != null ? t('offer.summary', { price: priceText(t, f, amount, per, OFFER_CURRENCY) }) : ' '}
      </Text>
      <Text variant="caption" color="textSecondary" align="center">
        {t('offer.note')}
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  per: { gap: spacing.xs },
});
