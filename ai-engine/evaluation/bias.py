"""Bias monitoring (FR-192).

The group attribute is supplied separately from the features and is used only
here, after prediction. For each group we report accuracy, ROC-AUC, selection
rate (share flagged), true-positive rate, false-positive rate and Brier score,
then the largest between-group gap for each metric. Gaps above
``config.BIAS_GAP_WARNING`` are listed under ``flags`` for human review; the
service does not auto-correct them.
"""
import numpy as np
from sklearn.metrics import brier_score_loss, roc_auc_score

import config


def _r(v):
    return None if v is None else round(float(v), 4)


def _group_metrics(y, p, threshold):
    pred = (p >= threshold).astype(int)
    pos, neg = y == 1, y == 0
    return {
        "n": int(len(y)),
        "base_rate": _r(y.mean()),
        "accuracy": _r((pred == y).mean()),
        "roc_auc": _r(roc_auc_score(y, p)) if len(np.unique(y)) == 2 else None,
        "selection_rate": _r(pred.mean()),
        "true_positive_rate": _r(pred[pos].mean()) if pos.any() else None,
        "false_positive_rate": _r(pred[neg].mean()) if neg.any() else None,
        "brier_score": _r(brier_score_loss(y, p)),
    }


def bias_report(y_true, prob, groups, threshold=0.5):
    y_true, prob, groups = np.asarray(y_true), np.asarray(prob), np.asarray(groups)
    per_group = {str(g): _group_metrics(y_true[groups == g], prob[groups == g], threshold)
                 for g in sorted(np.unique(groups))}
    gaps, flags = {}, []
    for metric in ("accuracy", "roc_auc", "selection_rate", "true_positive_rate",
                   "false_positive_rate", "brier_score"):
        vals = [m[metric] for m in per_group.values() if m[metric] is not None]
        if len(vals) >= 2:
            gaps[metric] = _r(max(vals) - min(vals))
            if gaps[metric] > config.BIAS_GAP_WARNING:
                flags.append("%s gap %.3f exceeds %.2f" % (metric, gaps[metric], config.BIAS_GAP_WARNING))
    return {
        "attribute": "synthetic_group (evaluation only, never a model input)",
        "decision_threshold": threshold,
        "per_group": per_group,
        "gaps": gaps,
        "gap_warning_threshold": config.BIAS_GAP_WARNING,
        "flags": flags,
        "status": "review_required" if flags else "within_threshold",
    }
