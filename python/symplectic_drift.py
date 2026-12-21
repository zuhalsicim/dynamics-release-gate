# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Backwards-compatible import and CLI entrypoint for symplectic energy-drift auditing.

Implementation lives in ``dynamics_gate.integrators``, ``dynamics_gate.audit``,
and ``dynamics_gate.cli`` using only the Python standard library.
"""

from __future__ import annotations

import sys
from pathlib import Path

_HERE = str(Path(__file__).resolve().parent)
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

from dynamics_gate.audit import (  # noqa: E402
    INTEGRATOR_SPECS,
    BenchmarkReport,
    IntegratorMetrics,
    evaluate_benchmark,
    evaluate_integrator,
    format_text_report,
    run_suite,
)
from dynamics_gate.cli import build_parser, main  # noqa: E402
from dynamics_gate.integrators import (  # noqa: E402
    AngularMomentumFn,
    ForceFn,
    ForceJacobianFn,
    HamiltonianFn,
    HamiltonianSystem,
    Vec,
    make_kepler_system,
    make_pendulum_system,
    pendulum_exact_period,
    step_implicit_midpoint,
    step_rk4,
    step_velocity_verlet,
)

__all__ = [
    "INTEGRATOR_SPECS",
    "AngularMomentumFn",
    "BenchmarkReport",
    "ForceFn",
    "ForceJacobianFn",
    "HamiltonianFn",
    "HamiltonianSystem",
    "IntegratorMetrics",
    "Vec",
    "build_parser",
    "evaluate_benchmark",
    "evaluate_integrator",
    "format_text_report",
    "main",
    "make_kepler_system",
    "make_pendulum_system",
    "pendulum_exact_period",
    "run_suite",
    "step_implicit_midpoint",
    "step_rk4",
    "step_velocity_verlet",
]

if __name__ == "__main__":
    raise SystemExit(main())
