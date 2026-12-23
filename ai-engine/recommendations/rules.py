"""Transparent rule-based recommendations (FR-182, SRS 9.2.5, 9.3 "explainable").

A fixed, readable rule list is used instead of a learned Decision Tree: with no
real outcome data there is nothing trustworthy to learn the splits from, and a
teacher must be able to see exactly why each suggestion was made. Every rule
returns a ``rationale`` that cites the numbers it fired on. All output is a
*suggestion* for teacher review (status ``pending_review`` on the Node side).

Rules (first matching rule per subject wins; others are independent):
  S1 subject declining (slope <= -2/30d, >= 3 results)   -> academic_support
       high if slope <= -5 or average < 50, else medium
  S2 subject average < 50 (>= 2 results, not S1)          -> academic_support, high
  S3 subject average >= 85, not declining (>= 3 results)  -> enrichment, low
  A1 attendance rate < 90 or >= 3 consecutive absences    -> attendance (high if rate < 80 or run >= 5)
  A2 late to > 10% of sessions                            -> attendance, medium
  H1 homework completion < 80 or >= 3 missing             -> homework (high if completion < 60)
  H2 > 20% of homework late                               -> homework, low
  O1 concerns >= 2 and concerns > positive observations   -> wellbeing, medium
  M1 each detected anomaly                                -> monitoring, low
  R1 risk level high                                      -> parent_meeting, high
  P1 overall improving                                    -> encouragement, low
"""
import config

PRIORITY_ORDER = {"high": 0, "medium": 1, "low": 2}
MAX_RECOMMENDATIONS = 12


def _rec(subject_id, category, priority, text, rationale):
    return {"subject_id": subject_id, "category": category, "priority": priority,
            "text": text, "rationale": rationale}


def _subject_rules(s):
    name, avg, slope, n = s["subject_name"], s["average"], s["slope_per_30d"], s["n_points"]
    if s["trend"] == "declining":
        pri = "high" if (slope <= -5.0 or avg < config.PASS_MARK) else "medium"
        return _rec(s["subject_id"], "academic_support", pri,
                    "Schedule targeted practice in %s and review recent topics with the student to find where "
                    "understanding is slipping." % name,
                    "%s results fell %.1f points per month over %d assessments (current average %.1f%%)"
                    % (name, abs(slope), n, avg))
    if avg is not None and avg < config.PASS_MARK and n >= 2:
        return _rec(s["subject_id"], "academic_support", "high",
                    "Arrange additional support in %s (small-group help or a revision plan) and check prerequisite "
                    "skills." % name,
                    "%s average is %.1f%% across %d assessments, below the %.0f%% pass mark"
                    % (name, avg, n, config.PASS_MARK))
    if avg is not None and avg >= 85 and n >= 3 and s["trend"] != "declining":
        return _rec(s["subject_id"], "enrichment", "low",
                    "Offer extension or enrichment work in %s to keep the student challenged." % name,
                    "%s average is %.1f%% across %d assessments (trend: %s)" % (name, avg, n, s["trend"]))
    return None


def generate(analysis, payload):
    """analysis: the partially built student response (overall, subjects, attendance, homework, risk, anomalies)."""
    recs = []
    for s in analysis["subjects"]:
        r = _subject_rules(s)
        if r:
            recs.append(r)

    att = analysis["attendance"]
    if att["rate"] is not None:
        run = att["consecutive_absences"] or 0
        if att["rate"] < config.ATTENDANCE_CONCERN_RATE or run >= config.CONSECUTIVE_ABSENCE_CONCERN:
            pri = "high" if (att["rate"] < 80 or run >= 5) else "medium"
            recs.append(_rec(None, "attendance", pri,
                             "Contact the family to discuss attendance and agree a plan to catch up on missed lessons.",
                             "Attendance rate is %.1f%% (target %.0f%%) with a longest recent run of %d unexcused "
                             "absences" % (att["rate"], config.ATTENDANCE_CONCERN_RATE, run)))
        if att["late_rate"] > config.LATE_CONCERN_RATE:
            recs.append(_rec(None, "attendance", "medium",
                             "Discuss punctuality with the student and family; check for barriers to arriving on time.",
                             "Late to %.1f%% of sessions (threshold %.0f%%)" % (att["late_rate"], config.LATE_CONCERN_RATE)))

    hw, raw_hw = analysis["homework"], payload.get("homework") or {}
    if hw["completion_rate"] is not None:
        missing = raw_hw.get("missing", 0)
        if hw["completion_rate"] < config.HOMEWORK_COMPLETION_CONCERN or missing >= config.HOMEWORK_MISSING_CONCERN:
            pri = "high" if hw["completion_rate"] < 60 else "medium"
            recs.append(_rec(None, "homework", pri,
                             "Agree a homework routine with the student and parent and follow up on missing work.",
                             "Homework completion is %.1f%% (%d of %d submitted, %d missing)"
                             % (hw["completion_rate"], raw_hw.get("submitted", 0), raw_hw.get("assigned", 0), missing)))
        if hw["late_rate"] > config.HOMEWORK_LATE_CONCERN:
            recs.append(_rec(None, "homework", "low",
                             "Help the student plan homework time to reduce late submissions.",
                             "%.1f%% of assignments were submitted late" % hw["late_rate"]))

    obs = payload.get("observations") or {}
    if obs.get("concerns", 0) >= 2 and obs.get("concerns", 0) > obs.get("positive", 0):
        recs.append(_rec(None, "wellbeing", "medium",
                         "Hold a short check-in with the student and consider involving the counsellor or form tutor.",
                         "%d concern observations vs %d positive observations recorded"
                         % (obs["concerns"], obs.get("positive", 0))))

    for an in analysis["anomalies"]:
        recs.append(_rec(an["subject_id"], "monitoring", "low",
                         "Review the %s result in %s with the student to understand what happened."
                         % (an["date"], an["subject_name"]),
                         "Result of %.1f%% on %s stands out from this student's usual %s results"
                         % (an["percentage"], an["date"], an["subject_name"])))

    risk = analysis["risk"]
    if risk["level"] == "high":
        top = ", ".join(f["feature"].replace("_", " ") for f in risk["factors"][:3] if f["contribution"] > 0)
        recs.append(_rec(None, "parent_meeting", "high",
                         "Arrange a review meeting with the parent/guardian to agree a support plan.",
                         "Estimated learning-risk probability is %.2f (high)%s"
                         % (risk["probability"], "; main factors: " + top if top else "")))

    ov = analysis["overall"]
    if ov["trend"] == "improving":
        recs.append(_rec(None, "encouragement", "low",
                         "Acknowledge the student's progress with them and their parent.",
                         "Overall results rose %.1f points per month (average %.1f%%)"
                         % (ov["slope_per_30d"], ov["average"])))

    recs.sort(key=lambda r: PRIORITY_ORDER[r["priority"]])
    return recs[:MAX_RECOMMENDATIONS]
