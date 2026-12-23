"""Turn validated payload pieces into tidy, sorted numeric arrays.

A tiny numpy container is used instead of a pandas DataFrame because it is
built once per request (and thousands of times during training), where pandas'
per-call overhead dominated the run time.
"""
import datetime

import numpy as np


class Assessments(object):
    """Date-sorted assessment arrays for one student.

    Attributes: subject_id (int array), date (list of ISO strings),
    day (float array, days since the first assessment - the trend regressor),
    percentage (float array), names (subject_id -> latest subject_name).
    """

    def __init__(self, assessments):
        seen, rows = set(), []
        for a in assessments:
            key = (a["subject_id"], a["date"], a["percentage"])
            if key in seen:  # exact duplicate, e.g. a double submit from the backend
                continue
            seen.add(key)
            rows.append(a)
        rows.sort(key=lambda a: (a["date"], a["subject_id"]))
        self.names = {}
        for a in rows:
            self.names[a["subject_id"]] = a["subject_name"]
        self.subject_id = np.array([a["subject_id"] for a in rows], dtype=int)
        self.date = [a["date"] for a in rows]
        self.percentage = np.array([a["percentage"] for a in rows], dtype=float)
        if rows:
            first = datetime.date.fromisoformat(rows[0]["date"])
            self.day = np.array([(datetime.date.fromisoformat(a["date"]) - first).days for a in rows], dtype=float)
        else:
            self.day = np.zeros(0, dtype=float)

    @property
    def empty(self):
        return len(self.percentage) == 0

    def __len__(self):
        return len(self.percentage)

    def subjects(self):
        """Yield (subject_id, mask) in ascending subject id order."""
        for sid in np.unique(self.subject_id):
            yield int(sid), self.subject_id == sid

    def subject_means(self):
        return {sid: float(self.percentage[m].mean()) for sid, m in self.subjects()}


def assessments_frame(assessments):
    return Assessments(assessments)


def utc_now_iso():
    return datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
