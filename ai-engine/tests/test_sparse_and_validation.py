import pytest

from tests.conftest import full_student, series


def test_no_data_at_all(post):
    r = post("/v1/analyze/student", {"student_id": 3})
    assert r.status_code == 200
    d = r.get_json()
    assert d["overall"] == {"average": None, "trend": "insufficient_data", "slope_per_30d": None,
                            "predicted_next": None}
    assert d["subjects"] == [] and d["anomalies"] == []
    assert d["risk"] == {"level": "insufficient_data", "probability": None, "confidence": None, "factors": []}
    assert d["attendance"]["rate"] is None and d["homework"]["completion_rate"] is None
    assert d["advisory"] is True


def test_single_assessment(post):
    body = {"student_id": 4, "assessments": series(1, "Mathematics", 64, 0, 1),
            "attendance": None, "homework": None, "observations": None}
    d = post("/v1/analyze/student", body).get_json()
    assert d["overall"]["average"] == 64.0 and d["overall"]["trend"] == "insufficient_data"
    assert d["subjects"][0]["n_points"] == 1 and d["subjects"][0]["predicted_next"] is None
    assert d["risk"]["level"] in ("low", "medium", "high")
    assert d["risk"]["confidence"] < 0.5  # little evidence -> low confidence


def test_attendance_only(post):
    d = post("/v1/analyze/student", {"student_id": 5, "assessments": [],
                                     "attendance": {"total": 10, "present": 5, "late": 0, "absent": 5}}).get_json()
    assert d["attendance"]["rate"] == 50.0 and d["attendance"]["concern"] is True
    assert d["risk"]["probability"] is not None


def test_zero_totals(post):
    body = {"student_id": 6, "attendance": {"total": 0}, "homework": {"assigned": 0}}
    d = post("/v1/analyze/student", body).get_json()
    assert d["attendance"]["rate"] is None and d["homework"]["completion_rate"] is None
    assert d["risk"]["level"] == "insufficient_data"


@pytest.mark.parametrize("body,field", [
    ({}, "student_id"),
    ({"student_id": "7"}, "student_id"),
    ({"student_id": True}, "student_id"),
    ({"student_id": -1}, "student_id"),
    ({"student_id": 7, "assessments": {}}, "assessments"),
    ({"student_id": 7, "assessments": [{"subject_id": 1, "date": "2026-10-03", "percentage": 101}]},
     "assessments[0].percentage"),
    ({"student_id": 7, "assessments": [{"subject_id": 1, "date": "2026-10-03", "percentage": -0.1}]},
     "assessments[0].percentage"),
    ({"student_id": 7, "assessments": [{"subject_id": 1, "date": "2026-10-03", "percentage": "72"}]},
     "assessments[0].percentage"),
    ({"student_id": 7, "assessments": [{"subject_id": 1, "date": "03/10/2026", "percentage": 50}]},
     "assessments[0].date"),
    ({"student_id": 7, "assessments": ["x"]}, "assessments[0]"),
    ({"student_id": 7, "attendance": {"total": 5, "present": 6}}, "attendance"),
    ({"student_id": 7, "attendance": {"total": 5, "recent": [{"date": "2026-12-01", "status": "nap"}]}},
     "attendance.recent[0].status"),
    ({"student_id": 7, "homework": {"assigned": 3, "submitted": 4}}, "homework"),
    ({"student_id": 7, "homework": {"assigned": 3, "average_percentage": 150}}, "homework.average_percentage"),
    ({"student_id": 7, "observations": {"positive": -1}}, "observations.positive"),
])
def test_validation_errors(post, body, field):
    r = post("/v1/analyze/student", body)
    assert r.status_code == 400
    err = r.get_json()["error"]
    assert err["code"] == "VALIDATION_ERROR" and err["message"]
    assert err["field"] == field


def test_list_size_cap(post):
    a = series(1, "Mathematics", 60, 0, 1) * 2001
    r = post("/v1/analyze/student", {"student_id": 7, "assessments": a})
    assert r.status_code == 400 and "at most" in r.get_json()["error"]["message"]


@pytest.mark.parametrize("raw", [b"", b"not json", b"[1,2", b"null", b"[]", b'"str"', b"42",
                                 b'{"student_id": NaN}', b"\xff\xfe"])
def test_malformed_bodies_never_500(post, raw):
    r = post("/v1/analyze/student", raw)
    assert r.status_code == 400
    assert r.get_json()["error"]["code"] == "VALIDATION_ERROR"


def test_wrong_content_type_still_validated(post):
    r = post("/v1/analyze/student", b"student_id=7", content_type="text/plain")
    assert r.status_code == 400


def test_unknown_route_and_method_are_json(client):
    from tests.conftest import KEY
    r = client.get("/v1/nope", headers={"X-Internal-Key": KEY})
    assert r.status_code == 404 and r.get_json()["error"]["code"] == "NOT_FOUND"
    r = client.get("/v1/analyze/student", headers={"X-Internal-Key": KEY})
    assert r.status_code == 405 and r.get_json()["error"]["code"] == "METHOD_NOT_ALLOWED"


def test_internal_error_is_json_500(app, monkeypatch):
    import api.app as api_app
    monkeypatch.setattr(api_app, "analyze_student", lambda *a: 1 / 0)
    from api.app import create_app
    from tests.conftest import KEY
    c = create_app(risk_model=app.config["RISK_MODEL"], internal_key=KEY).test_client()
    r = c.post("/v1/analyze/student", json=full_student(), headers={"X-Internal-Key": KEY})
    assert r.status_code == 500
    assert r.get_json() == {"error": {"code": "INTERNAL_ERROR",
                                      "message": "The AI service failed to process the request"}}
