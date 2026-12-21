# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Short-horizon accuracy and long-horizon symplectic conservation audit runner."""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass
from typing import Any

from .integrators import (
    HamiltonianSystem,
    make_kepler_system,
    make_pendulum_system,
    step_implicit_midpoint,
    step_rk4,
    step_velocity_verlet,
    vec_norm,
)

INTEGRATOR_SPECS: tuple[tuple[str, bool, int], ...] = (
    ("rk4", False, 4),
    ("velocity_verlet", True, 2),
    ("implicit_midpoint", True, 2),
)


@dataclass(frozen=True)
class IntegratorMetrics:
    """Short-horizon accuracy and long-horizon conservation metrics."""

    integrator: str
    symplectic: bool
    order: int
    steps_per_orbit: int
    step_dt: float
    orbits: int
    total_steps: int
    initial_energy: float
    one_orbit_position_error: float
    one_orbit_state_error: float
    max_relative_energy_drift: float
    final_relative_energy_drift: float
    secular_energy_drift_slope: float
    max_angular_momentum_drift: float | None
    within_drift_bound: bool

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class BenchmarkReport:
    """Diagnostic summary across all integrators on one Hamiltonian system."""

    benchmark: str
    description: str
    requested_dt: float
    step_dt: float
    steps_per_orbit: int
    orbits: int
    exact_period: float
    max_symplectic_energy_drift: float
    passed: bool
    integrators: dict[str, IntegratorMetrics]

    def to_dict(self) -> dict[str, Any]:
        return {
            "benchmark": self.benchmark,
            "description": self.description,
            "requested_dt": self.requested_dt,
            "step_dt": self.step_dt,
            "steps_per_orbit": self.steps_per_orbit,
            "orbits": self.orbits,
            "exact_period": self.exact_period,
            "max_symplectic_energy_drift": self.max_symplectic_energy_drift,
            "passed": self.passed,
            "integrators": {
                name: metrics.to_dict() for name, metrics in self.integrators.items()
            },
        }


def evaluate_integrator(
    system: HamiltonianSystem,
    integrator_name: str,
    *,
    dt: float,
    orbits: int,
    max_symplectic_energy_drift: float,
    midpoint_tol: float = 1e-13,
) -> IntegratorMetrics:
    """Roll out one integrator over ``orbits`` exact periods and gather metrics."""
    if not math.isfinite(dt) or dt <= 0.0:
        raise ValueError("Time step dt must be finite and strictly positive.")
    if orbits < 1:
        raise ValueError("Number of orbits must be at least 1.")
    if not math.isfinite(max_symplectic_energy_drift) or max_symplectic_energy_drift <= 0.0:
        raise ValueError("max_symplectic_energy_drift must be finite and positive.")

    spec_map = {name: (symp, order) for name, symp, order in INTEGRATOR_SPECS}
    if integrator_name not in spec_map:
        raise ValueError(f"Unknown integrator: {integrator_name!r}")
    symplectic, order = spec_map[integrator_name]

    steps_per_orbit = max(1, round(system.exact_period / dt))
    step_dt = system.exact_period / steps_per_orbit
    total_steps = orbits * steps_per_orbit

    q = system.q0
    p = system.p0
    h0 = system.hamiltonian(q, p)
    h_scale = abs(h0) if abs(h0) > 1e-15 else 1.0
    l0 = system.angular_momentum(q, p) if system.angular_momentum is not None else None

    max_rel_energy_drift = 0.0
    final_rel_energy_drift = 0.0
    max_ang_mom_drift: float | None = 0.0 if l0 is not None else None
    one_orbit_pos_err = 0.0
    one_orbit_state_err = 0.0

    t_mean = 0.5 * total_steps * step_dt
    cov_num = 0.0

    for step_idx in range(1, total_steps + 1):
        if integrator_name == "rk4":
            q, p = step_rk4(q, p, step_dt, system.force)
        elif integrator_name == "velocity_verlet":
            q, p = step_velocity_verlet(q, p, step_dt, system.force)
        else:
            q, p = step_implicit_midpoint(
                q,
                p,
                step_dt,
                system.force,
                system.force_jacobian,
                tol=midpoint_tol,
            )

        if not (all(math.isfinite(v) for v in q) and all(math.isfinite(v) for v in p)):
            raise RuntimeError(
                f"Integrator {integrator_name!r} diverged to non-finite state at step {step_idx}."
            )

        de = system.hamiltonian(q, p) - h0
        rel_de = abs(de) / h_scale
        if rel_de > max_rel_energy_drift:
            max_rel_energy_drift = rel_de
        final_rel_energy_drift = rel_de
        cov_num += (step_idx * step_dt - t_mean) * de

        if system.angular_momentum is not None and l0 is not None:
            dl = abs(system.angular_momentum(q, p) - l0)
            if max_ang_mom_drift is not None and dl > max_ang_mom_drift:
                max_ang_mom_drift = dl

        if step_idx == steps_per_orbit:
            one_orbit_pos_err = vec_norm(q, system.q0)
            one_orbit_state_err = vec_norm(q + p, system.q0 + system.p0)

    var_den = (
        step_dt
        * step_dt
        * total_steps
        * (total_steps + 1)
        * (total_steps + 2)
        / 12.0
    )
    secular_slope = cov_num / var_den if var_den > 0.0 else 0.0

    return IntegratorMetrics(
        integrator=integrator_name,
        symplectic=symplectic,
        order=order,
        steps_per_orbit=steps_per_orbit,
        step_dt=step_dt,
        orbits=orbits,
        total_steps=total_steps,
        initial_energy=h0,
        one_orbit_position_error=one_orbit_pos_err,
        one_orbit_state_error=one_orbit_state_err,
        max_relative_energy_drift=max_rel_energy_drift,
        final_relative_energy_drift=final_rel_energy_drift,
        secular_energy_drift_slope=secular_slope,
        max_angular_momentum_drift=max_ang_mom_drift,
        within_drift_bound=max_rel_energy_drift <= max_symplectic_energy_drift,
    )


def evaluate_benchmark(
    benchmark_name: str,
    *,
    dt: float = 0.05,
    orbits: int = 50,
    max_symplectic_energy_drift: float = 0.025,
    eccentricity: float = 0.6,
) -> BenchmarkReport:
    """Evaluate RK4, Velocity Verlet, and Implicit Midpoint on one benchmark."""
    if benchmark_name == "kepler":
        system = make_kepler_system(eccentricity=eccentricity)
    elif benchmark_name == "pendulum":
        system = make_pendulum_system()
    else:
        raise ValueError(f"Unknown benchmark: {benchmark_name!r}")

    results: dict[str, IntegratorMetrics] = {}
    for name, _symp, _order in INTEGRATOR_SPECS:
        results[name] = evaluate_integrator(
            system,
            name,
            dt=dt,
            orbits=orbits,
            max_symplectic_energy_drift=max_symplectic_energy_drift,
        )

    ref_metrics = results["rk4"]
    passed = all(m.within_drift_bound for m in results.values() if m.symplectic)
    return BenchmarkReport(
        benchmark=system.name,
        description=system.description,
        requested_dt=dt,
        step_dt=ref_metrics.step_dt,
        steps_per_orbit=ref_metrics.steps_per_orbit,
        orbits=orbits,
        exact_period=system.exact_period,
        max_symplectic_energy_drift=max_symplectic_energy_drift,
        passed=passed,
        integrators=results,
    )


def run_suite(
    benchmark: str = "all",
    *,
    dt: float = 0.05,
    orbits: int = 50,
    max_symplectic_energy_drift: float = 0.025,
    eccentricity: float = 0.6,
) -> dict[str, Any]:
    """Run one or all Hamiltonian energy-drift benchmarks."""
    if benchmark == "all":
        names: tuple[str, ...] = ("kepler", "pendulum")
    elif benchmark in ("kepler", "pendulum"):
        names = (benchmark,)
    else:
        raise ValueError(f"Unsupported benchmark selection: {benchmark!r}")

    reports = [
        evaluate_benchmark(
            name,
            dt=dt,
            orbits=orbits,
            max_symplectic_energy_drift=max_symplectic_energy_drift,
            eccentricity=eccentricity,
        )
        for name in names
    ]
    return {
        "passed": all(r.passed for r in reports),
        "config": {
            "benchmark": benchmark,
            "dt": dt,
            "orbits": orbits,
            "eccentricity": eccentricity,
            "max_symplectic_energy_drift": max_symplectic_energy_drift,
        },
        "benchmarks": {r.benchmark: r.to_dict() for r in reports},
    }


def format_text_report(suite: dict[str, Any]) -> str:
    """Format diagnostic suite results as a plain-text summary table."""
    lines: list[str] = []
    for report in suite["benchmarks"].values():
        status = "PASS" if report["passed"] else "FAIL"
        lines.append(
            f"[{status}] {report['benchmark']}: {report['description']} "
            f"(step_dt={report['step_dt']:.5f}, orbits={report['orbits']}, "
            f"symplectic_bound={report['max_symplectic_energy_drift']:.4g})"
        )
        lines.append(
            f"  {'integrator':<18} {'symp':<5} {'1-orb pos':>10} {'1-orb state':>11} "
            f"{'max dE/E':>10} {'final dE/E':>10} {'dE slope':>11} {'max dL':>10}"
        )
        for m in report["integrators"].values():
            symp_str = "yes" if m["symplectic"] else "no"
            dl_str = (
                f"{m['max_angular_momentum_drift']:.3e}"
                if m["max_angular_momentum_drift"] is not None
                else "n/a"
            )
            lines.append(
                f"  {m['integrator']:<18} {symp_str:<5} "
                f"{m['one_orbit_position_error']:>10.3e} "
                f"{m['one_orbit_state_error']:>11.3e} "
                f"{m['max_relative_energy_drift']:>10.3e} "
                f"{m['final_relative_energy_drift']:>10.3e} "
                f"{m['secular_energy_drift_slope']:>+11.3e} "
                f"{dl_str:>10}"
            )
    overall = "PASS" if suite["passed"] else "FAIL"
    lines.append(f"Overall symplectic drift gate: {overall}")
    return "\n".join(lines)
