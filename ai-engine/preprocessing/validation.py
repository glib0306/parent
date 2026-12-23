"""Strict validation of the JSON bodies Node sends to the AI service (SRS 14.2).

Every validator returns a *normalised* plain-dict copy of the payload or raises
``ValidationError`` with a message that names the offending field. Nothing in
here touches numpy so that malformed input can never reach the models.
"""
import datetime
import math

import config

ATTENDANCE_STATUSES = {"present", "absent", "late", "excused", "sick_leave", "early_departure"}


class ValidationError(ValueError):
    def __init__(self, message, field=None):
        super(ValidationError, self).__init__(message)
        self.message = message
        self.field = field


# --------------------------------------------------------------------------- primitives

def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _int(obj, key, path, required=True, minimum=0, maximum=config.MAX_COUNT, default=None):
    field = "%s.%s" % (path, key) if path else key
    if key not in obj or obj[key] is None:
        if required:
            raise ValidationError("'%s' is required" % field, field)
        return default
    v = obj[key]
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    if not isinstance(v, int) or isinstance(v, bool):
        raise ValidationError("'%s' must be an integer" % field, field)
    if v < minimum or v > maximum:
        raise ValidationError("'%s' must be between %s and %s" % (field, minimum, maximum), field)
    return v


def _num(obj, key, path, required=True, minimum=0.0, maximum=100.0):
    field = "%s.%s" % (path, key) if path else key
    if key not in obj or obj[key] is None:
        if required:
            raise ValidationError("'%s' is required" % field, field)
        return None
    v = obj[key]
    if not _is_number(v) or math.isnan(v) or math.isinf(v):
        raise ValidationError("'%s' must be a finite number" % field, field)
    if v < minimum or v > maximum:
        raise ValidationError("'%s' must be between %s and %s" % (field, minimum, maximum), field)
    return float(v)


def _str(obj, key, path, required=True, max_len=config.MAX_NAME_LEN):
    field = "%s.%s" % (path, key) if path else key
    if key not in obj or obj[key] is None:
        if required:
            raise ValidationError("'%s' is required" % field, field)
        return None
    v = obj[key]
    if not isinstance(v, str):
        raise ValidationError("'%s' must be a string" % field, field)
    v = v.strip()
    if len(v) > max_len:
        raise ValidationError("'%s' must be at most %d characters" % (field, max_len), field)
    return v


def _date(obj, key, path):
    field = "%s.%s" % (path, key)
    v = obj.get(key)
    if not isinstance(v, str) or len(v) < 10:
        raise ValidationError("'%s' must be an ISO date string (YYYY-MM-DD)" % field, field)
    try:
        d = datetime.date.fromisoformat(v[:10])
    except ValueError:
        raise ValidationError("'%s' must be an ISO date string (YYYY-MM-DD)" % field, field)
    if d.year < 1990 or d.year > 2100:
        raise ValidationError("'%s' is out of the supported range" % field, field)
    return d.isoformat()


def _obj(v, field, allow_none=True):
    if v is None and allow_none:
        return None
    if not isinstance(v, dict):
        raise ValidationError("'%s' must be an object" % field, field)
    return v


def _list(v, field, cap):
    if v is None:
        return []
    if not isinstance(v, list):
        raise ValidationError("'%s' must be an array" % field, field)
    if len(v) > cap:
        raise ValidationError("'%s' may contain at most %d items" % (field, cap), field)
    return v


# --------------------------------------------------------------------------- student

def validate_student_payload(body):
    body = _obj(body, "body", allow_none=False)
    out = {"student_id": _int(body, "student_id", "", minimum=1, maximum=2 ** 31 - 1)}

    assessments = []
    for i, a in enumerate(_list(body.get("assessments"), "assessments", config.MAX_ASSESSMENTS)):
        path = "assessments[%d]" % i
        _obj(a, path, allow_none=False)
        sid = _int(a, "subject_id", path, minimum=1, maximum=2 ** 31 - 1)
        name = _str(a, "subject_name", path, required=False) or ("Subject %d" % sid)
        assessments.append({
            "subject_id": sid,
            "subject_name": name,
            "date": _date(a, "date", path),
            "percentage": _num(a, "percentage", path),
        })
    out["assessments"] = assessments

    att = _obj(body.get("attendance"), "attendance")
    if att is not None:
        p = "attendance"
        a = {k: _int(att, k, p, required=False, default=0)
             for k in ("total", "present", "absent", "late", "excused", "sick_leave", "early_departure")}
        if a["present"] + a["late"] > a["total"]:
            raise ValidationError("'attendance.present' + 'attendance.late' cannot exceed 'attendance.total'",
                                  "attendance")
        recent = []
        for i, r in enumerate(_list(att.get("recent"), "attendance.recent", config.MAX_ATTENDANCE_RECENT)):
            rp = "attendance.recent[%d]" % i
            _obj(r, rp, allow_none=False)
            status = _str(r, "status", rp)
            if status not in ATTENDANCE_STATUSES:
                raise ValidationError("'%s.status' must be one of %s" % (rp, sorted(ATTENDANCE_STATUSES)),
                                      rp + ".status")
            recent.append({"date": _date(r, "date", rp), "status": status})
        a["recent"] = recent
        att = a
    out["attendance"] = att

    hw = _obj(body.get("homework"), "homework")
    if hw is not None:
        p = "homework"
        h = {k: _int(hw, k, p, required=False, default=0) for k in ("assigned", "submitted", "late", "missing")}
        h["average_percentage"] = _num(hw, "average_percentage", p, required=False)
        if h["submitted"] > h["assigned"] or h["missing"] > h["assigned"]:
            raise ValidationError("'homework.submitted' and 'homework.missing' cannot exceed 'homework.assigned'",
                                  "homework")
        if h["late"] > h["submitted"] and h["submitted"] > 0:
            raise ValidationError("'homework.late' cannot exceed 'homework.submitted'", "homework")
        hw = h
    out["homework"] = hw

    obs = _obj(body.get("observations"), "observations")
    if obs is not None:
        obs = {k: _int(obs, k, "observations", required=False, default=0) for k in ("positive", "concerns")}
    out["observations"] = obs
    return out


# --------------------------------------------------------------------------- class

def validate_class_payload(body):
    body = _obj(body, "body", allow_none=False)
    out = {"class_section_id": _int(body, "class_section_id", "", minimum=1, maximum=2 ** 31 - 1)}
    raw = body.get("students")
    if raw is None:
        raise ValidationError("'students' is required", "students")
    students, seen = [], set()
    for i, s in enumerate(_list(raw, "students", config.MAX_CLASS_STUDENTS)):
        path = "students[%d]" % i
        _obj(s, path, allow_none=False)
        sid = _int(s, "student_id", path, minimum=1, maximum=2 ** 31 - 1)
        if sid in seen:
            raise ValidationError("duplicate student_id %d in 'students'" % sid, path + ".student_id")
        seen.add(sid)
        students.append({
            "student_id": sid,
            "name": _str(s, "name", path, required=False),
            "average": _num(s, "average", path, required=False),
            "attendance_rate": _num(s, "attendance_rate", path, required=False),
            "homework_completion": _num(s, "homework_completion", path, required=False),
            "trend_slope": _num(s, "trend_slope", path, required=False, minimum=-100.0, maximum=100.0),
        })
    out["students"] = students
    return out
