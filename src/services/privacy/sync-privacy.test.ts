import { services } from '@/services';
import { useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';

import { ServiceError } from '../contracts';
import { startPrivacySync } from './sync-privacy';

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('startPrivacySync', () => {
  let spy: jest.SpyInstance;
  let stop: (() => void) | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    spy = jest.spyOn(services.profile, 'updateMe').mockResolvedValue({} as never);
    useSessionStore.getState().setSignedOut();
    useSettingsStore.setState({ hydrated: true });
    useSettingsStore.getState().setPrivacy({ visibility: 'visible', shareDriverArea: true });
  });
  afterEach(() => {
    stop?.();
    stop = undefined;
    spy.mockRestore();
    jest.useRealTimers();
  });

  it('sends my choice once signed in, then only when it changes', async () => {
    stop = startPrivacySync();
    await flush();
    expect(spy).not.toHaveBeenCalled();

    useSessionStore.getState().setSignedIn('u1');
    await flush();
    expect(spy).toHaveBeenCalledWith({ visibility: 'visible', shareDriverArea: true });

    // Nothing new to say: no request.
    useSettingsStore.getState().setPrivacy({ visibility: 'visible' });
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);

    useSettingsStore.getState().setPrivacy({ visibility: 'ghost' });
    await flush();
    expect(spy).toHaveBeenLastCalledWith({ visibility: 'ghost', shareDriverArea: true });

    useSettingsStore.getState().setPrivacy({ shareDriverArea: false });
    await flush();
    expect(spy).toHaveBeenLastCalledWith({ visibility: 'ghost', shareDriverArea: false });
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('sends again for another account and waits for the settings to load', async () => {
    useSettingsStore.setState({ hydrated: false });
    useSessionStore.getState().setSignedIn('u1');
    stop = startPrivacySync();
    await flush();
    expect(spy).not.toHaveBeenCalled();

    useSettingsStore.setState({ hydrated: true });
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);

    useSessionStore.getState().setSignedOut();
    useSessionStore.getState().setSignedIn('u2');
    await flush();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('retries a failed send later, and sends the newest choice', async () => {
    spy.mockRejectedValueOnce(new ServiceError('network', 'offline'));
    useSessionStore.getState().setSignedIn('u1');
    stop = startPrivacySync(1000);
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);

    useSettingsStore.getState().setPrivacy({ visibility: 'anonymous' });
    await flush();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenLastCalledWith({ visibility: 'anonymous', shareDriverArea: true });

    jest.advanceTimersByTime(1000);
    await flush();
    // The change already went through: the retry finds nothing new to send.
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('sends a change made while the first send is still on its way', async () => {
    let finish: () => void = () => undefined;
    spy.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve({} as never))));
    useSessionStore.getState().setSignedIn('u1');
    stop = startPrivacySync();
    await flush();
    useSettingsStore.getState().setPrivacy({ visibility: 'ghost' });
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);

    finish();
    await flush();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenLastCalledWith({ visibility: 'ghost', shareDriverArea: true });
  });
});
