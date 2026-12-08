"""Symplectic vs non-symplectic integrator energy-drift diagnostic.

Compares classical 4th-order Runge-Kutta (RK4, non-symplectic) against two
2nd-order symplectic integrators (Velocity Verlet and Implicit Midpoint) on
exact separable Hamiltonian benchmarks:

  dq/dt = dH/dp = p,   dp/dt = -dH/dq = f(q)

Short-horizon rollouts verify that 4th-order RK4 achieves lower local return
error than 2nd-order symplectic methods. Long-horizon rollouts expose the
structural trade-off: RK4 accumulates secular energy and angular-momentum
drift, whereas Velocity Verlet and Implicit Midpoint preserve angular momentum
to near machine precision and keep energy error bounded over many orbits.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import json
import math
import sys
from typing import Any, Callable, NoReturn

Vec = tuple[float, ...]
ForceFn = Callable[[Vec], Vec]
ForceJacobianFn = Callable[[Vec], tuple[Vec, ...]]
HamiltonianFn = Callable[[Vec, Vec], float]
AngularMomentumFn = Callable[[Vec, Vec], float]


@dataclass(frozen=True)
class HamiltonianSystem:
    """Separable Hamiltonian system specification with exact periodic return."""

    name: str
    description: str
    q0: Vec
    p0: Vec
    exact_period: float
    force: ForceFn
    force_jacobian: ForceJacobianFn | None
    hamiltonian: HamiltonianFn
    angular_momentum: AngularMomentumFn | None = None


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


def _vec_add_scaled(a: Vec, scale: float, b: Vec) -> Vec:
    return tuple(ai + scale * bi for ai, bi in zip(a, b))


def _vec_norm(a: Vec, b: Vec) -> float:
    return math.sqrt(sum((ai - bi) * (ai - bi) for ai, bi in zip(a, b)))


def _solve_linear_system(matrix: list[list[float]], rhs: list[float]) -> list[float]:
    """Solve A x = b via Gaussian elimination with partial pivoting."""
    n = len(rhs)
    if n == 1:
        pivot = matrix[0][0]
        if abs(pivot) < 1e-15:
            raise RuntimeError("Singular Jacobian in implicit midpoint Newton step.")
        return [rhs[0] / pivot]

    aug = [row[:] + [rhs[i]] for i, row in enumerate(matrix)]
    for col in range(n):
        pivot_row = max(range(col, n), key=lambda r: abs(aug[r][col]))
        pivot_val = aug[pivot_row][col]
        if abs(pivot_val) < 1e-15:
            raise RuntimeError("Singular Jacobian in implicit midpoint Newton step.")
        if pivot_row != col:
            aug[col], aug[pivot_row] = aug[pivot_row], aug[col]
        for row in range(col + 1, n):
            factor = aug[row][col] / pivot_val
            for k in range(col, n + 1):
                aug[row][k] -= factor * aug[col][k]

    sol = [0.0] * n
    for row in range(n - 1, -1, -1):
        acc = aug[row][n]
        for k in range(row + 1, n):
            acc -= aug[row][k] * sol[k]
        sol[row] = acc / aug[row][row]
    return sol


def step_rk4(q: Vec, p: Vec, dt: float, force: ForceFn) -> tuple[Vec, Vec]:
    """Advance one step with classical 4th-order explicit Runge-Kutta."""
    kq1 = p
    kp1 = force(q)

    half_dt = 0.5 * dt
    q2 = _vec_add_scaled(q, half_dt, kq1)
    p2 = _vec_add_scaled(p, half_dt, kp1)
    kq2 = p2
    kp2 = force(q2)

    q3 = _vec_add_scaled(q, half_dt, kq2)
    p3 = _vec_add_scaled(p, half_dt, kp2)
    kq3 = p3
    kp3 = force(q3)

    q4 = _vec_add_scaled(q, dt, kq3)
    p4 = _vec_add_scaled(p, dt, kp3)
    kq4 = p4
    kp4 = force(q4)

    sixth_dt = dt / 6.0
    q_next = tuple(
        qi + sixth_dt * (k1 + 2.0 * k2 + 2.0 * k3 + k4)
        for qi, k1, k2, k3, k4 in zip(q, kq1, kq2, kq3, kq4)
    )
    p_next = tuple(
        pi + sixth_dt * (k1 + 2.0 * k2 + 2.0 * k3 + k4)
        for pi, k1, k2, k3, k4 in zip(p, kp1, kp2, kp3, kp4)
    )
    return q_next, p_next


def step_velocity_verlet(
    q: Vec, p: Vec, dt: float, force: ForceFn
) -> tuple[Vec, Vec]:
    """Advance one step with 2nd-order symplectic Stormer-Verlet (kick-drift-kick)."""
    half_dt = 0.5 * dt
    a0 = force(q)
    p_half = _vec_add_scaled(p, half_dt, a0)
    q_next = _vec_add_scaled(q, dt, p_half)
    a1 = force(q_next)
    p_next = _vec_add_scaled(p_half, half_dt, a1)
    return q_next, p_next


def step_implicit_midpoint(
    q: Vec,
    p: Vec,
    dt: float,
    force: ForceFn,
    force_jacobian: ForceJacobianFn | None = None,
    *,
    tol: float = 1e-13,
    max_iter: int = 60,
) -> tuple[Vec, Vec]:
    """Advance one step with 2nd-order symplectic Gauss-Legendre implicit midpoint.

    Solves the reduced midpoint equation for q_mid:
      q_mid - (q + 0.5 * dt * p) - 0.25 * dt^2 * f(q_mid) = 0
    using Newton iteration when ``force_jacobian`` is provided, or fixed-point
    iteration otherwise, to ``tol`` (default 1e-13).
    """
    half_dt = 0.5 * dt
    quarter_dt2 = 0.25 * dt * dt
    center = _vec_add_scaled(q, half_dt, p)
    dim = len(q)

    # Initial guess with explicit midpoint predictor.
    q_mid = _vec_add_scaled(center, quarter_dt2, force(q))

    converged = False
    for _ in range(max_iter):
        f_mid = force(q_mid)
        residual = [
            q_mid[i] - center[i] - quarter_dt2 * f_mid[i] for i in range(dim)
        ]
        if not all(math.isfinite(r) for r in residual):
            raise RuntimeError("Non-finite residual in implicit midpoint solver.")
        res_norm = max(abs(r) for r in residual)

        if force_jacobian is not None:
            jac = force_jacobian(q_mid)
            system_mat = [
                [
                    (1.0 if i == j else 0.0) - quarter_dt2 * jac[i][j]
                    for j in range(dim)
                ]
                for i in range(dim)
            ]
            delta = _solve_linear_system(system_mat, residual)
            q_next_mid = tuple(q_mid[i] - delta[i] for i in range(dim))
            step_norm = max(abs(d) for d in delta)
        else:
            q_next_mid = tuple(
                center[i] + quarter_dt2 * f_mid[i] for i in range(dim)
            )
            step_norm = max(abs(q_next_mid[i] - q_mid[i]) for i in range(dim))

        q_mid = q_next_mid
        if res_norm <= tol and step_norm <= tol:
            converged = True
            break

    if not converged:
        raise RuntimeError(
            f"Implicit midpoint solver failed to converge within {max_iter} iterations."
        )

    f_final = force(q_mid)
    p_mid = _vec_add_scaled(p, half_dt, f_final)
    q_next = _vec_add_scaled(q, dt, p_mid)
    p_next = _vec_add_scaled(p, dt, f_final)
    return q_next, p_next


def _agm(a: float, b: float) -> float:
    """Compute Gauss's arithmetic-geometric mean to machine precision."""
    while abs(a - b) > 1e-15 * max(1.0, abs(a)):
        a, b = 0.5 * (a + b), math.sqrt(a * b)
    return a


def pendulum_exact_period(max_angle: float) -> float:
    """Exact libration period T(q_max) = 4 K(sin(q_max / 2)) via Gauss AGM."""
    angle = abs(max_angle)
    if not math.isfinite(angle) or angle >= math.pi:
        raise ValueError("Pendulum max_angle must be finite and strictly below pi.")
    if angle == 0.0:
        return 2.0 * math.pi
    return 2.0 * math.pi / _agm(1.0, math.cos(0.5 * angle))


def make_kepler_system(eccentricity: float = 0.6) -> HamiltonianSystem:
    """Create the planar eccentric Kepler 2-body benchmark (H = -0.5, T = 2*pi)."""
    if not math.isfinite(eccentricity) or not (0.0 <= eccentricity < 1.0):
        raise ValueError("Kepler eccentricity must satisfy 0.0 <= e < 1.0.")

    q0: Vec = (1.0 - eccentricity, 0.0)
    p0: Vec = (0.0, math.sqrt((1.0 + eccentricity) / (1.0 - eccentricity)))

    def force(q: Vec) -> Vec:
        qx, qy = q
        r2 = qx * qx + qy * qy
        if r2 <= 0.0:
            raise ValueError("Kepler state reached gravitational singularity at r = 0.")
        inv_r3 = 1.0 / (r2 * math.sqrt(r2))
        return (-qx * inv_r3, -qy * inv_r3)

    def force_jacobian(q: Vec) -> tuple[Vec, ...]:
        qx, qy = q
        r2 = qx * qx + qy * qy
        if r2 <= 0.0:
            raise ValueError("Kepler state reached gravitational singularity at r = 0.")
        r = math.sqrt(r2)
        inv_r5 = 1.0 / (r2 * r2 * r)
        jxx = (3.0 * qx * qx - r2) * inv_r5
        jxy = (3.0 * qx * qy) * inv_r5
        jyy = (3.0 * qy * qy - r2) * inv_r5
        return ((jxx, jxy), (jxy, jyy))

    def hamiltonian(q: Vec, p: Vec) -> float:
        r = math.hypot(q[0], q[1])
        if r <= 0.0:
            raise ValueError("Kepler state reached gravitational singularity at r = 0.")
        return 0.5 * (p[0] * p[0] + p[1] * p[1]) - 1.0 / r

    def angular_momentum(q: Vec, p: Vec) -> float:
        return q[0] * p[1] - q[1] * p[0]

    return HamiltonianSystem(
        name="kepler",
        description=f"Eccentric Kepler 2-body orbit (e={eccentricity:.2f}, H=-0.5, T=2*pi)",
        q0=q0,
        p0=p0,
        exact_period=2.0 * math.pi,
        force=force,
        force_jacobian=force_jacobian,
        hamiltonian=hamiltonian,
        angular_momentum=angular_momentum,
    )


def make_pendulum_system(q0: float = 2.0, p0: float = 0.0) -> HamiltonianSystem:
    """Create the nonlinear pendulum benchmark (H = 0.5 * p^2 + 2 * sin^2(q/2))."""
    if not (math.isfinite(q0) and math.isfinite(p0)):
        raise ValueError("Pendulum initial state (q0, p0) must be finite.")

    sin_half_q0 = math.sin(0.5 * q0)
    h0 = 0.5 * p0 * p0 + 2.0 * sin_half_q0 * sin_half_q0
    if h0 <= 0.0 or h0 >= 2.0:
        raise ValueError(
            "Pendulum initial state must define a librating orbit with 0 < H < 2."
        )
    if p0 == 0.0 and 0.0 < abs(q0) < math.pi:
        max_angle = abs(q0)
    else:
        max_angle = 2.0 * math.asin(math.sqrt(0.5 * h0))
    period = pendulum_exact_period(max_angle)

    def force(q: Vec) -> Vec:
        return (-math.sin(q[0]),)

    def force_jacobian(q: Vec) -> tuple[Vec, ...]:
        return ((-math.cos(q[0]),),)

    def hamiltonian(q: Vec, p: Vec) -> float:
        sin_half_q = math.sin(0.5 * q[0])
        return 0.5 * p[0] * p[0] + 2.0 * sin_half_q * sin_half_q

    return HamiltonianSystem(
        name="pendulum",
        description=f"Nonlinear pendulum (q0={q0:.2f}, p0={p0:.2f}, H={h0:.4f})",
        q0=(q0,),
        p0=(p0,),
        exact_period=period,
        force=force,
        force_jacobian=force_jacobian,
        hamiltonian=hamiltonian,
        angular_momentum=None,
    )


INTEGRATOR_SPECS: tuple[tuple[str, bool, int], ...] = (
    ("rk4", False, 4),
    ("velocity_verlet", True, 2),
    ("implicit_midpoint", True, 2),
)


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

    # Exact centered OLS numerator for evenly spaced times t_k = k * step_dt (k = 0..N).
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
            one_orbit_pos_err = _vec_norm(q, system.q0)
            one_orbit_state_err = _vec_norm(q + p, system.q0 + system.p0)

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
        names = ("kepler", "pendulum")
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


class _ExitOneArgumentParser(argparse.ArgumentParser):
    """ArgumentParser that raises ValueError on parse errors for exit code 1."""

    def error(self, message: str) -> NoReturn:
        raise ValueError(message)


def _build_parser() -> argparse.ArgumentParser:
    parser = _ExitOneArgumentParser(
        description=(
            "Compare RK4 against symplectic Velocity Verlet and Implicit Midpoint "
            "integrators on eccentric Kepler and nonlinear pendulum benchmarks."
        )
    )
    parser.add_argument(
        "--benchmark",
        choices=("kepler", "pendulum", "all"),
        default="all",
        help="Benchmark system to evaluate (default: all).",
    )
    parser.add_argument(
        "--dt",
        type=float,
        default=0.05,
        help="Target constant time step size (default: 0.05).",
    )
    parser.add_argument(
        "--orbits",
        type=int,
        default=50,
        help="Number of exact periods to integrate (default: 50).",
    )
    parser.add_argument(
        "--eccentricity",
        type=float,
        default=0.6,
        help="Orbital eccentricity for the Kepler benchmark in [0, 1) (default: 0.6).",
    )
    parser.add_argument(
        "--max-symplectic-energy-drift",
        type=float,
        default=0.025,
        help="Maximum allowed relative energy drift for symplectic integrators (default: 0.025).",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit structured JSON output instead of a text table.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    """CLI entry point returning 0 on pass and 1 on violation or invalid input."""
    parser = _build_parser()
    try:
        args = parser.parse_args(argv)
        suite = run_suite(
            benchmark=args.benchmark,
            dt=args.dt,
            orbits=args.orbits,
            max_symplectic_energy_drift=args.max_symplectic_energy_drift,
            eccentricity=args.eccentricity,
        )
    except (ValueError, RuntimeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(suite, indent=2, allow_nan=False))
    else:
        print(format_text_report(suite))

    return 0 if suite["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
