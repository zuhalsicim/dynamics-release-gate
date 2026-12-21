# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Pure-stdlib RK4, Velocity Verlet, and Implicit Midpoint Hamiltonian integrators."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable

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


def vec_add_scaled(a: Vec, scale: float, b: Vec) -> Vec:
    return tuple(ai + scale * bi for ai, bi in zip(a, b))


def vec_norm(a: Vec, b: Vec) -> float:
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
    q2 = vec_add_scaled(q, half_dt, kq1)
    p2 = vec_add_scaled(p, half_dt, kp1)
    kq2 = p2
    kp2 = force(q2)

    q3 = vec_add_scaled(q, half_dt, kq2)
    p3 = vec_add_scaled(p, half_dt, kp2)
    kq3 = p3
    kp3 = force(q3)

    q4 = vec_add_scaled(q, dt, kq3)
    p4 = vec_add_scaled(p, dt, kp3)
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
    p_half = vec_add_scaled(p, half_dt, a0)
    q_next = vec_add_scaled(q, dt, p_half)
    a1 = force(q_next)
    p_next = vec_add_scaled(p_half, half_dt, a1)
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
    """Advance one step with 2nd-order symplectic Gauss-Legendre implicit midpoint."""
    half_dt = 0.5 * dt
    quarter_dt2 = 0.25 * dt * dt
    center = vec_add_scaled(q, half_dt, p)
    dim = len(q)

    q_mid = vec_add_scaled(center, quarter_dt2, force(q))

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
    p_mid = vec_add_scaled(p, half_dt, f_final)
    q_next = vec_add_scaled(q, dt, p_mid)
    p_next = vec_add_scaled(p, dt, f_final)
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
