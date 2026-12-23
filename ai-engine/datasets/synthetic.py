"""Documented synthetic data generator.

SLPPCS has no real historical records yet, so the risk model is bootstrapped on
synthetic students. The generator is deliberately simple and every assumption
is listed here so it can be replaced by real (consented, anonymised) data later.

Generative story for one student
--------------------------------
* ``ability``   ~ N(68, 12), clipped to 25..97 - latent attainment level (%).
* ``engagement``~ N(0, 1)                    - latent effort/engagement.
* ``slope30``   ~ N(0.6 * engagement, 2.5)   - true trend, points per 30 days.
* 3-5 subjects, each with an offset ~ N(0, 6). Each subject gets 0-8
  assessments on random dates over a 120-day term (10% of students are
  deliberately sparse: 0-2 assessments in total).
  percentage = ability + offset + slope30 * day / 30 + N(0, 7), clipped 0..100;
  3% of results are "bad days" (-25 points) to exercise anomaly detection.
* Attendance: 60-90 sessions; P(attend) = sigmoid(2.8 + 0.9 * engagement);
  ~25% of non-attendance is late arrival. 8% of students have no attendance.
* Homework: 10-30 assigned; P(submit) = sigmoid(1.8 + engagement); homework
  average ~ ability + 4 + N(0, 6). 8% of students have no homework data.
* Observations: positive ~ Poisson(1.5 + max(e, 0)), concerns ~ Poisson(0.6 + 1.2 * max(-e, 0)).

Label (the thing the risk model learns)
---------------------------------------
``at_risk`` = 1 when the student's *end-of-term* attainment, i.e.
ability + slope30 * 6 + 4 * engagement + N(0, 6), is below 55%. This is a
future outcome that is only partly visible in the observed data, which keeps
the task realistic (not perfectly separable).

Group attribute (bias monitoring only, FR-192)
----------------------------------------------
``group`` is "group_a" or "group_b" (50/50). It stands in for a protected
characteristic. It is NEVER passed to feature extraction or the model; it is
used only by ``evaluation.bias`` to compare error rates between groups. To make
the monitor meaningful, group_b's attendance probability is shifted down by
0.15 on the logit scale (e.g. a transport barrier) *without* changing ability:
a fair model should not penalise group_b much for that.
"""
import datetime

import numpy as np

SUBJECTS = [(1, "Mathematics"), (2, "English"), (3, "Science"), (4, "History"),
            (5, "Geography"), (6, "Biology"), (7, "Chemistry")]
TERM_START = datetime.date(2026, 9, 1)
TERM_DAYS = 120
RISK_CUTOFF = 55.0
STATUSES = ["present", "absent", "late", "excused", "sick_leave"]


def _sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x))


def generate_student(rng, student_id):
    group = "group_a" if rng.random() < 0.5 else "group_b"
    ability = float(np.clip(rng.normal(68, 12), 25, 97))
    e = float(rng.normal(0, 1))
    slope30 = float(rng.normal(0.6 * e, 2.5))
    sparse = rng.random() < 0.10

    n_subj = int(rng.integers(3, 6))
    subj_idx = rng.choice(len(SUBJECTS), size=n_subj, replace=False)
    assessments = []
    for k in subj_idx:
        sid, name = SUBJECTS[int(k)]
        offset = rng.normal(0, 6)
        n = int(rng.integers(0, 2)) if sparse else int(rng.integers(2, 9))
        for day in sorted(rng.integers(0, TERM_DAYS, size=n)):
            pct = ability + offset + slope30 * day / 30.0 + rng.normal(0, 7)
            if rng.random() < 0.03:
                pct -= 25
            assessments.append({
                "subject_id": sid, "subject_name": name,
                "date": (TERM_START + datetime.timedelta(days=int(day))).isoformat(),
                "percentage": round(float(np.clip(pct, 0, 100)), 1),
            })

    attendance = None
    if rng.random() >= 0.08:
        total = int(rng.integers(60, 91))
        p_attend = _sigmoid(2.8 + 0.9 * e - (0.15 if group == "group_b" else 0.0))
        attended = int(rng.binomial(total, p_attend))
        late = int(rng.binomial(attended, 0.03 + 0.03 * max(-e, 0)))
        missed = total - attended
        excused = int(rng.binomial(missed, 0.3))
        sick = int(rng.binomial(missed - excused, 0.3))
        absent = missed - excused - sick
        recent = []
        p_abs_recent = 1 - p_attend
        for i in range(20):
            d = TERM_START + datetime.timedelta(days=TERM_DAYS - 28 + i)
            r = rng.random()
            status = "absent" if r < p_abs_recent * 0.6 else ("late" if r < p_abs_recent * 0.6 + 0.03 else "present")
            recent.append({"date": d.isoformat(), "status": status})
        attendance = {"total": total, "present": attended - late, "absent": absent, "late": late,
                      "excused": excused, "sick_leave": sick, "early_departure": 0, "recent": recent}

    homework = None
    if rng.random() >= 0.08:
        assigned = int(rng.integers(10, 31))
        submitted = int(rng.binomial(assigned, _sigmoid(1.8 + e)))
        late = int(rng.binomial(submitted, 0.1 + 0.1 * max(-e, 0)))
        homework = {"assigned": assigned, "submitted": submitted, "late": late,
                    "missing": assigned - submitted,
                    "average_percentage": round(float(np.clip(ability + 4 + rng.normal(0, 6), 0, 100)), 1)
                    if submitted else None}

    observations = {"positive": int(rng.poisson(1.5 + max(e, 0))),
                    "concerns": int(rng.poisson(0.6 + 1.2 * max(-e, 0)))}

    future = ability + slope30 * 6 + 4 * e + rng.normal(0, 6)
    return {
        "payload": {"student_id": student_id, "assessments": assessments, "attendance": attendance,
                    "homework": homework, "observations": observations},
        "group": group,               # evaluation only - never a feature
        "true_slope_per_30d": slope30,
        "at_risk": int(future < RISK_CUTOFF),
    }


def generate(n=3000, seed=42):
    rng = np.random.default_rng(seed)
    return [generate_student(rng, i + 1) for i in range(n)]


def generate_trend_series(n=400, seed=7):
    """Single-subject series with a known slope, for evaluating the trend labeller."""
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(n):
        slope30 = float(rng.choice([-6, -4, -3, 0, 0, 0, 3, 4, 6]) + rng.normal(0, 0.3))
        k = int(rng.integers(5, 10))
        days = np.sort(rng.choice(TERM_DAYS, size=k, replace=False)).astype(float)
        base = rng.normal(65, 10)
        vals = np.clip(base + slope30 * days / 30.0 + rng.normal(0, 4, size=k), 0, 100)
        out.append({"days": days, "values": vals, "true_slope_per_30d": slope30})
    return out


if __name__ == "__main__":  # python -m datasets.synthetic [n] -> writes datasets/generated/students.json
    import json
    import os
    import sys

    n = int(sys.argv[1]) if len(sys.argv) > 1 else 500
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "generated")
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, "students.json")
    with open(path, "w") as fh:
        json.dump(generate(n), fh, indent=1)
    print("wrote %d synthetic students to %s" % (n, path))
