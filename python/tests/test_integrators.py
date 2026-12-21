# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Unit tests mirroring dynamics_gate/integrators.py."""

from __future__ import annotations

import math

import pytest

from dynamics_gate.integrators import (
    make_kepler_system,
    make_pendulum_system,
    pendulum_exact_period,
    step_implicit_midpoint,
    step_rk4,
    step_velocity_verlet,
)


def test_integrator_single_steps_conserve_kepler_angular_momentum_on_symplectic_methods() -> None:
    kepler = make_kepler_system(0.5)
    assert kepler.angular_momentum is not None
    l0 = kepler.angular_momentum(kepler.q0, kepler.p0)

    q_vv, p_vv = step_velocity_verlet(kepler.q0, kepler.p0, 0.04, kepler.force)
    q_im, p_im = step_implicit_midpoint(
        kepler.q0, kepler.p0, 0.04, kepler.force, kepler.force_jacobian
    )
    q_rk, p_rk = step_rk4(kepler.q0, kepler.p0, 0.04, kepler.force)

    assert math.isclose(kepler.angular_momentum(q_vv, p_vv), l0, rel_tol=0.0, abs_tol=1e-14)
    assert math.isclose(kepler.angular_momentum(q_im, p_im), l0, rel_tol=0.0, abs_tol=1e-13)
    assert all(math.isfinite(v) for v in q_rk + p_rk)


def test_pendulum_validation_rejects_separatrix_and_invalid_angles() -> None:
    with pytest.raises(ValueError):
        pendulum_exact_period(math.pi)
    with pytest.raises(ValueError):
        make_pendulum_system(q0=0.0, p0=0.0)
    with pytest.raises(ValueError):
        make_pendulum_system(q0=0.0, p0=3.0)
