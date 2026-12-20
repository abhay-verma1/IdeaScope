# Time backtest results

Generated 2026-10-28 by `pnpm --filter @ideascope/eval backtest`.
40 repos drawn at random (seed 0.42) from canonical repos with 30+ commits and a first release at least 7 days after creation. Median actual time to first release: 56 days.

| Method                         | Answered | Actual inside p25–p75 | Median abs. log error | Median predicted ÷ actual |
| ------------------------------ | -------- | --------------------- | --------------------- | ------------------------- |
| T1: time to first release      | 33 of 40 | 45%                   | 1.04                  | 1.37                      |
| T2: commits ÷ pace             | 40 of 40 | 33%                   | 1.31                  | 2.89                      |
| Shown in the app (T1, else T2) | 40 of 40 | 40%                   | 1.13                  | 1.61                      |
| T4: COCOMO schedule            | 37 of 40 | 14%                   | 1.61                  | 5.02                      |

A log error of 0.69 means typically off by a factor of 2. An honest p25–p75 range should contain the actual value about half the time.
