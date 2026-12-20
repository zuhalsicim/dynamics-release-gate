/**
 * Live browser-side RK4 solver for the Ritchie et al. (2023) 3-bus electrical
 * power grid rate-induced tipping model (Budd & Wilson 2002; Ajjarapu & Lee 1992).
 *
 * Mirrors tipbox/rate/power_grid.py (juannat7/tipbox#26) bit-for-bit so users
 * can drag demand surge (Q_shift) and ramp rate (r) across the critical
 * rate-induced boundary in real time alongside linearly detrended AR1 and
 * variance early-warning traces.
 */

export interface PowerGridParams {
  qShift: number;
  rate: number;
  noise: number;
  seed?: number;
}

export interface PowerGridSimResult {
  time: number[];
  voltage: number[];
  forcing: number[];
  ar1: (number | null)[];
  variance: (number | null)[];
  tipped: boolean;
  minVoltage: number;
  collapseTime: number | null;
}

// Exact Ritchie et al. (2023) / Budd & Wilson (2002) parameters
const M = 0.3;
const D_M = 0.05;
const P_M = 1.0;
const K_PW = 0.4;
const K_PV = 0.3;
const K_QW = -0.03;
const K_QV = -2.8;
const K_QV2 = 2.1;
const T_LOAD = 8.5;
const P_0 = 0.6;
const Q_0 = 1.3;
const P_1 = 5.0;
const V_M = 1.0;
const Y_M = 5.0;
const THETA_M = (-5.0 * Math.PI) / 180.0;
const V_0P = 2.5;
const Y_0P = 8.0;
const THETA_0P = (-12.0 * Math.PI) / 180.0;
const SIN_TM = Math.sin(THETA_M);
const COS_TM = Math.cos(THETA_M);
const SIN_T0 = Math.sin(THETA_0P);
const COS_T0 = Math.cos(THETA_0P);
const Q1_0 = 5.0;

// Exact steady-state equilibrium at Q1_0 = 5.0, P_1 = 5.0
const INIT_STATE: [number, number, number, number] = [
  0.0695047955,
  0.0,
  -0.0923121198,
  1.51506595,
];

function forcingRamp(t: number, rate: number, qShift: number): number {
  if (t >= 0.0) return Q1_0 + qShift;
  const arg = Math.min(Math.abs(rate * t), 500);
  return Q1_0 + qShift / Math.cosh(arg);
}

function drift(
  s: [number, number, number, number],
  q1: number
): [number, number, number, number] {
  const [dm, wm, d, V] = s;
  const v2 = V * V;
  const pL =
    -V_0P * V * Y_0P * Math.sin(d + THETA_0P) -
    V_M * V * Y_M * Math.sin(d - dm + THETA_M) +
    (Y_0P * SIN_T0 + Y_M * SIN_TM) * v2;
  const qL =
    V_0P * V * Y_0P * Math.cos(d + THETA_0P) +
    V_M * V * Y_M * Math.cos(d - dm + THETA_M) -
    (Y_0P * COS_T0 + Y_M * COS_TM) * v2;
  const pE = -V_M * V * Y_M * Math.sin(d - dm - THETA_M) - V_M * V_M * Y_M * SIN_TM;

  return [
    wm,
    (-D_M * wm + P_M - pE) / M,
    (-K_QV * V - K_QV2 * v2 + qL - Q_0 - q1) / K_QW,
    (K_PW * K_QV2 * v2 +
      (K_PW * K_QV - K_QW * K_PV) * V +
      K_PW * (Q_0 + q1 - qL) -
      K_QW * (P_0 + P_1 - pL)) /
      (T_LOAD * K_QW * K_PV),
  ];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalSampler(seed: number): () => number {
  const rand = mulberry32(seed);
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const val = spare;
      spare = null;
      return val;
    }
    const u1 = Math.max(1e-12, rand());
    const u2 = rand();
    const r = Math.sqrt(-2.0 * Math.log(u1));
    const theta = 2.0 * Math.PI * u2;
    spare = r * Math.sin(theta);
    return r * Math.cos(theta);
  };
}

/**
 * Trailing-window linearly detrended variance and lag-1 OLS slope (AR1),
 * matching tipbox.indicators (window = integer sample count).
 */
export function computeRollingIndicators(
  series: number[],
  window = 40
): { ar1: (number | null)[]; variance: (number | null)[] } {
  const n = series.length;
  const ar1: (number | null)[] = new Array(n).fill(null);
  const variance: (number | null)[] = new Array(n).fill(null);
  const win = Number.isFinite(window) ? Math.trunc(window) : 0;
  if (win < 4 || n < win) return { ar1, variance };

  const time = new Array(win);
  let timeNorm = 0;
  for (let i = 0; i < win; i++) {
    const ti = i - (win - 1) / 2;
    time[i] = ti;
    timeNorm += ti * ti;
  }

  for (let end = win - 1; end < n; end++) {
    const start = end - win + 1;
    let mean = 0;
    let allFinite = true;
    for (let i = 0; i < win; i++) {
      const v = series[start + i];
      if (!Number.isFinite(v)) {
        allFinite = false;
        break;
      }
      mean += v;
    }
    if (!allFinite) continue;
    mean /= win;

    let slopeNum = 0;
    for (let i = 0; i < win; i++) {
      slopeNum += (series[start + i] - mean) * time[i];
    }
    const slope = slopeNum / timeNorm;

    const resid = new Array(win);
    let varSum = 0;
    for (let i = 0; i < win; i++) {
      const r = series[start + i] - mean - slope * time[i];
      resid[i] = r;
      varSum += r * r;
    }
    const vVal = varSum / win;
    variance[end] = vVal;

    // Lag-1 OLS slope on detrended residuals
    const m = win - 1;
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
    ar1[end] = sxx > 1e-18 ? sxy / sxx : null;
  }

  return { ar1, variance };
}

export function simulatePowerGrid(params: PowerGridParams): PowerGridSimResult {
  const rawSeed = params.seed ?? 7;
  const qShift = Number.isFinite(params.qShift)
    ? Math.max(0.0, Math.min(20.0, params.qShift))
    : 4.5;
  const rate = Number.isFinite(params.rate)
    ? Math.max(0.1, Math.min(2000.0, params.rate))
    : 130.0;
  const noise = Number.isFinite(params.noise)
    ? Math.max(0.0, Math.min(1.0, params.noise))
    : 0.0;
  const seed = Number.isFinite(rawSeed) ? Math.trunc(rawSeed) : 7;
  const dtInner = 0.0005;
  const stride = 10; // Output spacing 0.005 -> 301 points on [-1.0, 0.5]
  const tStart = -1.0;
  const totalSteps = 3000;
  const sqrtDt = Math.sqrt(dtInner);
  const randn = normalSampler(seed);

  let state: [number, number, number, number] = [...INIT_STATE];
  let collapsed = false;
  let collapseTime: number | null = null;
  let minVoltage = state[3];

  const time: number[] = [tStart];
  const voltage: number[] = [state[3]];
  const forcing: number[] = [forcingRamp(tStart, rate, qShift)];

  for (let step = 0; step < totalSteps; step++) {
    const tCur = tStart + step * dtInner;
    const tMid = tCur + 0.5 * dtInner;
    const tNext = tCur + dtInner;

    if (!collapsed) {
      const qCur = forcingRamp(tCur, rate, qShift);
      const qMid = forcingRamp(tMid, rate, qShift);
      const qNext = forcingRamp(tNext, rate, qShift);

      const k1 = drift(state, qCur);
      const s2: [number, number, number, number] = [
        state[0] + 0.5 * dtInner * k1[0],
        state[1] + 0.5 * dtInner * k1[1],
        state[2] + 0.5 * dtInner * k1[2],
        state[3] + 0.5 * dtInner * k1[3],
      ];
      const k2 = drift(s2, qMid);
      const s3: [number, number, number, number] = [
        state[0] + 0.5 * dtInner * k2[0],
        state[1] + 0.5 * dtInner * k2[1],
        state[2] + 0.5 * dtInner * k2[2],
        state[3] + 0.5 * dtInner * k2[3],
      ];
      const k3 = drift(s3, qMid);
      const s4: [number, number, number, number] = [
        state[0] + dtInner * k3[0],
        state[1] + dtInner * k3[1],
        state[2] + dtInner * k3[2],
        state[3] + dtInner * k3[3],
      ];
      const k4 = drift(s4, qNext);

      const nxt: [number, number, number, number] = [
        state[0] + (dtInner / 6.0) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
        state[1] + (dtInner / 6.0) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]),
        state[2] + (dtInner / 6.0) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]),
        state[3] + (dtInner / 6.0) * (k1[3] + 2 * k2[3] + 2 * k3[3] + k4[3]),
      ];

      if (noise > 0) {
        nxt[1] += 0.05 * noise * sqrtDt * randn();
        nxt[2] += 0.02 * noise * sqrtDt * randn();
        nxt[3] += 0.05 * noise * sqrtDt * randn();
      }

      if (
        nxt[3] <= 0.0 ||
        !Number.isFinite(nxt[0]) ||
        !Number.isFinite(nxt[1]) ||
        !Number.isFinite(nxt[2]) ||
        !Number.isFinite(nxt[3])
      ) {
        collapsed = true;
        collapseTime = tNext;
        state = [state[0], state[1], state[2], 0.0];
      } else {
        state = nxt;
      }
    }

    if (state[3] < minVoltage) minVoltage = state[3];
    if ((step + 1) % stride === 0) {
      time.push(tNext);
      voltage.push(state[3]);
      forcing.push(forcingRamp(tNext, rate, qShift));
    }
  }

  const { ar1, variance } = computeRollingIndicators(voltage, 40);
  return {
    time,
    voltage,
    forcing,
    ar1,
    variance,
    tipped: minVoltage < 0.5,
    minVoltage,
    collapseTime,
  };
}
