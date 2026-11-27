import { describe, expect, it } from 'vitest';
import { deriveIntervals } from './signals';
import { DEFAULT_SETTINGS, type Observation, type ObservationKind } from './types';

const o = (kind: ObservationKind, s: number): Observation => ({
  id: `${kind}${s}`, lightId: 'L', direction: 'fwd', kind, t: s * 1000, lat: 0, lng: 0, distanceM: 0,
  driverId: 'me', deviceId: 'd', createdAt: 0, updatedAt: 0,
});
const S = { ...DEFAULT_SETTINGS, reactionLagS: 0 };

describe('deriveIntervals', () => {
  it('measures a full red and a minimum wait within one stop', () => {
    expect(deriveIntervals([o('turnedRed', 100), o('turnedGreen', 218)], S)).toEqual([{ kind: 'red', s: 118 }]);
    expect(deriveIntervals([o('alreadyRed', 100), o('alreadyRed', 120), o('turnedGreen', 160)], S)).toEqual([{ kind: 'redAtLeast', s: 60 }]);
  });
  it('does not join taps from different stops', () => {
    expect(deriveIntervals([o('alreadyRed', 0), o('turnedGreen', 600)], S)).toEqual([]);
  });
});
