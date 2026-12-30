/**
 * The sign-in attempt in progress (phone -> verify). Memory only: a restart goes back to the phone screen,
 * and nothing here is ever written to disk.
 */
import { create } from 'zustand';

import type { OtpChannel } from '@/services/types';

export interface PendingLogin {
  /** E.164. */
  phone: string;
  requestId: string;
  /** How the code was sent; undefined when the service did not say (neutral wording). */
  channel?: OtpChannel;
  /** DEMO ONLY. */
  demoCode?: string;
  /** Epoch ms when "Resend" becomes available. */
  resendAt: number;
  /** Epoch ms when a code expires. */
  expiresAt: number;
  /** Epoch ms the 15-minute lockout ends (0 = not locked). */
  lockedUntil: number;
}

interface OnboardingState {
  /** What the user typed in the phone field (national format), kept when going back from verify. */
  phoneInput: string;
  pending: PendingLogin | null;
  setPhoneInput(value: string): void;
  setPending(pending: PendingLogin | null): void;
  lock(until: number): void;
  reset(): void;
}

export const useOnboardingStore = create<OnboardingState>()((set) => ({
  phoneInput: '',
  pending: null,
  setPhoneInput: (phoneInput) => set({ phoneInput }),
  setPending: (pending) => set({ pending }),
  lock: (until) => set((s) => (s.pending ? { pending: { ...s.pending, lockedUntil: until } } : s)),
  reset: () => set({ phoneInput: '', pending: null }),
}));

/** Builds the pending login from a `requestCode` result. */
export function pendingFromRequest(
  phone: string,
  result: { requestId: string; expiresInS: number; resendInS: number; channel?: OtpChannel; demoCode?: string },
  now: number,
  lockedUntil = 0,
): PendingLogin {
  return {
    phone,
    requestId: result.requestId,
    channel: result.channel,
    demoCode: result.demoCode,
    resendAt: now + result.resendInS * 1000,
    expiresAt: now + result.expiresInS * 1000,
    lockedUntil,
  };
}
