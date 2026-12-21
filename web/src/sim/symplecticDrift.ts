// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

/**
 * Pure TypeScript mirror of python/symplectic_drift.py comparing classical 4th-order RK4
 * against 2nd-order symplectic Velocity Verlet and Gauss-Legendre Implicit Midpoint on
 * eccentric Kepler 2-body and nonlinear pendulum Hamiltonian benchmarks.
 */

export type HamiltonianBenchmarkId = "kepler" | "pendulum";

export interface SymplecticRunParams {
  benchmark: HamiltonianBenchmarkId;
  dt: number;
  orbits: number;
  eccentricity?: number;
  pendulumAngle?: number;
  maxSymplecticDrift?: number;
}

export interface IntegratorSummary {
  integrator: "rk4" | "velocity_verlet" | "implicit_midpoint";
  label: string;
  symplectic: boolean;
  order: 2 | 4;
  oneOrbitStateError: number;
  maxRelEnergyDrift: number;
  finalRelEnergyDrift: number;
  secularSlope: number;
  maxAngMomDrift: number | null;
  withinBound: boolean;
  orbitNumbers: number[];
  orbitRelEnergyDrift: number[];
  finalPhaseTrace: [number, number][];
}

export interface SymplecticDiagnosticResult {
  benchmark: HamiltonianBenchmarkId;
  exactPeriod: number;
  stepDt: number;
  stepsPerOrbit: number;
  orbits: number;
  passed: boolean;
  clampedDt: number;
  referenceTrace: [number, number][];
  integrators: {
    rk4: IntegratorSummary;
    velocity_verlet: IntegratorSummary;
    implicit_midpoint: IntegratorSummary;
  };
}

function agm(aIn: number, bIn: number): number {
  let a = aIn;
  let b = bIn;
  for (let i = 0; i < 64 && Math.abs(a - b) > 1e-15 * Math.max(1, Math.abs(a)); i++) {
    const nextA = 0.5 * (a + b);
    b = Math.sqrt(a * b);
    a = nextA;
  }
  return a;
}

export function pendulumExactPeriod(maxAngle: number): number {
  const angle = Number.isFinite(maxAngle)
    ? Math.max(0.05, Math.min(2.95, Math.abs(maxAngle)))
    : 2.0;
  return (2 * Math.PI) / agm(1, Math.cos(0.5 * angle));
}

function solve2x2(
  a00: number,
  a01: number,
  a10: number,
  a11: number,
  b0: number,
  b1: number
): [number, number] {
  const det = a00 * a11 - a01 * a10;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-15) {
    return [0, 0];
  }
  return [(b0 * a11 - b1 * a01) / det, (a00 * b1 - a10 * b0) / det];
}

function phasePoint(
  benchmark: HamiltonianBenchmarkId,
  q: number[],
  p: number[]
): [number, number] {
  return benchmark === "kepler" ? [q[0], q[1]] : [q[0], p[0]];
}

export function runSymplecticDiagnostic(
  params: SymplecticRunParams
): SymplecticDiagnosticResult {
  const benchmark = params.benchmark === "pendulum" ? "pendulum" : "kepler";
  const orbits = Number.isFinite(params.orbits)
    ? Math.max(2, Math.min(120, Math.round(params.orbits)))
    : 40;
  const maxBound = Number.isFinite(params.maxSymplecticDrift)
    ? Math.max(1e-5, Math.min(0.5, params.maxSymplecticDrift!))
    : 0.025;

  const ecc = Number.isFinite(params.eccentricity)
    ? Math.max(0.0, Math.min(0.82, params.eccentricity!))
    : 0.6;
  const q0Pend = Number.isFinite(params.pendulumAngle)
    ? Math.max(0.2, Math.min(2.8, params.pendulumAngle!))
    : 2.0;

  const maxStableDt =
    benchmark === "kepler"
      ? Math.max(0.004, Math.min(0.18, 0.45 * Math.pow(1 - ecc, 1.5)))
      : 0.25;
  const clampedDt = Number.isFinite(params.dt)
    ? Math.max(0.004, Math.min(maxStableDt, params.dt))
    : 0.04;

  const exactPeriod =
    benchmark === "kepler" ? 2 * Math.PI : pendulumExactPeriod(q0Pend);
  const stepsPerOrbit = Math.max(8, Math.round(exactPeriod / clampedDt));
  const stepDt = exactPeriod / stepsPerOrbit;
  const totalSteps = orbits * stepsPerOrbit;

  const qInit: number[] = benchmark === "kepler" ? [1 - ecc, 0] : [q0Pend];
  const pInit: number[] =
    benchmark === "kepler"
      ? [0, Math.sqrt((1 + ecc) / (1 - ecc))]
      : [0];

  const force = (q: number[]): number[] => {
    if (benchmark === "kepler") {
      const qx = q[0];
      const qy = q[1];
      const r2 = Math.max(1e-12, qx * qx + qy * qy);
      const invR3 = 1 / (r2 * Math.sqrt(r2));
      return [-qx * invR3, -qy * invR3];
    }
    return [-Math.sin(q[0])];
  };

  const hamiltonian = (q: number[], p: number[]): number => {
    if (benchmark === "kepler") {
      const r = Math.max(1e-9, Math.hypot(q[0], q[1]));
      return 0.5 * (p[0] * p[0] + p[1] * p[1]) - 1 / r;
    }
    const sh = Math.sin(0.5 * q[0]);
    return 0.5 * p[0] * p[0] + 2 * sh * sh;
  };

  const angMom =
    benchmark === "kepler"
      ? (q: number[], p: number[]) => q[0] * p[1] - q[1] * p[0]
      : null;

  const h0 = hamiltonian(qInit, pInit);
  const hScale = Math.abs(h0) > 1e-15 ? Math.abs(h0) : 1;
  const l0 = angMom ? angMom(qInit, pInit) : null;

  const referenceTrace: [number, number][] = [phasePoint(benchmark, qInit, pInit)];
  {
    let qRef = [...qInit];
    let pRef = [...pInit];
    const refSteps = 128;
    const refDt = exactPeriod / refSteps;
    const halfRef = 0.5 * refDt;
    for (let s = 1; s <= refSteps; s++) {
      const a0 = force(qRef);
      const pHalf = pRef.map((v, i) => v + halfRef * a0[i]);
      const qNext = qRef.map((v, i) => v + refDt * pHalf[i]);
      const a1 = force(qNext);
      qRef = qNext;
      pRef = pHalf.map((v, i) => v + halfRef * a1[i]);
      referenceTrace.push(phasePoint(benchmark, qRef, pRef));
    }
  }

  const specs = [
    { id: "rk4" as const, label: "RK4 (4th-order explicit)", symplectic: false, order: 4 as const },
    { id: "velocity_verlet" as const, label: "Velocity Verlet (2nd-order)", symplectic: true, order: 2 as const },
    { id: "implicit_midpoint" as const, label: "Implicit Midpoint (2nd-order)", symplectic: true, order: 2 as const },
  ];

  const finalOrbitStart = Math.max(0, (orbits - 1) * stepsPerOrbit);

  const runOne = (spec: (typeof specs)[number]): IntegratorSummary => {
    let q = [...qInit];
    let p = [...pInit];
    let maxRelE = 0;
    let finalRelE = 0;
    let maxDl: number | null = l0 !== null ? 0 : null;
    let oneOrbitErr = 0;

    const orbitNumbers: number[] = [0];
    const orbitRelEnergyDrift: number[] = [0];
    const finalPhaseTrace: [number, number][] = [];

    const tMean = 0.5 * totalSteps * stepDt;
    let covNum = 0;
    const halfDt = 0.5 * stepDt;
    const sixthDt = stepDt / 6;
    const quarterDt2 = 0.25 * stepDt * stepDt;

    for (let step = 1; step <= totalSteps; step++) {
      if (step === finalOrbitStart + 1) {
        finalPhaseTrace.push(phasePoint(benchmark, q, p));
      }
      if (spec.id === "rk4") {
        const kq1 = p;
        const kp1 = force(q);
        const q2 = q.map((v, i) => v + halfDt * kq1[i]);
        const p2 = p.map((v, i) => v + halfDt * kp1[i]);
        const kp2 = force(q2);
        const q3 = q.map((v, i) => v + halfDt * p2[i]);
        const p3 = p.map((v, i) => v + halfDt * kp2[i]);
        const kp3 = force(q3);
        const q4 = q.map((v, i) => v + stepDt * p3[i]);
        const p4 = p.map((v, i) => v + stepDt * kp3[i]);
        const kp4 = force(q4);
        q = q.map((v, i) => v + sixthDt * (kq1[i] + 2 * p2[i] + 2 * p3[i] + p4[i]));
        p = p.map((v, i) => v + sixthDt * (kp1[i] + 2 * kp2[i] + 2 * kp3[i] + kp4[i]));
      } else if (spec.id === "velocity_verlet") {
        const a0 = force(q);
        const pHalf = p.map((v, i) => v + halfDt * a0[i]);
        const qNext = q.map((v, i) => v + stepDt * pHalf[i]);
        const a1 = force(qNext);
        q = qNext;
        p = pHalf.map((v, i) => v + halfDt * a1[i]);
      } else {
        const center = q.map((v, i) => v + halfDt * p[i]);
        const f0 = force(q);
        let qMid = center.map((v, i) => v + quarterDt2 * f0[i]);
        for (let iter = 0; iter < 30; iter++) {
          const fm = force(qMid);
          const r0 = qMid[0] - center[0] - quarterDt2 * fm[0];
          if (benchmark === "pendulum") {
            const j00 = 1 + quarterDt2 * Math.cos(qMid[0]);
            const d0 = r0 / j00;
            qMid = [qMid[0] - d0];
            if (Math.abs(r0) <= 1e-13 && Math.abs(d0) <= 1e-13) break;
          } else {
            const r1 = qMid[1] - center[1] - quarterDt2 * fm[1];
            const qx = qMid[0];
            const qy = qMid[1];
            const r2 = Math.max(1e-12, qx * qx + qy * qy);
            const rLen = Math.sqrt(r2);
            const invR5 = 1 / (r2 * r2 * rLen);
            const jxx = (3 * qx * qx - r2) * invR5;
            const jxy = 3 * qx * qy * invR5;
            const jyy = (3 * qy * qy - r2) * invR5;
            const [d0, d1] = solve2x2(
              1 - quarterDt2 * jxx,
              -quarterDt2 * jxy,
              -quarterDt2 * jxy,
              1 - quarterDt2 * jyy,
              r0,
              r1
            );
            qMid = [qMid[0] - d0, qMid[1] - d1];
            if (
              Math.max(Math.abs(r0), Math.abs(r1)) <= 1e-13 &&
              Math.max(Math.abs(d0), Math.abs(d1)) <= 1e-13
            ) {
              break;
            }
          }
        }
        const fFinal = force(qMid);
        const pMid = p.map((v, i) => v + halfDt * fFinal[i]);
        q = q.map((v, i) => v + stepDt * pMid[i]);
        p = p.map((v, i) => v + stepDt * fFinal[i]);
      }

      if (step > finalOrbitStart) {
        finalPhaseTrace.push(phasePoint(benchmark, q, p));
      }

      const de = hamiltonian(q, p) - h0;
      const relDe = Math.abs(de) / hScale;
      if (relDe > maxRelE) maxRelE = relDe;
      finalRelE = relDe;
      covNum += (step * stepDt - tMean) * de;

      if (angMom && l0 !== null && maxDl !== null) {
        const dl = Math.abs(angMom(q, p) - l0);
        if (dl > maxDl) maxDl = dl;
      }

      if (step === stepsPerOrbit) {
        let sq = 0;
        for (let i = 0; i < q.length; i++) {
          const dq = q[i] - qInit[i];
          const dp = p[i] - pInit[i];
          sq += dq * dq + dp * dp;
        }
        oneOrbitErr = Math.sqrt(sq);
      }

      if (step % stepsPerOrbit === 0) {
        orbitNumbers.push(step / stepsPerOrbit);
        orbitRelEnergyDrift.push(relDe);
      }
    }

    const varDen =
      (stepDt * stepDt * totalSteps * (totalSteps + 1) * (totalSteps + 2)) / 12;
    const secularSlope = varDen > 0 ? covNum / varDen : 0;

    return {
      integrator: spec.id,
      label: spec.label,
      symplectic: spec.symplectic,
      order: spec.order,
      oneOrbitStateError: oneOrbitErr,
      maxRelEnergyDrift: maxRelE,
      finalRelEnergyDrift: finalRelE,
      secularSlope,
      maxAngMomDrift: maxDl,
      withinBound: maxRelE <= maxBound,
      orbitNumbers,
      orbitRelEnergyDrift,
      finalPhaseTrace,
    };
  };

  const rk4 = runOne(specs[0]);
  const verlet = runOne(specs[1]);
  const midpoint = runOne(specs[2]);

  return {
    benchmark,
    exactPeriod,
    stepDt,
    stepsPerOrbit,
    orbits,
    passed: verlet.withinBound && midpoint.withinBound,
    clampedDt,
    referenceTrace,
    integrators: {
      rk4,
      velocity_verlet: verlet,
      implicit_midpoint: midpoint,
    },
  };
}
