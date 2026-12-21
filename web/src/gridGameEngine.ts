// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

/**
 * Real-time interactive physics engine for the "Grid Operator: Beat the
 * Rate-Induced Blackout" game, backed directly by the Ritchie et al. (2023)
 * 3-bus electrical power grid 4D ODE/SDE (matching juannat7/tipbox#26).
 */

import {
  computeWindowStats,
  DT_MAX_SUBSTEP,
  estimateSteadyVoltage,
  GAME_LEVELS,
  type GameLevel,
  getLevelById,
  INIT_ODE_STATE,
  MAX_TRACE_POINTS,
  MODEL_TIME_PER_REAL_SEC,
  odeDrift,
  Q_BASE,
  Q_STATIC_FOLD,
  ROLLING_WINDOW,
  SAMPLE_INTERVAL_SEC,
  sampleStandardNormal,
  V_BLACKOUT_THRESHOLD,
  V_INITIAL,
} from "./sim/gridGamePhysics";

export {
  GAME_LEVELS,
  type GameLevel,
  getLevelById,
  MODEL_TIME_PER_REAL_SEC,
  Q_BASE,
  Q_STATIC_FOLD,
  V_BLACKOUT_THRESHOLD,
  V_INITIAL,
};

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
    const speed = (level.targetQ - Q_BASE) / 1.1;
    return Math.min(level.targetQ, state.commandedQ + speed * realDtSec);
  }
  if (state.autopilot === "smart-safe") {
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
      ? `Rate-induced blackout: peak demand (${maxCommandedQ.toFixed(2)} p.u.) stayed below the ${Q_STATIC_FOLD.toFixed(2)} p.u. static cliff, so ramping too fast outran voltage recovery.`
      : `Static fold crossed: demand (${maxCommandedQ.toFixed(2)} p.u.) exceeded the ${Q_STATIC_FOLD.toFixed(2)} p.u. grid limit where no stable voltage exists.`;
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
