"""Performance trend estimation with Linear Regression (SRS 9.3, FR-177, FR-181).

Model: percentage = a + b * day, fitted by ordinary least squares
(``sklearn.linear_model.LinearRegression``). ``b * 30`` is reported as
``slope_per_30d`` (percentage points per 30 days).

Trend label (documented threshold, see ``config.TREND_SLOPE_THRESHOLD``):
  * fewer than ``TREND_MIN_POINTS`` results or <2 distinct dates -> "insufficient_data"
  * slope_per_30d >=  2.0  -> "improving"
  * slope_per_30d <= -2.0  -> "declining"
  * otherwise              -> "stable"

Next-result prediction: the fitted line evaluated one typical assessment gap
after the last result, with a classical OLS *prediction* interval
    yhat +/- t(df) * s * sqrt(1 + 1/n + (x0 - xbar)^2 / Sxx)
at ``config.PREDICTION_INTERVAL`` coverage, clipped to 0..100.

The overall trend pools all subjects after centring each subject on its own
mean (a fixed-effect per subject), so a student who simply takes a hard subject
later in the term is not mistaken for a declining student.
"""
from functools import lru_cache

import numpy as np
from scipy import stats
from sklearn.linear_model import LinearRegression

import config


def _r1(v):
    return None if v is None else round(float(v), 1) + 0.0  # +0.0 turns -0.0 into 0.0


def label_for_slope(slope_per_30d):
    if slope_per_30d is None:
        return "insufficient_data"
    if slope_per_30d >= config.TREND_SLOPE_THRESHOLD:
        return "improving"
    if slope_per_30d <= -config.TREND_SLOPE_THRESHOLD:
        return "declining"
    return "stable"


@lru_cache(maxsize=256)
def _t_quantile(df):
    return float(stats.t.ppf(0.5 + config.PREDICTION_INTERVAL / 2.0, df))


def _next_gap(days):
    uniq = np.unique(days)
    if len(uniq) < 2:
        return float(config.DEFAULT_GAP_DAYS)
    gap = float(np.median(np.diff(uniq)))
    return float(min(max(gap, config.MIN_GAP_DAYS), config.MAX_GAP_DAYS))


def fit_trend(days, values, groups=None, level=None):
    """Fit the trend line.

    ``groups`` (optional) are subject ids; values are centred per group first
    and ``level`` (the overall average) is added back for the prediction.
    Returns dict(trend, slope_per_30d, predicted_next) with nulls when the data
    cannot support a fit.
    """
    days = np.asarray(days, dtype=float)
    y = np.asarray(values, dtype=float)
    n = len(y)
    empty = {"trend": "insufficient_data", "slope_per_30d": None, "predicted_next": None}
    if n < config.TREND_MIN_POINTS or len(np.unique(days)) < 2:
        return empty

    n_groups = 1
    if groups is not None:
        groups = np.asarray(groups)
        means = {g: y[groups == g].mean() for g in np.unique(groups)}
        n_groups = len(means)
        y = y - np.array([means[g] for g in groups])
        base = float(level) if level is not None else 0.0
    else:
        base = 0.0

    X = days.reshape(-1, 1)
    reg = LinearRegression().fit(X, y)
    slope = float(reg.coef_[0])
    slope_30 = slope * 30.0

    # prediction interval
    x0 = float(days.max()) + _next_gap(days)
    yhat = base + float(reg.predict(np.array([[x0]]))[0])
    df = max(1, n - 2 - (n_groups - 1))
    resid = y - reg.predict(X)
    s = float(np.sqrt(np.sum(resid ** 2) / df))
    xbar = days.mean()
    sxx = float(np.sum((days - xbar) ** 2))
    t = _t_quantile(df)
    half = t * s * np.sqrt(1.0 + 1.0 / n + (x0 - xbar) ** 2 / sxx)
    half = max(float(half), config.MIN_INTERVAL_HALF_WIDTH)

    value = float(np.clip(yhat, 0, 100))
    return {
        "trend": label_for_slope(slope_30),
        "slope_per_30d": _r1(slope_30),
        "predicted_next": {
            "value": _r1(value),
            "lower": _r1(np.clip(yhat - half, 0, 100)),
            "upper": _r1(np.clip(yhat + half, 0, 100)),
        },
    }


def subject_trends(a):
    """Per-subject summary list (contract ``subjects[]``). ``a`` is preprocessing.cleaning.Assessments."""
    out = []
    for sid, m in a.subjects():
        fit = fit_trend(a.day[m], a.percentage[m])
        out.append({
            "subject_id": sid,
            "subject_name": a.names[sid],
            "average": _r1(a.percentage[m].mean()),
            "trend": fit["trend"],
            "slope_per_30d": fit["slope_per_30d"],
            "n_points": int(m.sum()),
            "predicted_next": fit["predicted_next"],
        })
    return out


def overall_trend(a):
    """Overall summary (contract ``overall``). Average = mean of subject averages."""
    if a.empty:
        return {"average": None, "trend": "insufficient_data", "slope_per_30d": None, "predicted_next": None}
    level = float(np.mean(list(a.subject_means().values())))
    fit = fit_trend(a.day, a.percentage, groups=a.subject_id, level=level)
    out = {"average": _r1(level)}
    out.update(fit)
    return out
