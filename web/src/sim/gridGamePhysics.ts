// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { powerGridOdeDrift } from "./powerGridRk4";

export interface GameLevel {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly badge: string;
  readonly targetQ: number;
  readonly maxSliderQ: number;
  readonly timeLimitSec: number;
  readonly holdRequiredSec: number;
  readonly threeStarSec: number;
  readonly twoStarSec: number;
  readonly noise: number;
  readonly seed: number;
  readonly briefing: string;
}

export const Q_BASE = 5.0;
export const Q_STATIC_FOLD = 10.34;
export const V_INITIAL = 1.51506595;
export const V_BLACKOUT_THRESHOLD = 0.45;
export const MODEL_TIME_PER_REAL_SEC = 0.015;
export const DT_MAX_SUBSTEP = 0.0005;
export const SAMPLE_INTERVAL_SEC = 0.05;
export const ROLLING_WINDOW = 28;
export const MAX_TRACE_POINTS = 260;

export const INIT_ODE_STATE: readonly [number, number, number, number] = [
  0.0695047955,
  0.0,
  -0.0923121198,
  V_INITIAL,
];

export const GAME_LEVELS: readonly GameLevel[] = [
  {
    id: "heatwave",
    number: 1,
    name: "Afternoon Heatwave",
    badge: "9.50 p.u. target",
    targetQ: 9.5,
    maxSliderQ: 10.6,
    timeLimitSec: 14.0,
    holdRequiredSec: 1.4,
    threeStarSec: 7.5,
    twoStarSec: 10.5,
    noise: 0.008,
    seed: 101,
    briefing:
      "Power up city cooling from 5.00 to 9.50 p.u. (well below the 10.34 cliff). Slamming the lever too fast triggers a rate-induced blackout.",
  },
  {
    id: "razor-margin",
    number: 2,
    name: "Evening Peak",
    badge: "10.05 p.u. target",
    targetQ: 10.05,
    maxSliderQ: 10.6,
    timeLimitSec: 16.0,
    holdRequiredSec: 1.4,
    threeStarSec: 9.5,
    twoStarSec: 13.0,
    noise: 0.012,
    seed: 202,
    briefing:
      "Push demand to 10.05 p.u. right beneath the 10.34 static cliff. Watch the AR1 radar and pause briefly whenever voltage dips near 1.05 p.u.",
  },
  {
    id: "storm-gusts",
    number: 3,
    name: "Storm Wind Gusts",
    badge: "10.18 p.u. + gusts",
    targetQ: 10.18,
    maxSliderQ: 10.6,
    timeLimitSec: 18.0,
    holdRequiredSec: 1.4,
    threeStarSec: 11.0,
    twoStarSec: 14.5,
    noise: 0.03,
    seed: 303,
    briefing:
      "Reach 10.18 p.u. through live stochastic wind-farm gusts while classic variance alarms stay flat.",
  },
];

export function getLevelById(levelId: string): GameLevel {
  return GAME_LEVELS.find((lvl) => lvl.id === levelId) ?? GAME_LEVELS[0];
}

function nextRng(state: number): { value: number; nextState: number } {
  const nextState = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

export function sampleStandardNormal(state: number): { z: number; nextState: number } {
  const r1 = nextRng(state);
  const r2 = nextRng(r1.nextState);
  const u1 = Math.max(1e-12, r1.value);
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * r2.value);
  return { z, nextState: r2.nextState };
}

export { powerGridOdeDrift as odeDrift };

export function computeWindowStats(windowVals: readonly number[]): {
  ar1: number | null;
  normVar: number;
} {
  const n = windowVals.length;
  if (n < 8) return { ar1: null, normVar: 0 };

  let mean = 0;
  let tNorm = 0;
  const tCentered = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    mean += windowVals[i];
    const ti = i - (n - 1) / 2;
    tCentered[i] = ti;
    tNorm += ti * ti;
  }
  mean /= n;

  let slopeNum = 0;
  for (let i = 0; i < n; i++) {
    slopeNum += (windowVals[i] - mean) * tCentered[i];
  }
  const slope = tNorm > 0 ? slopeNum / tNorm : 0;

  const resid = new Array<number>(n);
  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const r = windowVals[i] - mean - slope * tCentered[i];
    resid[i] = r;
    varSum += r * r;
  }
  const rawVar = varSum / n;
  const normVar = Math.max(0, Math.min(1, rawVar / 0.015));

  const m = n - 1;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < m; i++) {
    mx += resid[i];
    my += resid[i + 1];
  }
  mx /= m;
  my /= m;

  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < m; i++) {
    const dx = resid[i] - mx;
    const dy = resid[i + 1] - my;
    sxx += dx * dx;
    sxy += dx * dy;
  }
  const ar1 = sxx > 1e-16 ? Math.max(-0.5, Math.min(1.0, sxy / sxx)) : null;
  return { ar1, normVar };
}

export function estimateSteadyVoltage(q1: number): number {
  if (q1 >= Q_STATIC_FOLD) return 0.88;
  const frac = Math.max(0, (q1 - Q_BASE) / (Q_STATIC_FOLD - Q_BASE));
  return V_INITIAL - 0.56 * Math.pow(frac, 1.35);
}
