# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Public package exports for dynamics_gate with lazy NumPy loading."""

from __future__ import annotations

import importlib
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .gate import (
        GateDecision,
        GatePolicy,
        binary_auroc,
        bootstrap_auroc_ci,
        evaluate_capability_gate,
    )

_GATE_EXPORTS = {
    "GateDecision",
    "GatePolicy",
    "binary_auroc",
    "bootstrap_auroc_ci",
    "evaluate_capability_gate",
}

__all__ = [
    "GateDecision",
    "GatePolicy",
    "binary_auroc",
    "bootstrap_auroc_ci",
    "evaluate_capability_gate",
]


def __getattr__(name: str) -> Any:
    if name in _GATE_EXPORTS:
        gate_mod = importlib.import_module(".gate", __name__)
        val = getattr(gate_mod, name)
        globals()[name] = val
        return val
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
