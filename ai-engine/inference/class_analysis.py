"""Class-level learning-pattern analysis (K-Means, FR-183).

* Summary: means over students with a value for each metric.
* Clustering on (average, attendance_rate, homework_completion), standardised;
  missing values take the class median. k is chosen in 2..min(4, n-1) by
  silhouette score. Skipped (``clusters: []``) when fewer than 4 students or
  when every student has identical values.
* Cluster labels come from the centroid in original units (see ``label_for``).
* Outliers: modified z-score |z| >= 3.5 on any metric (incl. trend_slope) and at
  least 10 points (3 points/30d for slope) from the class median,
  or a trend slope at or below -5 points per 30 days. Not computed under 4 students.
"""
import numpy as np
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score
from sklearn.preprocessing import StandardScaler

import config
from inference.anomaly import _modified_z

CLUSTER_FEATURES = ["average", "attendance_rate", "homework_completion"]
METRIC_LABELS = {"average": "Average", "attendance_rate": "Attendance rate",
                 "homework_completion": "Homework completion", "trend_slope": "Trend"}


def _r1(v):
    return None if v is None else round(float(v), 1) + 0.0  # +0.0 turns -0.0 into 0.0


def _mean(students, key):
    vals = [s[key] for s in students if s[key] is not None]
    return _r1(np.mean(vals)) if vals else None


def label_for(c):
    avg, att, hw = c["average"], c["attendance_rate"], c["homework_completion"]
    engaged = att >= config.ATTENDANCE_CONCERN_RATE and hw >= config.HOMEWORK_COMPLETION_CONCERN
    if avg >= 80:
        base = "Consistent high performers" if engaged else "High performers"
    elif avg >= 65:
        base = "Steady mid-range performers"
    elif avg >= config.PASS_MARK:
        base = "Developing learners"
    else:
        base = "Students needing academic support"
    extra = []
    if att < config.ATTENDANCE_CONCERN_RATE:
        extra.append("attendance concerns")
    if hw < config.HOMEWORK_COMPLETION_CONCERN:
        extra.append("homework gaps")
    return base + (" with " + " and ".join(extra) if extra else "")


def _matrix(students):
    X = np.array([[np.nan if s[k] is None else s[k] for k in CLUSTER_FEATURES] for s in students], dtype=float)
    for j in range(X.shape[1]):
        col = X[:, j]
        med = np.nanmedian(col) if not np.all(np.isnan(col)) else 0.0
        col[np.isnan(col)] = med
    return X


def _cluster(students):
    X = _matrix(students)
    if np.allclose(X, X[0]):
        return []
    Z = StandardScaler().fit_transform(X)
    best = None
    for k in range(2, min(config.CLUSTER_MAX_K, len(students) - 1) + 1):
        km = KMeans(n_clusters=k, n_init=10, random_state=config.RANDOM_SEED).fit(Z)
        if len(np.unique(km.labels_)) < 2:
            continue
        score = silhouette_score(Z, km.labels_)
        if best is None or score > best[0]:
            best = (score, km)
    if best is None:
        return []
    labels = best[1].labels_
    clusters, used = [], {}
    # order clusters by centroid average, best first, for stable ids
    ids = sorted(np.unique(labels), key=lambda c: -X[labels == c, 0].mean())
    for new_id, c in enumerate(ids):
        m = labels == c
        centroid = {k: _r1(X[m, j].mean()) for j, k in enumerate(CLUSTER_FEATURES)}
        label = label_for(centroid)
        used[label] = used.get(label, 0) + 1
        if used[label] > 1:
            label = "%s (group %d)" % (label, used[label])
        clusters.append({"cluster_id": new_id, "label": label,
                         "student_ids": [students[i]["student_id"] for i in np.where(m)[0]],
                         "centroid": centroid})
    return clusters


def _outliers(students):
    out = {}
    for key in CLUSTER_FEATURES + ["trend_slope"]:
        idx = [i for i, s in enumerate(students) if s[key] is not None]
        if len(idx) < config.CLUSTER_MIN_STUDENTS:
            continue
        vals = np.array([students[i][key] for i in idx], dtype=float)
        z = _modified_z(vals)
        med = float(np.median(vals))
        for i, zi in zip(idx, z):
            min_abs = 3.0 if key == "trend_slope" else 10.0
            if abs(zi) >= config.ROBUST_Z_THRESHOLD and abs(students[i][key] - float(np.median(vals))) >= min_abs:
                v = students[i][key]
                unit = " points per 30 days" if key == "trend_slope" else "%"
                out.setdefault(students[i]["student_id"], []).append(
                    "%s %.1f%s is far %s the class median of %.1f%s"
                    % (METRIC_LABELS[key], v, unit, "below" if v < med else "above", med, unit))
    for s in students:
        if s["trend_slope"] is not None and s["trend_slope"] <= -5.0:
            reasons = out.setdefault(s["student_id"], [])
            if not any(r.startswith("Trend") for r in reasons):
                reasons.append("Results falling sharply (%.1f points per 30 days)" % s["trend_slope"])
    return [{"student_id": sid, "reason": "; ".join(r)} for sid, r in out.items()]


def analyze_class(payload):
    students = payload["students"]
    summary = {"students": len(students)}
    for key in CLUSTER_FEATURES:
        summary[key] = _mean(students, key)
    notes = []
    if len(students) < config.CLUSTER_MIN_STUDENTS:
        notes.append("Clustering skipped: at least %d students are needed" % config.CLUSTER_MIN_STUDENTS)
        return {"summary": summary, "clusters": [], "outliers": [], "notes": notes}
    clusters = _cluster(students)
    if not clusters:
        notes.append("Clustering skipped: students' values are too similar to separate")
    return {"summary": summary, "clusters": clusters, "outliers": _outliers(students), "notes": notes}
