# Contributing

Contributions that add dynamical-systems benchmarks, symplectic or stiff integrator checks, or statistical early-warning diagnostics are welcome.

## Local Setup and Verification

Python (`>= 3.10`, tested on `3.12`) and Node.js (`>= 22`, pinned in `.nvmrc`):

```bash
pip install -e "./python[dev]"
python scripts/check_spdx.py
pytest python/tests -v
python python/symplectic_drift.py --benchmark all --dt 0.04 --orbits 50 --max-symplectic-energy-drift 0.02
python examples/01_quickstart.py
python examples/02_custom_array_audit.py

cd web
npm ci
npm test
npm run build
```

## Engineering Standards

- Every `.py`, `.ts`, `.tsx`, `.js`, `.mjs`, and `.css` source file must carry the 2-line Apache-2.0 SPDX header (`python scripts/check_spdx.py`).
- Keep `python/dynamics_gate/{integrators,audit,cli}.py` and `python/symplectic_drift.py` pure Python standard library so long-horizon Hamiltonian CI gates run without third-party dependencies.
- Keep individual source modules focused and under 550 lines, placing browser simulation math in `web/src/sim/` and reusable views in `web/src/components/`.
- Use LF (`\n`) line endings and plain technical prose without em-dashes or unverified claims.
