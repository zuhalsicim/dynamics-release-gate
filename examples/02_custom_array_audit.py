# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Pure-stdlib example: compare 4th-order RK4 against 2nd-order symplectic integrators."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

from dynamics_gate.audit import evaluate_benchmark, run_suite  # noqa: E402


def main() -> None:
    report = evaluate_benchmark(
        "kepler",
        dt=0.08,
        orbits=100,
        max_symplectic_energy_drift=0.06,
        eccentricity=0.6,
    )
    rk4 = report.integrators["rk4"]
    verlet = report.integrators["velocity_verlet"]
    midpoint = report.integrators["implicit_midpoint"]

    assert report.passed is True
    assert rk4.one_orbit_state_error < verlet.one_orbit_state_error
    assert rk4.max_relative_energy_drift > verlet.max_relative_energy_drift
    assert abs(rk4.secular_energy_drift_slope) > 100.0 * abs(verlet.secular_energy_drift_slope)
    assert verlet.max_angular_momentum_drift is not None and verlet.max_angular_momentum_drift < 1e-12
    assert midpoint.max_angular_momentum_drift is not None and midpoint.max_angular_momentum_drift < 1e-12

    suite = run_suite("all", dt=0.04, orbits=50, max_symplectic_energy_drift=0.02)
    assert suite["passed"] is True

    print(
        f"Kepler 100 orbits: 1-orbit err RK4={rk4.one_orbit_state_error:.2e} "
        f"vs Verlet={verlet.one_orbit_state_error:.2e} | "
        f"max |dE/H| RK4={rk4.max_relative_energy_drift:.2e} "
        f"vs Verlet={verlet.max_relative_energy_drift:.2e} | "
        f"Verlet max |dL|={verlet.max_angular_momentum_drift:.2e}"
    )


if __name__ == "__main__":
    main()
