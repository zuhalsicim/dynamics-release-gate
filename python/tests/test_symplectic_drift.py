# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

import json
import math
import subprocess
import sys
from pathlib import Path

import pytest

import symplectic_drift as sd

SCRIPT_PATH = Path(__file__).resolve().parents[1] / "symplectic_drift.py"


def test_short_horizon_rk4_order_and_accuracy_advantage():
    """4th-order RK4 beats 2nd-order symplectic solvers on 1-orbit error and convergence rate."""
    coarse = sd.evaluate_benchmark("kepler", dt=0.02, orbits=1, max_symplectic_energy_drift=0.05)
    fine = sd.evaluate_benchmark("kepler", dt=0.01, orbits=1, max_symplectic_energy_drift=0.05)

    rk4_c = coarse.integrators["rk4"]
    verlet_c = coarse.integrators["velocity_verlet"]
    mid_c = coarse.integrators["implicit_midpoint"]

    assert rk4_c.one_orbit_position_error < 1e-3 * verlet_c.one_orbit_position_error
    assert rk4_c.one_orbit_position_error < 1e-3 * mid_c.one_orbit_position_error

    # Halving dt should reduce error by ~2^4 = 16 for RK4 and ~2^2 = 4 for 2nd-order methods.
    rk4_order = math.log2(
        rk4_c.one_orbit_state_error / fine.integrators["rk4"].one_orbit_state_error
    )
    verlet_order = math.log2(
        verlet_c.one_orbit_state_error
        / fine.integrators["velocity_verlet"].one_orbit_state_error
    )
    mid_order = math.log2(
        mid_c.one_orbit_state_error
        / fine.integrators["implicit_midpoint"].one_orbit_state_error
    )
    assert 3.8 <= rk4_order <= 4.2
    assert 1.8 <= verlet_order <= 2.2
    assert 1.8 <= mid_order <= 2.2


def test_kepler_long_horizon_energy_drift_separation():
    """RK4 accumulates secular energy drift while symplectic integrators stay bounded."""
    short_run = sd.evaluate_benchmark(
        "kepler", dt=0.08, orbits=10, max_symplectic_energy_drift=0.06
    )
    long_run = sd.evaluate_benchmark(
        "kepler", dt=0.08, orbits=100, max_symplectic_energy_drift=0.06
    )

    rk4_short = short_run.integrators["rk4"]
    rk4_long = long_run.integrators["rk4"]
    verlet_short = short_run.integrators["velocity_verlet"]
    verlet_long = long_run.integrators["velocity_verlet"]
    mid_short = short_run.integrators["implicit_midpoint"]
    mid_long = long_run.integrators["implicit_midpoint"]

    # RK4 energy error grows linearly with orbit count and overtakes both symplectic solvers.
    assert rk4_long.final_relative_energy_drift > 8.0 * rk4_short.final_relative_energy_drift
    assert rk4_long.max_relative_energy_drift > verlet_long.max_relative_energy_drift
    assert rk4_long.max_relative_energy_drift > mid_long.max_relative_energy_drift

    # Symplectic max energy oscillation stays bounded across a 10x longer rollout.
    assert math.isclose(
        verlet_long.max_relative_energy_drift,
        verlet_short.max_relative_energy_drift,
        rel_tol=1e-2,
    )
    assert math.isclose(
        mid_long.max_relative_energy_drift,
        mid_short.max_relative_energy_drift,
        rel_tol=1e-2,
    )

    # RK4 secular energy drift slope is orders of magnitude steeper than symplectic methods.
    assert abs(rk4_long.secular_energy_drift_slope) > 100.0 * abs(
        verlet_long.secular_energy_drift_slope
    )
    assert abs(rk4_long.secular_energy_drift_slope) > 100.0 * abs(
        mid_long.secular_energy_drift_slope
    )


def test_kepler_symplectic_angular_momentum_conservation():
    """Velocity Verlet and Implicit Midpoint conserve angular momentum to near machine precision."""
    report = sd.evaluate_benchmark(
        "kepler", dt=0.05, orbits=50, max_symplectic_energy_drift=0.025
    )

    verlet_dl = report.integrators["velocity_verlet"].max_angular_momentum_drift
    mid_dl = report.integrators["implicit_midpoint"].max_angular_momentum_drift
    rk4_dl = report.integrators["rk4"].max_angular_momentum_drift

    assert verlet_dl is not None and verlet_dl < 1e-11
    assert mid_dl is not None and mid_dl < 1e-11
    assert rk4_dl is not None and rk4_dl > 1e-4


def test_implicit_midpoint_fixed_point_matches_newton():
    """Implicit midpoint without an explicit Jacobian converges via fixed-point to the same state."""
    kepler = sd.make_kepler_system(0.6)
    q_newton, p_newton = sd.step_implicit_midpoint(
        kepler.q0, kepler.p0, 0.05, kepler.force, kepler.force_jacobian, tol=1e-13
    )
    q_fp, p_fp = sd.step_implicit_midpoint(
        kepler.q0, kepler.p0, 0.05, kepler.force, None, tol=1e-13
    )
    for a, b in zip(q_newton + p_newton, q_fp + p_fp):
        assert math.isclose(a, b, rel_tol=0.0, abs_tol=1e-12)


def test_nonlinear_pendulum_energy_conservation_and_period():
    """Nonlinear pendulum keeps symplectic energy bounded and matches exact AGM period."""
    # Small-angle limit T -> 2*pi; q0 = pi/2 has exact T = 4 K(1/sqrt(2)) = 7.4162987092...
    assert math.isclose(sd.pendulum_exact_period(0.0), 2.0 * math.pi, rel_tol=1e-15)
    assert math.isclose(
        sd.pendulum_exact_period(0.5 * math.pi), 7.416298709205487, rel_tol=1e-12
    )

    report = sd.evaluate_benchmark(
        "pendulum", dt=0.05, orbits=50, max_symplectic_energy_drift=0.02
    )
    assert report.passed is True

    rk4 = report.integrators["rk4"]
    verlet = report.integrators["velocity_verlet"]
    mid = report.integrators["implicit_midpoint"]

    # RK4 is more accurate over 1 orbit, but has steeper secular energy drift over 50 orbits.
    assert rk4.one_orbit_state_error < verlet.one_orbit_state_error
    assert rk4.one_orbit_state_error < mid.one_orbit_state_error
    assert verlet.max_relative_energy_drift < 1e-3
    assert mid.max_relative_energy_drift < 1e-3
    assert abs(rk4.secular_energy_drift_slope) > 10.0 * abs(
        verlet.secular_energy_drift_slope
    )
    assert abs(rk4.secular_energy_drift_slope) > 10.0 * abs(
        mid.secular_energy_drift_slope
    )
    assert verlet.max_angular_momentum_drift is None


def test_cli_json_pass_and_fail_exit_codes():
    """CLI emits valid JSON and exits 0 on pass and 1 on drift violations or bad arguments."""
    proc_pass = subprocess.run(
        [
            sys.executable,
            str(SCRIPT_PATH),
            "--benchmark",
            "all",
            "--dt",
            "0.04",
            "--orbits",
            "20",
            "--max-symplectic-energy-drift",
            "0.02",
            "--json",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc_pass.returncode == 0
    payload = json.loads(proc_pass.stdout)
    assert payload["passed"] is True
    assert set(payload["benchmarks"].keys()) == {"kepler", "pendulum"}
    assert (
        payload["benchmarks"]["kepler"]["integrators"]["velocity_verlet"][
            "max_angular_momentum_drift"
        ]
        < 1e-11
    )

    proc_fail = subprocess.run(
        [
            sys.executable,
            str(SCRIPT_PATH),
            "--benchmark",
            "kepler",
            "--dt",
            "0.05",
            "--orbits",
            "10",
            "--max-symplectic-energy-drift",
            "1e-5",
            "--json",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc_fail.returncode == 1
    fail_payload = json.loads(proc_fail.stdout)
    assert fail_payload["passed"] is False

    for bad_args in (
        ["--dt", "-0.05"],
        ["--orbits", "0"],
        ["--max-symplectic-energy-drift", "0"],
        ["--eccentricity", "1.0"],
        ["--benchmark", "nonexistent"],
    ):
        proc_bad = subprocess.run(
            [sys.executable, str(SCRIPT_PATH), *bad_args],
            capture_output=True,
            text=True,
            check=False,
        )
        assert proc_bad.returncode == 1
        assert "error:" in proc_bad.stderr.lower()


@pytest.mark.parametrize("bad_e", [-0.1, 1.0, float("nan")])
def test_invalid_kepler_eccentricity_raises(bad_e: float):
    with pytest.raises(ValueError):
        sd.make_kepler_system(bad_e)


def test_pendulum_small_amplitude_energy_avoids_cancellation():
    """Cancellation-safe potential 2*sin^2(q/2) preserves tiny positive libration energies."""
    sys_small_p = sd.make_pendulum_system(q0=0.0, p0=1e-8)
    assert math.isclose(
        sys_small_p.hamiltonian(sys_small_p.q0, sys_small_p.p0), 5e-17, rel_tol=1e-12
    )
    assert math.isclose(sys_small_p.exact_period, 2.0 * math.pi, rel_tol=1e-12)

    sys_small_q = sd.make_pendulum_system(q0=1e-8, p0=0.0)
    assert math.isclose(
        sys_small_q.hamiltonian(sys_small_q.q0, sys_small_q.p0), 5e-17, rel_tol=1e-12
    )
    assert math.isclose(sys_small_q.exact_period, 2.0 * math.pi, rel_tol=1e-12)
