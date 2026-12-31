# Scientific validation

Basic development checks accompany each feature. Formal validation begins once the 3D editor can construct, simulate, save and reopen circuits.

1. Compare hand calculations and separately drawn reference circuits. Verify current balance, polarity, units and the mapping of readings back to the editor.
2. Reproduce published 3D circuits using the full application. Match geometry, device states, terminals, bias protocols and output definitions.
3. Fit device parameters on a declared subset. Freeze the revision and parameters before predicting independent observations.
4. Report numeric error, uncertainty, missing inputs, solver failures and the supported range. Retain reproducible run metadata and obtain an independent rerun before research claims.

## Candidate benchmarks

- [Stacked self-rectifying crossbars](https://www.nature.com/articles/ncomms15666), Figures 4 and 5.
- [Vertical memory leakage](https://www.mdpi.com/2072-666X/12/6/614), Figures 8 and 9.
- [Multilevel vertical memory](https://www.nature.com/articles/srep05780), Figures 1 and 2.

No benchmark has yet been reproduced. Agreement with a published simulation alone cannot establish physical accuracy.
