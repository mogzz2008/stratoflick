# Balance: bot playtests

`npm run balance` plays **100 seeded runs for each of 4 simulated player profiles**: novice, casual, regular and pro. Each profile models reaction time, aim error, hand speed, tracking lag and impulsiveness. The runs use the exact `sim.js` the browser uses, and the results are scored against 8 design goals. The bot profiles were frozen before tuning: only the *game* config changed.

- First draft: [`balance/v0-report.md`](balance/v0-report.md), produced by [`balance/v0-config.json`](balance/v0-config.json). **4 / 8 goals.**
- Current: [`balance/latest.md`](balance/latest.md) ([json](balance/latest.json)). **8 / 8 goals.**

| Goal | First draft | Current |
|---|---|---|
| Novice median ≥ 15% of pro median | 6.5% ❌ | 15.4% ✅ |
| Novice tracking ≥ 15% | 5.7% ❌ | 19.3% ✅ |
| Pro CV ≤ 0.20 (skill, not luck) | 0.24 ❌ | 0.096 ✅ |
| Every trial ≥ 20% of a regular's score | 52 / 10 / 38% ❌ | 37 / 37 / 27% ✅ |

Current medians: novice 12,687 · casual 23,446 · regular 45,049 · pro 82,616. Rank cut-offs in `config.js` were set from these numbers.

Regenerate the reports with `node scripts/balance.mjs --write`.
