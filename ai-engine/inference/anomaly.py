"""Unusual-result detection for one student (Isolation Forest / robust z-score).

Each result is first expressed as a residual from that subject's median for the
student, so a consistently weaker subject is not "anomalous". Then:

* fewer than ``ANOMALY_MIN_POINTS`` results: nothing is flagged;
* fewer than ``ISOLATION_FOREST_MIN_POINTS``: modified z-score
  0.6745 * (r - median) / MAD, flagged when |z| >= 3.5 (Iglewicz & Hoaglin);
* otherwise: Isolation Forest on the residuals; a point is reported only if the
  forest isolates it AND its modified z is at least 2.5, which keeps the forest
  from flagging ordinary spread in small samples.
In both cases the result must also be at least 10 points away from typical.
"""
import numpy as np
from sklearn.ensemble import IsolationForest

import config

MIN_ABS_DEVIATION = 10.0  # percentage points


def _modified_z(r):
    med = np.median(r)
    mad = np.median(np.abs(r - med))
    if mad == 0:
        mean_ad = np.mean(np.abs(r - med))
        if mean_ad == 0:
            return np.zeros_like(r)
        return (r - med) / (1.253314 * mean_ad)
    return 0.6745 * (r - med) / mad


def detect(a):
    """a: preprocessing.cleaning.Assessments -> list of contract anomaly dicts."""
    n = len(a)
    if n < config.ANOMALY_MIN_POINTS:
        return []
    medians = {sid: float(np.median(a.percentage[m])) for sid, m in a.subjects()}
    typical = np.array([medians[s] for s in a.subject_id])
    resid = a.percentage - typical
    z = _modified_z(resid)

    # never flag a result within 10 points of typical, however tight the history is
    big_enough = np.abs(resid - np.median(resid)) >= MIN_ABS_DEVIATION
    if n < config.ISOLATION_FOREST_MIN_POINTS:
        flagged = (np.abs(z) >= config.ROBUST_Z_THRESHOLD) & big_enough
        method = "robust z-score"
    else:
        forest = IsolationForest(n_estimators=100, contamination="auto", random_state=config.RANDOM_SEED)
        pred = forest.fit(resid.reshape(-1, 1)).predict(resid.reshape(-1, 1))
        flagged = (pred == -1) & (np.abs(z) >= config.IF_CONFIRM_Z) & big_enough
        method = "isolation forest"

    out = []
    for i in np.where(flagged)[0]:
        sid = int(a.subject_id[i])
        low = resid[i] < 0
        out.append({
            "subject_id": sid,
            "subject_name": a.names[sid],
            "date": a.date[i],
            "percentage": round(float(a.percentage[i]), 1),
            "description": "Unusually %s result compared to this student's history (%.1f%% vs typical %.1f%% in %s; %s)"
                           % ("low" if low else "high", a.percentage[i], typical[i], a.names[sid], method),
        })
    return out
