"""Persisted model artifacts and the model catalogue served at /v1/models (FR-186)."""
import json
import os

import joblib

import config

RISK_ARTIFACT = "risk_model.joblib"
METRICS_FILE = "metrics.json"


def risk_artifact_path():
    return os.path.join(config.artifact_dir(), RISK_ARTIFACT)


def metrics_path():
    return os.path.join(config.artifact_dir(), METRICS_FILE)


def save_risk_artifact(artifact, metrics):
    os.makedirs(config.artifact_dir(), exist_ok=True)
    joblib.dump(artifact, risk_artifact_path())
    with open(metrics_path(), "w") as fh:
        json.dump(metrics, fh, indent=2)


def load_risk_artifact():
    path = risk_artifact_path()
    if not os.path.exists(path):
        return None
    try:
        return joblib.load(path)
    except Exception:  # corrupt / incompatible pickle -> caller retrains
        return None


def catalogue(risk_artifact):
    """Contract: { models: [{ code, name, algorithm, version, trained_at, metrics }] }"""
    m = (risk_artifact or {}).get("metrics", {})
    trained_at = (risk_artifact or {}).get("trained_at")
    v = config.MODEL_VERSION
    return [
        {"code": "risk_classifier", "name": "Learning risk classification",
         "algorithm": "logistic_regression", "version": v, "trained_at": trained_at,
         "metrics": {"test": m.get("test"), "bias": m.get("bias"), "training_data": m.get("training_data")}},
        {"code": "performance_trend", "name": "Performance trend and next-result estimate",
         "algorithm": "linear_regression", "version": v, "trained_at": None,
         "metrics": dict(m.get("trend_eval") or {}, fitted="per request on the student's own results",
                         slope_threshold_per_30d=config.TREND_SLOPE_THRESHOLD,
                         prediction_interval=config.PREDICTION_INTERVAL)},
        {"code": "result_anomaly", "name": "Unusual result detection",
         "algorithm": "isolation_forest+robust_z", "version": v, "trained_at": None,
         "metrics": {"fitted": "per request", "isolation_forest_min_points": config.ISOLATION_FOREST_MIN_POINTS,
                     "robust_z_threshold": config.ROBUST_Z_THRESHOLD}},
        {"code": "class_clustering", "name": "Class learning-pattern groups",
         "algorithm": "kmeans", "version": v, "trained_at": None,
         "metrics": {"fitted": "per request", "min_students": config.CLUSTER_MIN_STUDENTS,
                     "k_selection": "silhouette, k=2..%d" % config.CLUSTER_MAX_K}},
        {"code": "recommendations", "name": "Learning recommendations",
         "algorithm": "transparent_rules", "version": v, "trained_at": None,
         "metrics": {"fitted": "not trained; deterministic documented rules"}},
    ]
