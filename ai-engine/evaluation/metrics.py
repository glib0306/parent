"""Model evaluation (FR-191, SRS 9.4 "models shall be evaluated before deployment")."""
import numpy as np
from sklearn.metrics import (accuracy_score, brier_score_loss, f1_score, precision_score,
                             recall_score, roc_auc_score)

from features.trend import fit_trend, label_for_slope


def _r(v, nd=4):
    return None if v is None else round(float(v), nd)


def classification_metrics(y_true, prob, threshold=0.5):
    y_true = np.asarray(y_true)
    prob = np.asarray(prob)
    pred = (prob >= threshold).astype(int)
    auc = roc_auc_score(y_true, prob) if len(np.unique(y_true)) == 2 else None
    return {
        "n": int(len(y_true)),
        "positive_rate": _r(y_true.mean()),
        "decision_threshold": threshold,
        "accuracy": _r(accuracy_score(y_true, pred)),
        "roc_auc": _r(auc),
        "precision": _r(precision_score(y_true, pred, zero_division=0)),
        "recall": _r(recall_score(y_true, pred, zero_division=0)),
        "f1": _r(f1_score(y_true, pred, zero_division=0)),
        "brier_score": _r(brier_score_loss(y_true, prob)),
    }


def calibration_table(y_true, prob, bins=5):
    """Mean predicted probability vs observed rate per probability bin."""
    y_true = np.asarray(y_true)
    prob = np.asarray(prob)
    edges = np.linspace(0, 1, bins + 1)
    rows = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (prob >= lo) & ((prob < hi) if hi < 1 else (prob <= hi))
        if m.sum() == 0:
            continue
        rows.append({"bin": "%.1f-%.1f" % (lo, hi), "n": int(m.sum()),
                     "mean_predicted": _r(prob[m].mean()), "observed_rate": _r(y_true[m].mean())})
    return rows


def trend_label_accuracy(series):
    """How often the Linear Regression trend label matches the generator's true trend."""
    hits = 0
    abs_err = []
    for s in series:
        fit = fit_trend(s["days"], s["values"])
        truth = label_for_slope(s["true_slope_per_30d"])
        hits += int(fit["trend"] == truth)
        if fit["slope_per_30d"] is not None:
            abs_err.append(abs(fit["slope_per_30d"] - s["true_slope_per_30d"]))
    return {"n_series": len(series), "label_accuracy": _r(hits / float(len(series))),
            "slope_mae_per_30d": _r(np.mean(abs_err)) if abs_err else None}
