import config
from tests.conftest import full_student, series


def test_health_needs_no_key(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.get_json() == {"status": "ok", "model_version": config.MODEL_VERSION}


def test_missing_key_rejected(post):
    r = post("/v1/analyze/student", full_student(), key=None)
    assert r.status_code == 401
    assert r.get_json()["error"]["code"] == "UNAUTHORIZED"


def test_wrong_key_rejected(post, client):
    assert post("/v1/analyze/student", full_student(), key="nope").status_code == 401
    assert client.get("/v1/models", headers={"X-Internal-Key": "x"}).status_code == 401


def test_student_response_shape(post):
    r = post("/v1/analyze/student", full_student())
    assert r.status_code == 200
    d = r.get_json()
    assert d["advisory"] is True
    assert d["model_version"] == config.MODEL_VERSION
    assert d["disclaimer"] == config.DISCLAIMER
    assert d["student_id"] == 7
    assert d["generated_at"].endswith("Z")
    for k in ("overall", "subjects", "attendance", "homework", "risk", "anomalies", "recommendations"):
        assert k in d
    assert set(d["overall"]) >= {"average", "trend", "slope_per_30d", "predicted_next"}
    assert set(d["overall"]["predicted_next"]) == {"value", "lower", "upper"}
    s = {x["subject_name"]: x for x in d["subjects"]}
    assert set(s["Mathematics"]) >= {"subject_id", "subject_name", "average", "trend", "slope_per_30d",
                                     "n_points", "predicted_next"}
    assert s["Mathematics"]["trend"] == "declining"
    assert s["English"]["trend"] == "stable"
    # contract example numbers
    assert d["attendance"]["rate"] == 90.0 and d["attendance"]["late_rate"] == 3.3
    assert d["attendance"]["consecutive_absences"] == 2 and d["attendance"]["concern"] is False
    assert d["homework"]["completion_rate"] == 75.0 and d["homework"]["late_rate"] == 15.0
    assert d["homework"]["concern"] is True and "5 assignments missing" in d["homework"]["notes"]


def test_risk_shape_and_explanations(post):
    risk = post("/v1/analyze/student", full_student()).get_json()["risk"]
    assert risk["level"] in ("low", "medium", "high")
    assert 0 <= risk["probability"] <= 1 and 0 <= risk["confidence"] <= 1
    assert risk["factors"], "expected at least one explanatory factor"
    for f in risk["factors"]:
        assert set(f) == {"feature", "value", "contribution", "description"}
        assert f["feature"] != "group"


def test_high_risk_student_gets_high_level_and_cited_recommendations(post):
    body = full_student(assessments=series(1, "Mathematics", 55, -8, 7) + series(2, "English", 45, -4, 7))
    body["attendance"] = {"total": 60, "present": 40, "late": 6, "absent": 14}
    body["homework"] = {"assigned": 20, "submitted": 8, "late": 4, "missing": 12, "average_percentage": 41.0}
    body["observations"] = {"positive": 0, "concerns": 4}
    d = post("/v1/analyze/student", body).get_json()
    assert d["risk"]["level"] == "high"
    cats = {r["category"] for r in d["recommendations"]}
    assert {"academic_support", "attendance", "homework", "wellbeing", "parent_meeting"} <= cats
    for r in d["recommendations"]:
        assert r["rationale"] and any(ch.isdigit() for ch in r["rationale"])
        assert r["priority"] in ("high", "medium", "low")


def test_anomaly_detected(post):
    noise = [1, -1, 0, 2, -2, 1, 0, -1, 1, 0]
    a = series(1, "Mathematics", 70, 0, 10, gap_days=7, noise=noise)
    a[6]["percentage"] = 31.0
    d = post("/v1/analyze/student", full_student(assessments=a)).get_json()
    assert [x["date"] for x in d["anomalies"]] == [a[6]["date"]]
    assert "low" in d["anomalies"][0]["description"]


def test_models_endpoint(client):
    from tests.conftest import KEY
    d = client.get("/v1/models", headers={"X-Internal-Key": KEY}).get_json()
    codes = {m["code"] for m in d["models"]}
    assert {"risk_classifier", "performance_trend", "result_anomaly", "class_clustering"} <= codes
    risk = [m for m in d["models"] if m["code"] == "risk_classifier"][0]
    assert risk["algorithm"] == "logistic_regression" and risk["version"] == config.MODEL_VERSION
    assert risk["metrics"]["test"]["roc_auc"] > 0.7
    assert "gaps" in risk["metrics"]["bias"]
