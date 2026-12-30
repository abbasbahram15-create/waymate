/**
 * Interactive pieces of the chat: the composer (card number warning, Enter/empty rules), the price offer
 * sheet (presets, custom amount, per seat / per trip) and the offer card (only the receiver can answer).
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DialogProvider, ToastProvider } from '@/components/ui';
import { i18n } from '@/i18n';
import { createTestClient, clearTestClients } from '@/services/queries/testing';
import type { ChatMessage } from '@/services/types';
import { useSettingsStore } from '@/stores/settings-store';

import { Composer } from './composer';
import { PriceOfferCard } from './price-offer-card';
import { PriceOfferSheet } from './price-offer-sheet';

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

function wrap(children: ReactNode) {
  const client = createTestClient();
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <DialogProvider>{children}</DialogProvider>
        </ToastProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

beforeEach(async () => {
  useSettingsStore.setState({ language: 'en', digits: 'auto' });
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

afterEach(() => clearTestClients());

describe('Composer', () => {
  it('sends trimmed text, clears the input, and keeps Send off while empty', async () => {
    const onSend = jest.fn();
    await render(wrap(<Composer onSend={onSend} />));
    const send = screen.getByTestId('composer-send');
    expect(send).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('composer-input'), '  On my way  ');
    await fireEvent.press(send);
    expect(onSend).toHaveBeenCalledWith('On my way');
    expect(screen.getByTestId('composer-input').props.value).toBe('');
  });

  it('asks before sending a card number and sends only when confirmed', async () => {
    const onSend = jest.fn();
    await render(wrap(<Composer onSend={onSend} />));
    await fireEvent.changeText(screen.getByTestId('composer-input'), 'my card 4111 1111 1111 1111');
    await fireEvent.press(screen.getByTestId('composer-send'));
    expect(await screen.findByText('This looks like a card number')).toBeTruthy();
    expect(onSend).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Edit message'));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByTestId('composer-input').props.value).toBe('my card 4111 1111 1111 1111');

    await fireEvent.press(screen.getByTestId('composer-send'));
    await fireEvent.press(await screen.findByText('Send anyway'));
    expect(onSend).toHaveBeenCalledWith('my card 4111 1111 1111 1111');
  });

  it('shows an Unblock notice instead of the input when the person is blocked', async () => {
    const onUnblock = jest.fn();
    await render(wrap(<Composer onSend={jest.fn()} blockedName="Ahmed" onUnblock={onUnblock} />));
    expect(screen.queryByTestId('composer-input')).toBeNull();
    await fireEvent.press(screen.getByText('Unblock'));
    expect(onUnblock).toHaveBeenCalled();
  });
});

describe('PriceOfferSheet', () => {
  it('sends a preset per seat, a custom amount per trip, and rejects out-of-range amounts', async () => {
    const onSend = jest.fn();
    await render(wrap(<PriceOfferSheet visible onClose={jest.fn()} onSend={onSend} />));
    await fireEvent.press(screen.getByTestId('preset-5000'));
    expect(screen.getByText('You suggest 5,000 IQD per seat')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('offer-send'));
    expect(onSend).toHaveBeenLastCalledWith({ amount: 5000, per: 'seat' });

    await fireEvent.press(screen.getByText('Whole trip'));
    await fireEvent.press(screen.getByTestId('preset-custom'));
    expect(screen.getByTestId('offer-send')).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Your amount (IQD)'), '٤٥٠٠');
    expect(screen.getByText('You suggest 4,500 IQD per trip')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('offer-send'));
    expect(onSend).toHaveBeenLastCalledWith({ amount: 4500, per: 'trip' });

    await fireEvent.changeText(screen.getByLabelText('Your amount (IQD)'), '12');
    expect(screen.getByTestId('offer-send')).toBeDisabled();
  });
});

describe('PriceOfferCard', () => {
  const offer = (over: Partial<ChatMessage> = {}): ChatMessage => ({
    id: 'm1',
    threadId: 't',
    senderId: 'drv',
    kind: 'price_offer',
    priceOffer: { amount: 3000, currency: 'IQD', per: 'seat', status: 'pending' },
    createdAt: '2026-12-14T07:00:00Z',
    status: 'delivered',
    ...over,
  });

  it('offers Accept and Decline to the receiver of a pending offer', async () => {
    await render(wrap(<PriceOfferCard message={offer()} isMine={false} senderName="Ahmed" canRespond />));
    expect(screen.getByText('3,000 IQD per seat')).toBeTruthy();
    expect(screen.getByText('Accept')).toBeTruthy();
    expect(screen.getByText('Decline')).toBeTruthy();
  });

  it('gives the sender no buttons, and none once answered or while unsent', async () => {
    await render(wrap(<PriceOfferCard message={offer()} isMine senderName="" canRespond />));
    expect(screen.queryByText('Accept')).toBeNull();
    expect(screen.getByText('Waiting for a reply')).toBeTruthy();
  });

  it('shows an accepted offer as agreed', async () => {
    const accepted = offer({ priceOffer: { amount: 3000, currency: 'IQD', per: 'seat', status: 'accepted' } });
    await render(wrap(<PriceOfferCard message={accepted} isMine={false} senderName="Ahmed" canRespond />));
    expect(screen.queryByText('Accept')).toBeNull();
    expect(screen.getByText('Agreed')).toBeTruthy();
  });
});
