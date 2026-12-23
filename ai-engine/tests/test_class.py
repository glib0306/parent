import config


def _student(i, avg, att, hw, slope=0.0):
    return {"student_id": i, "name": "S%d" % i, "average": avg, "attendance_rate": att,
            "homework_completion": hw, "trend_slope": slope}


def test_fewer_than_four_students_skips_clustering(post):
    body = {"class_section_id": 3, "students": [_student(1, 80, 95, 90), _student(2, 60, 85, 70),
                                                _student(3, 70, 92, 88)]}
    r = post("/v1/analyze/class", body)
    assert r.status_code == 200
    d = r.get_json()
    assert d["clusters"] == [] and d["outliers"] == []
    assert d["summary"] == {"students": 3, "average": 70.0, "attendance_rate": 90.7, "homework_completion": 82.7}
    assert d["advisory"] is True and d["model_version"] == config.MODEL_VERSION and d["disclaimer"]


def test_empty_class(post):
    d = post("/v1/analyze/class", {"class_section_id": 3, "students": []}).get_json()
    assert d["clusters"] == [] and d["summary"]["students"] == 0 and d["summary"]["average"] is None


def test_clustering_with_enough_students(post):
    high = [_student(i, 88 + i % 3, 97, 95) for i in range(1, 9)]
    low = [_student(i, 45 + i % 3, 78, 55, slope=-3) for i in range(9, 17)]
    d = post("/v1/analyze/class", {"class_section_id": 3, "students": high + low}).get_json()
    assert len(d["clusters"]) >= 2
    ids = sorted(sid for c in d["clusters"] for sid in c["student_ids"])
    assert ids == list(range(1, 17))
    by_label = {c["label"]: c for c in d["clusters"]}
    assert "Consistent high performers" in by_label
    assert any(l.startswith("Students needing academic support") for l in by_label)
    for c in d["clusters"]:
        assert set(c["centroid"]) == {"average", "attendance_rate", "homework_completion"}


def test_exactly_four_students_and_outlier(post):
    students = [_student(1, 72, 95, 90), _student(2, 70, 94, 88), _student(3, 74, 96, 91),
                _student(4, 71, 95, 89), _student(5, 20, 60, 30, slope=-9)]
    d = post("/v1/analyze/class", {"class_section_id": 3, "students": students[:4]}).get_json()
    assert isinstance(d["clusters"], list) and d["clusters"]  # 4 students -> clustering runs
    d = post("/v1/analyze/class", {"class_section_id": 3, "students": students}).get_json()
    out = {o["student_id"]: o["reason"] for o in d["outliers"]}
    assert 5 in out and "below the class median" in out[5]


def test_missing_values_and_identical_students(post):
    students = [_student(i, 70, 90, 80) for i in range(1, 6)] + [
        {"student_id": 6, "average": None, "attendance_rate": None, "homework_completion": None}]
    r = post("/v1/analyze/class", {"class_section_id": 3, "students": students})
    assert r.status_code == 200
    assert r.get_json()["clusters"] == []


def test_class_validation(post):
    r = post("/v1/analyze/class", {"class_section_id": 3, "students": [_student(1, 120, 90, 80)]})
    assert r.status_code == 400 and r.get_json()["error"]["code"] == "VALIDATION_ERROR"
    r = post("/v1/analyze/class", {"class_section_id": 3, "students": [_student(1, 50, 90, 80)] * 2})
    assert r.status_code == 400 and "duplicate" in r.get_json()["error"]["message"]
    r = post("/v1/analyze/class", {"class_section_id": 3})
    assert r.status_code == 400
    r = post("/v1/analyze/class", {"class_section_id": 3, "students": [_student(i, 50, 90, 80)
                                                                         for i in range(1, 502)]})
    assert r.status_code == 400


def test_class_requires_key(post):
    assert post("/v1/analyze/class", {"class_section_id": 3, "students": []}, key=None).status_code == 401
