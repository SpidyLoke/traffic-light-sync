import { bandFor } from './bands';
import { fitSignal, type Fit, type FitInterval, type FitObservation, type FitOptions } from './model/fit';
import type { Direction, Observation, Settings, TimeBand } from './types';

// A "signal" is one light seen from one direction of travel. Each signal gets an
// independent model per time band.

export const ALL_BANDS = '__all__';

export const signalKey = (lightId: string, dir: Direction) => `${lightId}|${dir}`;
export const fitKey = (lightId: string, dir: Direction, bandId: string) => `${lightId}|${dir}|${bandId}`;

export function fitOptions(s: Settings): FitOptions {
  return { minCycle: s.minCycleS, maxCycle: s.maxCycleS, step: s.cycleStepS, tolerance: s.toleranceS };
}

export function toFitObs(o: Observation, s: Settings): FitObservation {
  const lag = o.kind === 'turnedGreen' || o.kind === 'turnedRed' ? s.reactionLagS : 0;
  return { id: o.id, kind: o.kind, t: o.t / 1000 - lag };
}

/** Taps at the same light and direction closer together than this belong to one stop. */
const SAME_STOP_MS = 4 * 60 * 1000;

/**
 * Phase durations measured within single stops. For each change tap, look back through the same stop
 * to the previous change (an exact phase length) or, failing that, the earliest "Already" tap of the
 * opposite colour (a minimum). `obs` must all be one light and direction.
 */
export function deriveIntervals(obs: Observation[], s: Settings): FitInterval[] {
  const sorted = [...obs].sort((a, b) => a.t - b.t);
  const out: FitInterval[] = [];
  const t = (o: Observation) => toFitObs(o, s).t;
  sorted.forEach((o, j) => {
    if (o.kind !== 'turnedGreen' && o.kind !== 'turnedRed') return;
    const before = o.kind === 'turnedGreen' ? 'turnedRed' : 'turnedGreen';
    const already = o.kind === 'turnedGreen' ? 'alreadyRed' : 'alreadyGreen';
    let earliestAlready: Observation | null = null;
    for (let i = j - 1; i >= 0; i--) {
      const p = sorted[i];
      if (sorted[i + 1].t - p.t > SAME_STOP_MS) break;
      if (p.kind === before) {
        out.push({ kind: o.kind === 'turnedGreen' ? 'red' : 'green', s: t(o) - t(p) });
        return;
      }
      if (p.kind === o.kind) break; // an earlier identical change: a different cycle
      if (p.kind === already) earliestAlready = p;
    }
    if (earliestAlready) out.push({ kind: o.kind === 'turnedGreen' ? 'redAtLeast' : 'greenAtLeast', s: t(o) - t(earliestAlready) });
  });
  // A gap shorter than a second is a double tap, not a phase.
  return out.filter((k) => k.s >= 1);
}

const cache = new Map<string, { sig: string; fit: Fit }>();

function cachedFit(key: string, obs: Observation[], s: Settings): Fit {
  const opt = fitOptions(s);
  const sig = `${JSON.stringify(opt)}|${s.reactionLagS}|${obs.map((o) => `${o.id}:${o.t}:${o.kind}`).join(',')}`;
  const hit = cache.get(key);
  if (hit && hit.sig === sig) return hit.fit;
  const fit = fitSignal(
    obs.map((o) => toFitObs(o, s)),
    opt,
    deriveIntervals(obs, s),
  );
  cache.set(key, { sig, fit });
  return fit;
}

/** Observations usable for fitting: live, with a known direction. */
export function groupObservations(observations: Observation[], bands: TimeBand[]) {
  const groups = new Map<string, Observation[]>();
  for (const o of observations) {
    if (o.deletedAt || !o.direction) continue;
    const key = fitKey(o.lightId, o.direction, bandFor(bands, o.t).id);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(o);
  }
  return groups;
}

export function getFit(
  groups: Map<string, Observation[]>,
  lightId: string,
  dir: Direction,
  bandId: string,
  s: Settings,
): Fit {
  const key = fitKey(lightId, dir, bandId);
  return cachedFit(key, groups.get(key) ?? [], s);
}

/** A fit across every band, for comparison in the debug view. */
export function getCombinedFit(observations: Observation[], lightId: string, dir: Direction, s: Settings): Fit {
  const obs = observations.filter((o) => !o.deletedAt && o.lightId === lightId && o.direction === dir);
  return cachedFit(fitKey(lightId, dir, ALL_BANDS), obs, s);
}
