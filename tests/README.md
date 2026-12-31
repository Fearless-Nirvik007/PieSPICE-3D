# Tests

- `test_ngspice.py` runs two independent DC divider cases against the installed console solver.
- `browser/render.spec.ts` builds `browser/cube.ts` with Vite and checks pixels with Playwright in an offline browser context.

See [Testing](../TESTING.md) for the commands. Keep fixtures small and independent of private measurements. Add application tests alongside each future feature.
