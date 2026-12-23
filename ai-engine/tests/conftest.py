import datetime

import pytest

KEY = "test-internal-key"


@pytest.fixture(scope="session")
def risk_model(tmp_path_factory):
    import os
    os.environ["AI_ARTIFACT_DIR"] = str(tmp_path_factory.mktemp("artifacts"))
    from inference.risk import RiskModel
    return RiskModel.load_or_train(train_n=400)  # artifact missing -> trains automatically


@pytest.fixture(scope="session")
def app(risk_model):
    from api.app import create_app
    return create_app(risk_model=risk_model, internal_key=KEY)


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def post(client):
    def _post(path, body, key=KEY, **kw):
        headers = {"X-Internal-Key": key} if key is not None else {}
        if isinstance(body, (dict, list)):
            return client.post(path, json=body, headers=headers)
        return client.post(path, data=body, headers=headers, content_type=kw.get("content_type", "application/json"))
    return _post


def series(subject_id, name, start_value, slope_per_30d, n, gap_days=14, start=datetime.date(2026, 9, 1), noise=None):
    out = []
    for i in range(n):
        day = i * gap_days
        v = start_value + slope_per_30d * day / 30.0 + (noise[i] if noise else 0.0)
        out.append({"subject_id": subject_id, "subject_name": name,
                    "date": (start + datetime.timedelta(days=day)).isoformat(),
                    "percentage": round(max(0.0, min(100.0, v)), 1)})
    return out


def full_student(student_id=7, assessments=None):
    return {
        "student_id": student_id,
        "assessments": assessments if assessments is not None else
        series(1, "Mathematics", 80, -6, 6, noise=[1, -1, 0.5, -0.5, 1, -1]) +
        series(2, "English", 70, 0, 6, noise=[2, -2, 1, -1, 0, 1]),
        "attendance": {"total": 60, "present": 52, "absent": 5, "late": 2, "excused": 1, "sick_leave": 0,
                       "early_departure": 0, "recent": [{"date": "2026-12-01", "status": "absent"},
                                                        {"date": "2026-12-02", "status": "absent"},
                                                        {"date": "2026-12-03", "status": "present"}]},
        "homework": {"assigned": 20, "submitted": 15, "late": 3, "missing": 5, "average_percentage": 68.0},
        "observations": {"positive": 3, "concerns": 1},
    }
