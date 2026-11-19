import { angleDiff, bearingDeg, distanceM, type LatLng } from './geo';
import { directionFromHeading, orderedLights, projectOntoRoad, tangentAt, type RoadPosition } from './road';
import type { Direction, Light, Road } from './types';

export interface Snap {
  light: Light;
  road: Road;
  chain: Light[];
  index: number;
  distance: number;
}

export function nearestLight(lights: Light[], roads: Road[], p: LatLng): Snap | null {
  let best: Snap | null = null;
  for (const road of roads) {
    const chain = orderedLights(lights, road.id);
    chain.forEach((light, index) => {
      const d = distanceM(p, light);
      if (!best || d < best.distance) best = { light, road, chain, index, distance: d };
    });
  }
  return best;
}

export type DirSource = 'manual' | 'heading' | 'position' | 'single' | 'none';
export type DirOverride = 'auto' | Direction;

const HEADING_MAX_AGE = 3 * 60 * 1000;

export function headingFresh(headingAt: number | null, now: number) {
  return headingAt != null && now - headingAt < HEADING_MAX_AGE;
}

/** Which way you're travelling at a snapped light. */
export function directionAtLight(
  snap: Snap,
  p: LatLng & { accuracy?: number },
  heading: number | null,
  headingAt: number | null,
  now: number,
  override: DirOverride,
): { dir: Direction | null; source: DirSource } {
  const { light, chain, index, road } = snap;
  const enabled = (['fwd', 'rev'] as const).filter((d) => light.directions[d]);
  if (override !== 'auto') return { dir: override, source: 'manual' };
  if (enabled.length === 1) return { dir: enabled[0], source: 'single' };
  const tangent = tangentAt(chain, index);
  if (tangent == null) return { dir: null, source: 'none' };
  if (heading != null && headingFresh(headingAt, now)) return { dir: directionFromHeading(tangent, heading), source: 'heading' };
  // Fallback: which side of the light you're queued on.
  const pos = projectOntoRoad(road, chain, p);
  if (pos) {
    const delta = pos.along - pos.lightAlong[index];
    if (Math.abs(delta) > Math.max(12, p.accuracy ?? 0)) return { dir: delta < 0 ? 'fwd' : 'rev', source: 'position' };
  }
  return { dir: null, source: 'none' };
}

/** The road you're on (closest line through its lights). */
export function locateOnRoads(lights: Light[], roads: Road[], p: LatLng): RoadPosition | null {
  let best: RoadPosition | null = null;
  for (const road of roads) {
    const pos = projectOntoRoad(road, orderedLights(lights, road.id), p);
    if (pos && (!best || pos.lateral < best.lateral)) best = pos;
  }
  return best;
}

export interface AheadLight {
  light: Light;
  index: number;
  road: Road;
  chain: Light[];
  /** Your direction of travel as seen by this light (which of its two signals applies). */
  dir: Direction;
  /** Distance still to go, metres. 0 once you're at or past the pin. */
  distance: number;
  /** Signed distance along your heading: negative for a light you've just passed. Used for ordering. */
  along: number;
}

/** How far ahead of your heading a light may be off-axis and still count as ahead (bends, lane offset). */
const AHEAD_CONE_DEG = 75;
const MAX_LOOKAHEAD_M = 5000;

/**
 * Lights ahead of you, nearest first, judged from your actual heading and each light's position.
 * This does not depend on the lights' order along the road, so a mis-ordered light or a bend between
 * pins can't make a light behind you look ahead. A light you've passed stays first ("current") until
 * you're `passBufferM` beyond its pin, because pins are often a few metres before the stop line.
 */
export function lightsAheadByHeading(
  lights: Light[],
  roads: Road[],
  me: LatLng,
  heading: number,
  passBufferM: number,
  override: DirOverride,
): AheadLight[] {
  const out: AheadLight[] = [];
  for (const road of roads) {
    const chain = orderedLights(lights, road.id);
    chain.forEach((light, index) => {
      const d = distanceM(me, light);
      if (d > MAX_LOOKAHEAD_M) return;
      const off = angleDiff(heading, bearingDeg(me, light));
      if (off > AHEAD_CONE_DEG && d > passBufferM) return;
      const along = d * Math.cos((off * Math.PI) / 180);
      if (along < -passBufferM) return;
      // Same rule Capture uses to label taps, so predictions read the matching signal.
      let dir: Direction;
      if (override !== 'auto') dir = override;
      else {
        const tangent = tangentAt(chain, index);
        if (tangent != null) dir = directionFromHeading(tangent, heading);
        else dir = light.directions.fwd ? 'fwd' : 'rev';
      }
      if (!light.directions[dir]) return;
      out.push({ light, index, road, chain, dir, distance: along <= 0 ? 0 : d, along });
    });
  }
  return out.sort((a, b) => a.along - b.along);
}

/** Fallback when there's no heading yet but you've picked a direction: order along the road's chain. */
export function lightsAhead(pos: RoadPosition, dir: Direction, passBufferM: number): AheadLight[] {
  const out: AheadLight[] = [];
  pos.chain.forEach((light, index) => {
    if (!light.directions[dir]) return;
    const d = dir === 'fwd' ? pos.lightAlong[index] - pos.along : pos.along - pos.lightAlong[index];
    if (d > -passBufferM) out.push({ light, index, road: pos.road, chain: pos.chain, dir, distance: Math.max(0, d), along: d });
  });
  return out.sort((a, b) => a.along - b.along);
}
