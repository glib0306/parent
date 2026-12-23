"""Feature vector for the learning-risk classifier.

The same function is used for training (on synthetic payloads) and at request
time, so there is no train/serve skew.

Only learning-behaviour signals are used. Protected characteristics (gender,
ethnicity, religion, disability, socio-economic status, nationality, ...) and
identifiers are never features (SRS 9.4, FR-192). Missing values are NaN and are
imputed with the training median inside the model pipeline.
"""
import math

import numpy as np

import config
from features import engagement, trend

RISK_FEATURES = [
    "average_score",             # mean of subject averages, %
    "trend_slope",               # overall slope, points per 30 days
    "low_result_share",          # % of the last 6 results below the pass mark
    "attendance_rate",           # %
    "late_rate",                 # % of sessions late
    "consecutive_absences",      # longest unexcused run in recent records
    "homework_completion",       # %
    "homework_average",          # % mean homework score
    "observation_concern_share", # % of teacher observations that are concerns
]

NAN = float("nan")


def build_risk_features(payload, a=None, overall=None):
    """payload: validated student payload. a (Assessments)/overall may be passed in to reuse work."""
    from preprocessing.cleaning import assessments_frame  # local import avoids cycles

    if a is None:
        a = assessments_frame(payload["assessments"])
    if overall is None:
        overall = trend.overall_trend(a)

    f = dict.fromkeys(RISK_FEATURES, NAN)
    if not a.empty:
        f["average_score"] = overall["average"]
        if overall["slope_per_30d"] is not None:
            f["trend_slope"] = overall["slope_per_30d"]
        last = a.percentage[-6:]
        f["low_result_share"] = float(np.mean(last < config.PASS_MARK) * 100.0)

    att = engagement.attendance_summary(payload.get("attendance"))
    if att["rate"] is not None:
        f["attendance_rate"] = att["rate"]
        f["late_rate"] = att["late_rate"]
    if att["consecutive_absences"] is not None:
        f["consecutive_absences"] = float(att["consecutive_absences"])

    hw = payload.get("homework")
    hws = engagement.homework_summary(hw)
    if hws["completion_rate"] is not None:
        f["homework_completion"] = hws["completion_rate"]
    if hw and hw.get("average_percentage") is not None:
        f["homework_average"] = hw["average_percentage"]

    obs = payload.get("observations")
    if obs and (obs["positive"] + obs["concerns"]) > 0:
        f["observation_concern_share"] = obs["concerns"] / float(obs["positive"] + obs["concerns"]) * 100.0

    return {k: (NAN if v is None else float(v)) for k, v in f.items()}


def data_coverage(payload, n_assessments):
    """0..1 share of the evidence the risk model would ideally see."""
    parts = [
        min(1.0, n_assessments / float(config.RISK_FULL_COVERAGE_ASSESSMENTS)),
        1.0 if payload.get("attendance") and payload["attendance"].get("total", 0) > 0 else 0.0,
        1.0 if payload.get("homework") and payload["homework"].get("assigned", 0) > 0 else 0.0,
    ]
    return sum(parts) / len(parts)


def has_any_evidence(features):
    return any(not math.isnan(v) for v in features.values())


_DESCRIPTIONS = {
    "average_score": ("Overall average is %.1f%%", "below", 60.0),
    "trend_slope": ("Overall results change by %+.1f points per month", "below", 0.0),
    "low_result_share": ("%.0f%% of recent results are below the pass mark", "above", 0.0),
    "attendance_rate": ("Attendance rate is %.1f%%", "below", config.ATTENDANCE_CONCERN_RATE),
    "late_rate": ("Late to %.1f%% of sessions", "above", config.LATE_CONCERN_RATE),
    "consecutive_absences": ("%.0f consecutive unexcused absences recorded", "above", 2.0),
    "homework_completion": ("Homework completion is %.1f%%", "below", config.HOMEWORK_COMPLETION_CONCERN),
    "homework_average": ("Homework average is %.1f%%", "below", 60.0),
    "observation_concern_share": ("%.0f%% of teacher observations are concerns", "above", 50.0),
}


def describe_factor(feature, value, contribution):
    tmpl, _, _ = _DESCRIPTIONS[feature]
    if value is None:
        return "No data for this factor (population median assumed)"
    text = tmpl % value
    return text + ("; this raises the estimated risk" if contribution > 0 else "; this lowers the estimated risk")
