import { describe, expect, it } from 'vitest';
import { offset, type LatLng } from './geo';
import { lightsAheadByHeading } from './locate';
import type { Light, Road } from './types';

const road: Road = { id: 'r', name: 'Road', createdAt: 0, updatedAt: 0 };
const O: LatLng = { lat: 4.38, lng: 100.97 };
const NORTH = 0;

function light(id: string, metresNorth: number, order: number): Light {
  const p = offset(O, NORTH, metresNorth);
  return { id, roadId: 'r', name: id, lat: p.lat, lng: p.lng, order, directions: { fwd: true, rev: true }, createdAt: 0, updatedAt: 0 };
}
const at = (m: number, sideways = 0) => offset(offset(O, NORTH, m), 90, sideways);
const ids = (xs: { light: Light }[]) => xs.map((x) => x.light.id);

describe('lightsAheadByHeading', () => {
  // Home at 0 m, UTP at 400 m, Next at 900 m, in the right order.
  const lights = [light('Home', 0, 0), light('UTP', 400, 1), light('Next', 900, 2)];

  it('keeps the light current while stopped past its pin (pin before the stop line)', () => {
    const r = lightsAheadByHeading(lights, [road], at(415, 3), NORTH, 30, 'auto');
    expect(ids(r)[0]).toBe('UTP');
    expect(r[0].distance).toBe(0);
    expect(r[0].dir).toBe('fwd');
  });

  it('moves on to the next light once well past', () => {
    const r = lightsAheadByHeading(lights, [road], at(450), NORTH, 30, 'auto');
    expect(ids(r)).toEqual(['Next']);
  });

  it('never shows a light behind you, even if the road order is wrong', () => {
    // UTP was registered last and slotted at the end of the chain by mistake.
    const misordered = [light('Home', 0, 0), light('Next', 900, 1), light('UTP', 400, 2)];
    const r = lightsAheadByHeading(misordered, [road], at(450), NORTH, 30, 'auto');
    expect(ids(r)).toEqual(['Next']);
  });

  it('reads the reverse signal when driving the other way', () => {
    const r = lightsAheadByHeading(lights, [road], at(600), 180, 30, 'auto');
    expect(ids(r)).toEqual(['UTP', 'Home']);
    expect(r.every((x) => x.dir === 'rev')).toBe(true);
  });

  it('still finds a light round a gentle bend', () => {
    const bend = [light('Home', 0, 0), { ...light('Bend', 0, 1), ...(() => { const p = offset(at(300), 60, 200); return { lat: p.lat, lng: p.lng }; })() }];
    const r = lightsAheadByHeading(bend, [road], at(300), 30, 30, 'auto');
    expect(ids(r)).toEqual(['Bend']);
  });
});
