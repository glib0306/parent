"""Learning-risk classification with explanations (Logistic Regression, FR-190).

Explanation: for a linear model on standardised inputs, the log-odds are
    intercept + sum_i coef_i * z_i
so ``coef_i * z_i`` is feature i's additive contribution to the log-odds
relative to an average student. Positive = pushes towards risk.

Risk level: p < 0.35 low, 0.35 <= p < 0.65 medium, p >= 0.65 high
(``config.RISK_LOW_MAX`` / ``RISK_MEDIUM_MAX``).

Confidence (0..1) is a documented heuristic, not a statistical guarantee:
    confidence = coverage * (0.5 + 0.5 * margin)
  coverage = share of evidence present (assessments up to 6, attendance, homework)
  margin   = distance of p from the nearest level boundary, divided by the
             half-width of the level's band (1.0 = deep inside the band).
"""
import logging
import math

import numpy as np
import pandas as pd
import sklearn

import config
from features.risk_features import RISK_FEATURES, data_coverage, describe_factor, has_any_evidence
from models import registry

log = logging.getLogger("slppcs.inference.risk")

MAX_FACTORS = 5


def level_for(p):
    if p < config.RISK_LOW_MAX:
        return "low"
    if p < config.RISK_MEDIUM_MAX:
        return "medium"
    return "high"


def _margin(p):
    bands = [(0.0, config.RISK_LOW_MAX), (config.RISK_LOW_MAX, config.RISK_MEDIUM_MAX),
             (config.RISK_MEDIUM_MAX, 1.0)]
    for lo, hi in bands:
        if lo <= p <= hi:
            # outer edges (0 and 1) are not decision boundaries
            dist = min(p - lo if lo > 0 else float("inf"), hi - p if hi < 1 else float("inf"))
            half = (hi - lo) if (lo == 0 or hi == 1) else (hi - lo) / 2.0
            return float(min(1.0, dist / half))
    return 0.0


class RiskModel(object):
    def __init__(self, artifact):
        self.artifact = artifact
        self.pipeline = artifact["pipeline"]
        self.version = artifact["version"]

    @classmethod
    def load_or_train(cls, train_n=2000):
        art = registry.load_risk_artifact()
        stale = (art is None or art.get("version") != config.MODEL_VERSION
                 or art.get("sklearn_version") != sklearn.__version__
                 or art.get("features") != RISK_FEATURES)
        if stale:
            log.warning("risk model artifact missing or stale at %s - training now", registry.risk_artifact_path())
            from training.train import train_and_save
            art = train_and_save(n=train_n)
        return cls(art)

    def predict(self, features, payload, n_assessments):
        if not has_any_evidence(features):
            return {"level": "insufficient_data", "probability": None, "confidence": None, "factors": []}
        X = pd.DataFrame([features], columns=RISK_FEATURES)
        p = float(self.pipeline.predict_proba(X)[0, 1])

        imputer = self.pipeline.named_steps["impute"]
        scaler = self.pipeline.named_steps["scale"]
        coef = self.pipeline.named_steps["clf"].coef_[0]
        z = scaler.transform(imputer.transform(X))[0]
        contrib = coef * z

        order = np.argsort(-np.abs(contrib))
        factors = []
        for i in order:
            name = RISK_FEATURES[i]
            raw = features[name]
            if math.isnan(raw) or abs(contrib[i]) < 0.05:
                continue  # imputed or negligible - not an explanation
            factors.append({"feature": name, "value": round(raw, 1), "contribution": round(float(contrib[i]), 2),
                            "description": describe_factor(name, raw, contrib[i])})
            if len(factors) >= MAX_FACTORS:
                break

        coverage = data_coverage(payload, n_assessments)
        confidence = coverage * (0.5 + 0.5 * _margin(p))
        return {"level": level_for(p), "probability": round(p, 2), "confidence": round(confidence, 2),
                "factors": factors}
