import { hapticCue, shouldPulse } from './haptic-cues';

describe('hapticCue', () => {
  it('a single tap when crossing 300 m', () => expect(hapticCue(320, 290)).toBe('single'));
  it('nothing between thresholds', () => expect(hapticCue(290, 280)).toBeNull());
  it('a double tap when crossing 50 m', () => expect(hapticCue(60, 45)).toBe('double'));
  it('fires once: staying under a threshold is silent', () => {
    expect(hapticCue(45, 40)).toBeNull();
    expect(hapticCue(280, 270)).toBeNull();
  });
  it('a big jump over both gives the closest cue', () => expect(hapticCue(400, 40)).toBe('double'));
});

describe('shouldPulse', () => {
  it('pulses under 100 m', () => {
    expect(shouldPulse(99)).toBe(true);
    expect(shouldPulse(100)).toBe(false);
  });
});
