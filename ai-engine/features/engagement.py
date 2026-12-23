"""Attendance and homework pattern summaries (FR-179, FR-180, SRS 9.2.4).

Definitions (chosen to match the worked example in API.md):
  attendance.rate       = (present + late) / total * 100   (late still attended)
  attendance.late_rate  = late / total * 100
  consecutive_absences  = longest run of *unexcused* "absent" records in
                          ``attendance.recent`` ordered by date
  homework.completion_rate = submitted / assigned * 100
  homework.late_rate       = late / assigned * 100
"""
import config


def _r1(v):
    return None if v is None else round(float(v), 1) + 0.0  # +0.0 turns -0.0 into 0.0


def longest_absence_run(recent):
    best = run = 0
    for r in sorted(recent, key=lambda r: r["date"]):
        if r["status"] == "absent":
            run += 1
            best = max(best, run)
        else:
            run = 0
    return best


def attendance_summary(att):
    if not att or att.get("total", 0) == 0:
        return {"rate": None, "late_rate": None,
                "consecutive_absences": longest_absence_run(att["recent"]) if att and att.get("recent") else None,
                "concern": False, "notes": ["No attendance records available"]}
    total = float(att["total"])
    rate = (att["present"] + att["late"]) / total * 100.0
    late_rate = att["late"] / total * 100.0
    run = longest_absence_run(att.get("recent") or [])
    notes = []
    if rate < config.ATTENDANCE_CONCERN_RATE:
        notes.append("Attendance rate %.1f%% is below %.0f%%" % (rate, config.ATTENDANCE_CONCERN_RATE))
    if late_rate > config.LATE_CONCERN_RATE:
        notes.append("Late to %.1f%% of sessions (%d late arrivals)" % (late_rate, att["late"]))
    if run >= config.CONSECUTIVE_ABSENCE_CONCERN:
        notes.append("%d consecutive unexcused absences in recent records" % run)
    return {"rate": _r1(rate), "late_rate": _r1(late_rate), "consecutive_absences": run,
            "concern": bool(notes), "notes": notes}


def homework_summary(hw):
    if not hw or hw.get("assigned", 0) == 0:
        return {"completion_rate": None, "late_rate": None, "concern": False,
                "notes": ["No homework assigned yet"]}
    assigned = float(hw["assigned"])
    completion = hw["submitted"] / assigned * 100.0
    late_rate = hw["late"] / assigned * 100.0
    notes = []
    if completion < config.HOMEWORK_COMPLETION_CONCERN:
        notes.append("Homework completion %.1f%% is below %.0f%%" % (completion, config.HOMEWORK_COMPLETION_CONCERN))
    if hw["missing"] >= config.HOMEWORK_MISSING_CONCERN:
        notes.append("%d assignments missing" % hw["missing"])
    if late_rate > config.HOMEWORK_LATE_CONCERN:
        notes.append("%.1f%% of assignments submitted late" % late_rate)
    return {"completion_rate": _r1(completion), "late_rate": _r1(late_rate),
            "concern": bool(notes), "notes": notes}
