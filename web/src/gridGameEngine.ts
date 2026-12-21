/**
 * Real-time interactive physics engine for the "Grid Operator: Beat the
 * Rate-Induced Blackout" game, backed directly by the Ritchie et al. (2023)
 * 3-bus electrical power grid 4D ODE/SDE (matching juannat7/tipbox#26).
 */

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

export type GameStatus = "ready" | "playing" | "won" | "blackout" | "timeout";
export type AutopilotMode = "off" | "fast-crash" | "smart-safe";

export interface TraceSample {
  readonly tSec: number;
  readonly voltage: number;
  readonly demandQ: number;
  readonly ar1: number | null;
  readonly normVar: number;
}

export interface GridGameState {
  readonly levelId: string;
  readonly status: GameStatus;
  readonly autopilot: AutopilotMode;
  readonly elapsedSec: number;
  readonly modelTime: number;
  readonly commandedQ: number;
  readonly maxCommandedQ: number;
  readonly odeState: readonly [number, number, number, number];
  readonly minVoltage: number;
  readonly holdProgressSec: number;
  readonly rotorAngleRad: number;
  readonly liveAr1: number | null;
  readonly liveNormVar: number;
  readonly strainPct: number;
  readonly stars: 0 | 1 | 2 | 3;
  readonly outcomeReason: string;
  readonly rngState: number;
  readonly sampleAccumSec: number;
  readonly voltageWindow: readonly number[];
  readonly trace: readonly TraceSample[];
}

export const Q_BASE = 5.0;
export const Q_STATIC_FOLD = 10.34; // Q1_0 (5.0) + Q_shift_fold (5.34)
export const V_INITIAL = 1.51506595;
export const V_BLACKOUT_THRESHOLD = 0.45;
export const MODEL_TIME_PER_REAL_SEC = 0.015;
const DT_MAX_SUBSTEP = 0.0005;
const SAMPLE_INTERVAL_SEC = 0.05;
const ROLLING_WINDOW = 28;
const MAX_TRACE_POINTS = 260;

// Exact Ritchie et al. (2023) / Budd & Wilson (2002) constants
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

const INIT_ODE_STATE: readonly [number, number, number, number] = [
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
      "Power up city cooling from 5.00 to 9.50 p.u. (well below the 10.34 cliff). Slamming the lever too fast triggers a rate-induced blackout!",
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

function sampleStandardNormal(state: number): { z: number; nextState: number } {
  const r1 = nextRng(state);
  const r2 = nextRng(r1.nextState);
  const u1 = Math.max(1e-12, r1.value);
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * r2.value);
  return { z, nextState: r2.nextState };
}

function odeDrift(
  s: readonly [number, number, number, number],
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
  const pE =
    -V_M * V * Y_M * Math.sin(d - dm - THETA_M) - V_M * V_M * Y_M * SIN_TM;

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

function computeWindowStats(windowVals: readonly number[]): {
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
  // Scale against a classical critical-slowing-down benchmark variance (0.015 p.u.^2)
  // so players see clearly that variance stays tiny (< 5%) before rate-induced collapse.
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

function estimateSteadyVoltage(q1: number): number {
  if (q1 >= Q_STATIC_FOLD) return 0.88;
  const frac = Math.max(0, (q1 - Q_BASE) / (Q_STATIC_FOLD - Q_BASE));
  return V_INITIAL - 0.56 * Math.pow(frac, 1.35);
}

export function createInitialGameState(
  levelId = GAME_LEVELS[0].id,
  autopilot: AutopilotMode = "off"
): GridGameState {
  const level = getLevelById(levelId);
  return {
    levelId: level.id,
    status: autopilot === "off" ? "ready" : "playing",
    autopilot,
    elapsedSec: 0,
    modelTime: 0,
    commandedQ: Q_BASE,
    maxCommandedQ: Q_BASE,
    odeState: [...INIT_ODE_STATE],
    minVoltage: V_INITIAL,
    holdProgressSec: 0,
    rotorAngleRad: 0,
    liveAr1: null,
    liveNormVar: 0,
    strainPct: 0,
    stars: 0,
    outcomeReason: "",
    rngState: level.seed >>> 0,
    sampleAccumSec: 0,
    voltageWindow: [V_INITIAL],
    trace: [
      {
        tSec: 0,
        voltage: V_INITIAL,
        demandQ: Q_BASE,
        ar1: null,
        normVar: 0,
      },
    ],
  };
}

export function computeAutopilotDemand(
  state: GridGameState,
  level: GameLevel,
  realDtSec: number
): number {
  if (state.autopilot === "fast-crash") {
    // Slam from 5.0 to targetQ in ~1.1 seconds -> triggers rate-induced blackout
    const speed = (level.targetQ - Q_BASE) / 1.1;
    return Math.min(level.targetQ, state.commandedQ + speed * realDtSec);
  }
  if (state.autopilot === "smart-safe") {
    // Smooth strain-aware controller: pauses ramp whenever grid strain climbs
    const baseSpeed = (level.targetQ - Q_BASE) / 6.2;
    const throttleScale =
      state.strainPct > 65 ? 0.0 : state.strainPct > 40 ? 0.38 : 1.0;
    return Math.min(
      level.targetQ,
      state.commandedQ + baseSpeed * throttleScale * realDtSec
    );
  }
  return state.commandedQ;
}

export function stepGridGame(
  prev: GridGameState,
  rawCommandedQ: number,
  rawRealDtSec: number
): GridGameState {
  if (
    prev.status === "won" ||
    prev.status === "blackout" ||
    prev.status === "timeout"
  ) {
    return prev;
  }

  const level = getLevelById(prev.levelId);
  const realDtSec = Number.isFinite(rawRealDtSec)
    ? Math.max(0, Math.min(0.1, rawRealDtSec))
    : 0;
  if (realDtSec === 0) return prev;

  const targetInputQ =
    prev.autopilot !== "off"
      ? computeAutopilotDemand(prev, level, realDtSec)
      : rawCommandedQ;
  const commandedQ = Number.isFinite(targetInputQ)
    ? Math.max(Q_BASE, Math.min(level.maxSliderQ, targetInputQ))
    : prev.commandedQ;

  // Remain in "ready" idle animation until player touches the lever past 5.03 p.u.
  if (prev.status === "ready" && commandedQ <= Q_BASE + 0.03) {
    return {
      ...prev,
      commandedQ,
      rotorAngleRad: (prev.rotorAngleRad + realDtSec * 2.4) % (2 * Math.PI),
    };
  }

  const qStart = prev.commandedQ;
  const modelDt = realDtSec * MODEL_TIME_PER_REAL_SEC;
  const nSub = Math.max(1, Math.ceil(modelDt / DT_MAX_SUBSTEP));
  const h = modelDt / nSub;
  const sqrtH = Math.sqrt(h);

  let s: [number, number, number, number] = [...prev.odeState];
  let rng = prev.rngState;
  let minV = prev.minVoltage;
  let collapsed = false;

  for (let i = 0; i < nSub; i++) {
    const qCur = qStart + ((commandedQ - qStart) * i) / nSub;
    const qMid = qStart + ((commandedQ - qStart) * (i + 0.5)) / nSub;
    const qNext = qStart + ((commandedQ - qStart) * (i + 1)) / nSub;

    const k1 = odeDrift(s, qCur);
    const s2: [number, number, number, number] = [
      s[0] + 0.5 * h * k1[0],
      s[1] + 0.5 * h * k1[1],
      s[2] + 0.5 * h * k1[2],
      s[3] + 0.5 * h * k1[3],
    ];
    const k2 = odeDrift(s2, qMid);
    const s3: [number, number, number, number] = [
      s[0] + 0.5 * h * k2[0],
      s[1] + 0.5 * h * k2[1],
      s[2] + 0.5 * h * k2[2],
      s[3] + 0.5 * h * k2[3],
    ];
    const k3 = odeDrift(s3, qMid);
    const s4: [number, number, number, number] = [
      s[0] + h * k3[0],
      s[1] + h * k3[1],
      s[2] + h * k3[2],
      s[3] + h * k3[3],
    ];
    const k4 = odeDrift(s4, qNext);

    const nxt: [number, number, number, number] = [
      s[0] + (h / 6.0) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
      s[1] + (h / 6.0) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]),
      s[2] + (h / 6.0) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]),
      s[3] + (h / 6.0) * (k1[3] + 2 * k2[3] + 2 * k3[3] + k4[3]),
    ];

    if (level.noise > 0) {
      const n1 = sampleStandardNormal(rng);
      const n2 = sampleStandardNormal(n1.nextState);
      const n3 = sampleStandardNormal(n2.nextState);
      rng = n3.nextState;
      nxt[1] += 0.05 * level.noise * sqrtH * n1.z;
      nxt[2] += 0.02 * level.noise * sqrtH * n2.z;
      nxt[3] += 0.05 * level.noise * sqrtH * n3.z;
    }

    if (
      nxt[3] <= V_BLACKOUT_THRESHOLD ||
      !Number.isFinite(nxt[0]) ||
      !Number.isFinite(nxt[1]) ||
      !Number.isFinite(nxt[2]) ||
      !Number.isFinite(nxt[3])
    ) {
      collapsed = true;
      s = [s[0], s[1], s[2], 0.0];
      minV = 0.0;
      break;
    }

    s = nxt;
    if (s[3] < minV) minV = s[3];
  }

  const elapsedSec = prev.elapsedSec + realDtSec;
  const modelTime = prev.modelTime + modelDt;
  const maxCommandedQ = Math.max(prev.maxCommandedQ, commandedQ);
  const steadyV = estimateSteadyVoltage(commandedQ);
  const lagDrop = Math.max(0, steadyV - s[3]);
  const strainPct = collapsed
    ? 100
    : Math.max(0, Math.min(100, (lagDrop / 0.28) * 100));

  let sampleAccumSec = prev.sampleAccumSec + realDtSec;
  let voltageWindow = prev.voltageWindow;
  let liveAr1 = prev.liveAr1;
  let liveNormVar = prev.liveNormVar;
  let trace = prev.trace;

  if (sampleAccumSec >= SAMPLE_INTERVAL_SEC || collapsed) {
    sampleAccumSec = 0;
    const nextWin = [...voltageWindow, s[3]];
    voltageWindow =
      nextWin.length > ROLLING_WINDOW
        ? nextWin.slice(nextWin.length - ROLLING_WINDOW)
        : nextWin;
    const stats = computeWindowStats(voltageWindow);
    liveAr1 = stats.ar1;
    liveNormVar = stats.normVar;
    const nextTrace = [
      ...trace,
      {
        tSec: elapsedSec,
        voltage: s[3],
        demandQ: commandedQ,
        ar1: liveAr1,
        normVar: liveNormVar,
      },
    ];
    trace =
      nextTrace.length > MAX_TRACE_POINTS
        ? nextTrace.slice(nextTrace.length - MAX_TRACE_POINTS)
        : nextTrace;
  }

  const rotorSpeed = collapsed ? 0.2 : 2.4 + Math.min(5.0, Math.abs(s[1]) * 0.4);
  const rotorAngleRad = (prev.rotorAngleRad + realDtSec * rotorSpeed) % (2 * Math.PI);

  if (collapsed) {
    const isRateInduced = maxCommandedQ < Q_STATIC_FOLD;
    const outcomeReason = isRateInduced
      ? `Rate-induced blackout! Peak demand (${maxCommandedQ.toFixed(2)} p.u.) stayed below the ${Q_STATIC_FOLD.toFixed(2)} p.u. static cliff, so ramping too fast outran voltage recovery.`
      : `Static fold crossed! Demand (${maxCommandedQ.toFixed(2)} p.u.) exceeded the ${Q_STATIC_FOLD.toFixed(2)} p.u. grid limit where no stable voltage exists.`;
    return {
      ...prev,
      status: "blackout",
      elapsedSec,
      modelTime,
      commandedQ,
      maxCommandedQ,
      odeState: s,
      minVoltage: 0,
      holdProgressSec: 0,
      rotorAngleRad,
      liveAr1,
      liveNormVar,
      strainPct: 100,
      stars: 0,
      outcomeReason,
      rngState: rng,
      sampleAccumSec,
      voltageWindow,
      trace,
    };
  }

  const atTarget = commandedQ >= level.targetQ - 0.02 && s[3] >= 0.78;
  const holdProgressSec = atTarget
    ? prev.holdProgressSec + realDtSec
    : Math.max(0, prev.holdProgressSec - realDtSec * 0.5);

  if (holdProgressSec >= level.holdRequiredSec) {
    const stars: 1 | 2 | 3 =
      elapsedSec <= level.threeStarSec && minV >= 0.95
        ? 3
        : elapsedSec <= level.twoStarSec
          ? 2
          : 1;
    return {
      ...prev,
      status: "won",
      elapsedSec,
      modelTime,
      commandedQ,
      maxCommandedQ,
      odeState: s,
      minVoltage: minV,
      holdProgressSec: level.holdRequiredSec,
      rotorAngleRad,
      liveAr1,
      liveNormVar,
      strainPct,
      stars,
      outcomeReason: `Grid stabilized at ${commandedQ.toFixed(2)} p.u. in ${elapsedSec.toFixed(1)}s (min voltage ${minV.toFixed(2)} p.u.). Smooth ramping kept the system inside its moving basin of attraction.`,
      rngState: rng,
      sampleAccumSec,
      voltageWindow,
      trace,
    };
  }

  if (elapsedSec >= level.timeLimitSec) {
    return {
      ...prev,
      status: "timeout",
      elapsedSec: level.timeLimitSec,
      modelTime,
      commandedQ,
      maxCommandedQ,
      odeState: s,
      minVoltage: minV,
      holdProgressSec,
      rotorAngleRad,
      liveAr1,
      liveNormVar,
      strainPct,
      stars: 0,
      outcomeReason: `Time expired at ${commandedQ.toFixed(2)} / ${level.targetQ.toFixed(2)} p.u. Ramp steadily earlier, then pause briefly only when strain climbs.`,
      rngState: rng,
      sampleAccumSec,
      voltageWindow,
      trace,
    };
  }

  return {
    ...prev,
    status: "playing",
    elapsedSec,
    modelTime,
    commandedQ,
    maxCommandedQ,
    odeState: s,
    minVoltage: minV,
    holdProgressSec,
    rotorAngleRad,
    liveAr1,
    liveNormVar,
    strainPct,
    rngState: rng,
    sampleAccumSec,
    voltageWindow,
    trace,
  };
}
