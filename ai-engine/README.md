# SLPPCS AI engine

Python service behind the Node backend's `/ai/*` routes. It implements the
"Internal AI service contract (Node → Python)" in `../documentation/API.md`.
All output is **advisory** (FR-193): every response carries `advisory: true`,
`model_version` and the disclaimer text.

Requires Python 3.7 (SRS 9.1). Tested on CPython 3.7.9 / Windows.

## Setup

```powershell
cd ai-engine
python -m venv .venv
.venv\Scripts\python -m pip install --upgrade "pip<24.1"
.venv\Scripts\python -m pip install -r requirements.txt
```

(Git Bash: use `.venv/Scripts/python`; Linux/macOS: `.venv/bin/python`.)

## Train

```powershell
.venv\Scripts\python -m training.train            # 2000 synthetic students, ~20 s
.venv\Scripts\python -m training.train --n 5000 --seed 1
```

Writes `models/artifacts/risk_model.joblib` and `models/artifacts/metrics.json`
(test accuracy, ROC-AUC, precision/recall/F1, Brier score, calibration table,
per-group bias report, trend-labeller accuracy). Override the folder with
`AI_ARTIFACT_DIR`. If the artifact is missing or was built by a different
model version / scikit-learn version, the service trains it on start-up.

## Run

```powershell
$env:AI_INTERNAL_KEY = "a-long-random-secret"   # must match the Node backend
.venv\Scripts\python -m api.server               # waitress on 127.0.0.1:5001
.venv\Scripts\python -m api.server --dev         # Flask dev server (debugging only)
```

| Env var | Default | |
|---|---|---|
| `AI_HOST` | `127.0.0.1` | bind address (keep it on loopback / private network) |
| `AI_PORT` | `5001` | |
| `AI_INTERNAL_KEY` | `dev-internal-key-change-me` | shared secret, sent as `X-Internal-Key` |
| `AI_ARTIFACT_DIR` | `models/artifacts` | model artifact folder |

```bash
curl http://127.0.0.1:5001/health
curl -X POST http://127.0.0.1:5001/v1/analyze/student \
  -H "X-Internal-Key: dev-internal-key-change-me" -H "Content-Type: application/json" \
  -d '{"student_id":7,"assessments":[{"subject_id":1,"subject_name":"Mathematics","date":"2026-10-03","percentage":72.5}]}'
```

Routes: `GET /health` (no key), `GET /v1/models`, `POST /v1/analyze/student`,
`POST /v1/analyze/class`. Errors are always JSON:
`{"error": {"code": "VALIDATION_ERROR" | "UNAUTHORIZED" | "NOT_FOUND" | "METHOD_NOT_ALLOWED" | "PAYLOAD_TOO_LARGE" | "INTERNAL_ERROR", "message": "...", "field": "..."}}`
(`field` only on validation errors). Limits: body 2 MiB, 2000 assessments,
400 recent attendance records, 500 students per class.

## Test

```powershell
.venv\Scripts\python -m pytest
```

Tests train a small model in a temporary folder, so they don't touch
`models/artifacts`.

## Layout

| Folder | Contents |
|---|---|
| `datasets/` | `synthetic.py` – documented synthetic student generator (no real data exists yet) |
| `preprocessing/` | `validation.py` request validation, `cleaning.py` dedupe/sort/convert |
| `features/` | `trend.py` linear-regression trends, `engagement.py` attendance/homework, `risk_features.py` |
| `models/` | `registry.py` artifact I/O + `/v1/models` catalogue; `artifacts/` (generated) |
| `training/` | `train.py` – `python -m training.train` |
| `evaluation/` | `metrics.py` (accuracy, AUC, Brier, calibration, trend accuracy), `bias.py` (FR-192) |
| `inference/` | `student.py`, `risk.py`, `anomaly.py`, `class_analysis.py` |
| `recommendations/` | `rules.py` – transparent rules, each with a numeric rationale |
| `api/` | `app.py` Flask app, `server.py` entry point |
| `config.py` | every threshold in one place |

## Methods (SRS 9.3)

| Algorithm | Where | Notes |
|---|---|---|
| Linear Regression | `features/trend.py` | per-subject and overall slope, reported per 30 days. **improving** if slope ≥ +2.0 points/30 days, **declining** if ≤ −2.0, else **stable**; needs ≥ 3 results on ≥ 2 dates, else `insufficient_data`. Overall trend centres each subject on its own mean first. Next result = line one typical gap after the last result, with an 80 % OLS prediction interval (min ±2.5), clipped to 0–100. |
| Logistic Regression | `inference/risk.py` | median impute → standardise → LR. Levels: p < 0.35 low, < 0.65 medium, else high. Factors: `coef × standardised value` (log-odds contribution vs an average student); imputed features are not offered as explanations. `confidence = coverage × (0.5 + 0.5 × margin)`, a heuristic combining data coverage and distance from the nearest level boundary. |
| K-Means | `inference/class_analysis.py` | on average / attendance / homework (standardised); k = 2..4 by silhouette; skipped under 4 students. Labels from centroids (≥80 high performers, 65–80 mid-range, 50–65 developing, <50 needing support, plus "attendance concerns"/"homework gaps" qualifiers). |
| Isolation Forest | `inference/anomaly.py` | on per-subject residuals when ≥ 8 results (confirmed by modified z ≥ 2.5); robust modified z ≥ 3.5 for 4–7 results; nothing under 4. Also requires ≥ 10 points from typical. |
| Rules (instead of Decision Tree) | `recommendations/rules.py` | no outcome data to learn splits from yet; rules are readable and each recommendation cites its numbers. |
| Gradient Boosting / Random Forest | not used | per-student series are short, so the next-result estimate comes from the student's own history (Linear Regression, with an interval). A population-level boosted model trained only on synthetic data would mostly reproduce the generator's assumptions and is harder to explain to teachers. Revisit when real, consented historical data exists. |

## Synthetic data and bias monitoring

`datasets/synthetic.py` documents every generative assumption. The label is
a *future* end-of-term attainment below 55 %, only partly visible in the
inputs. Each synthetic record carries a `group` attribute standing in for a
protected characteristic; it is kept outside the payload, never reaches
feature extraction or the model, and is used only by `evaluation/bias.py`,
which reports accuracy, AUC, selection rate, TPR, FPR and Brier score per group
and the largest gap. Gaps > 0.10 are flagged `review_required`. Protected
characteristics are not model inputs (SRS 9.4).

Metrics on synthetic data show the pipeline works; they say nothing about
accuracy on real students. Re-evaluate before relying on the model.
