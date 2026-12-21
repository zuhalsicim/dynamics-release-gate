# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Pure-stdlib CLI entrypoint for symplectic vs RK4 Hamiltonian energy-drift gating."""

from __future__ import annotations

import argparse
import json
import sys
from typing import NoReturn

from .audit import format_text_report, run_suite


class _ExitOneArgumentParser(argparse.ArgumentParser):
    """ArgumentParser that raises ValueError on parse errors for exit code 1."""

    def error(self, message: str) -> NoReturn:
        raise ValueError(message)


def build_parser() -> argparse.ArgumentParser:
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
    parser = build_parser()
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
