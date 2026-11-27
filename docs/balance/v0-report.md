### Baseline (first-draft tuning, docs/balance/v0-config.json)

| Profile | p10 | median | p90 | CV | accuracy | reaction | tracking | discipline | best combo | stage share (flick/track/storm) |
|---|---|---|---|---|---|---|---|---|---|---|
| novice | 3774 | 5183 | 6423 | 0.201 | 46.6% | 1413 ms | 5.7% | 72.6% | 5 | 72% / 15% / 13% |
| casual | 12431 | 15391 | 18615 | 0.191 | 71.8% | 1005 ms | 10.8% | 75.7% | 11.2 | 59% / 10% / 31% |
| regular | 27108 | 34058 | 47983 | 0.229 | 88% | 679 ms | 21.3% | 87.3% | 21.2 | 52% / 10% / 38% |
| pro | 61341 | 80163 | 108951 | 0.24 | 97% | 483 ms | 42.2% | 95.6% | 41.2 | 44% / 24% / 33% |

| Goal | Result | Measured |
|---|---|---|
| Run fits a booth slot (gameplay <= 95 s) | PASS | 93.1 s |
| Skill shows: medians strictly novice < casual < regular < pro | PASS | 5183 < 15391 < 34058 < 80163 |
| Skill separates: regular p90 < pro median | PASS | 47983 vs 80163 |
| First-timers are not crushed: novice median >= 15% of pro median | FAIL | 6.5% |
| Tracking is learnable: novice tracking >= 15% | FAIL | 5.7% |
| Tracking is not trivial: pro tracking <= 85% | PASS | 42.2% |
| Score reflects skill, not luck: pro CV <= 0.20 | FAIL | CV 0.24 |
| Every trial matters: each stage >= 20% of a regular player score | FAIL | 52% / 10% / 38% |

### Current tuning (public/src/config.js)

| Profile | p10 | median | p90 | CV | accuracy | reaction | tracking | discipline | best combo | stage share (flick/track/storm) |
|---|---|---|---|---|---|---|---|---|---|---|
| novice | 3774 | 5183 | 6423 | 0.201 | 46.6% | 1413 ms | 5.7% | 72.6% | 5 | 72% / 15% / 13% |
| casual | 12431 | 15391 | 18615 | 0.191 | 71.8% | 1005 ms | 10.8% | 75.7% | 11.2 | 59% / 10% / 31% |
| regular | 27108 | 34058 | 47983 | 0.229 | 88% | 679 ms | 21.3% | 87.3% | 21.2 | 52% / 10% / 38% |
| pro | 61341 | 80163 | 108951 | 0.24 | 97% | 483 ms | 42.2% | 95.6% | 41.2 | 44% / 24% / 33% |

| Goal | Result | Measured |
|---|---|---|
| Run fits a booth slot (gameplay <= 95 s) | PASS | 93.1 s |
| Skill shows: medians strictly novice < casual < regular < pro | PASS | 5183 < 15391 < 34058 < 80163 |
| Skill separates: regular p90 < pro median | PASS | 47983 vs 80163 |
| First-timers are not crushed: novice median >= 15% of pro median | FAIL | 6.5% |
| Tracking is learnable: novice tracking >= 15% | FAIL | 5.7% |
| Tracking is not trivial: pro tracking <= 85% | PASS | 42.2% |
| Score reflects skill, not luck: pro CV <= 0.20 | FAIL | CV 0.24 |
| Every trial matters: each stage >= 20% of a regular player score | FAIL | 52% / 10% / 38% |
