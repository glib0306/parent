"""Train, evaluate and persist the learning-risk classifier.

    python -m training.train [--n 2000] [--seed 42]

Pipeline: median imputation -> standardisation -> Logistic Regression.
Writes models/artifacts/risk_model.joblib and models/artifacts/metrics.json
(or $AI_ARTIFACT_DIR). The synthetic ``group`` attribute is split off before
feature extraction and only used by the bias report.

Why no Gradient Boosting / Random Forest model (SRS 9.3 lists them as
*proposed*): the per-student series are short (a handful of results per
subject), so a next-result estimate must come from the student's own history,
where Linear Regression gives a transparent slope and an honest prediction
interval. A population-level boosted model trained on synthetic data would
mainly learn the generator's assumptions and could not explain itself to a
teacher. Revisit once real, consented historical data exists.
"""
import argparse
import datetime
import logging
import time

import numpy as np
import pandas as pd
import sklearn
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

import config
from datasets import synthetic
from evaluation import bias, metrics
from features.risk_features import RISK_FEATURES, build_risk_features
from models import registry
from preprocessing.validation import validate_student_payload

log = logging.getLogger("slppcs.training")


def build_matrix(records):
    rows = [build_risk_features(validate_student_payload(r["payload"])) for r in records]
    X = pd.DataFrame(rows, columns=RISK_FEATURES)
    y = np.array([r["at_risk"] for r in records])
    groups = np.array([r["group"] for r in records])
    return X, y, groups


def make_pipeline():
    return Pipeline([
        ("impute", SimpleImputer(strategy="median")),
        ("scale", StandardScaler()),
        ("clf", LogisticRegression(C=1.0, max_iter=1000)),
    ])


def train_and_save(n=2000, seed=config.RANDOM_SEED):
    t0 = time.time()
    records = synthetic.generate(n=n, seed=seed)
    X, y, groups = build_matrix(records)
    assert "group" not in X.columns  # protected/proxy attribute never reaches the model

    X_tr, X_te, y_tr, y_te, g_tr, g_te = train_test_split(
        X, y, groups, test_size=0.25, random_state=seed, stratify=y)
    pipe = make_pipeline().fit(X_tr, y_tr)
    prob = pipe.predict_proba(X_te)[:, 1]

    clf = pipe.named_steps["clf"]
    result = {
        "model_version": config.MODEL_VERSION,
        "training_data": {"source": "synthetic (datasets/synthetic.py)", "n_students": n, "seed": seed,
                          "n_train": int(len(y_tr)), "n_test": int(len(y_te)),
                          "positive_rate": round(float(y.mean()), 4)},
        "features": RISK_FEATURES,
        "coefficients": {f: round(float(c), 4) for f, c in zip(RISK_FEATURES, clf.coef_[0])},
        "test": metrics.classification_metrics(y_te, prob),
        "calibration": metrics.calibration_table(y_te, prob),
        "bias": bias.bias_report(y_te, prob, g_te),
        "trend_eval": metrics.trend_label_accuracy(synthetic.generate_trend_series()),
        "risk_levels": {"low": "p < %.2f" % config.RISK_LOW_MAX,
                        "medium": "%.2f <= p < %.2f" % (config.RISK_LOW_MAX, config.RISK_MEDIUM_MAX),
                        "high": "p >= %.2f" % config.RISK_MEDIUM_MAX},
    }
    trained_at = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    result["trained_at"] = trained_at
    artifact = {
        "pipeline": pipe,
        "features": RISK_FEATURES,
        "version": config.MODEL_VERSION,
        "sklearn_version": sklearn.__version__,
        "trained_at": trained_at,
        "metrics": result,
    }
    registry.save_risk_artifact(artifact, result)
    log.info("trained %s in %.1fs: AUC=%s", config.MODEL_VERSION, time.time() - t0, result["test"]["roc_auc"])
    return artifact


def main():
    ap = argparse.ArgumentParser(description="Train the SLPPCS risk model on synthetic data")
    ap.add_argument("--n", type=int, default=2000, help="number of synthetic students")
    ap.add_argument("--seed", type=int, default=config.RANDOM_SEED)
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    art = train_and_save(n=args.n, seed=args.seed)
    m = art["metrics"]
    print("model_version:", art["version"])
    print("artifact:     ", registry.risk_artifact_path())
    print("metrics file: ", registry.metrics_path())
    print("test metrics: ", m["test"])
    print("bias gaps:    ", m["bias"]["gaps"], "->", m["bias"]["status"])
    print("trend eval:   ", m["trend_eval"])


if __name__ == "__main__":
    main()
