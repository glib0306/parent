import config
from features.trend import fit_trend, label_for_slope, overall_trend, subject_trends
from preprocessing.cleaning import assessments_frame
from tests.conftest import series


def test_rising_series_is_improving():
    a = assessments_frame(series(1, "Maths", 50, 6, 8, noise=[1, -1, 0, 1, -1, 0, 1, -1]))
    s = subject_trends(a)[0]
    assert s["trend"] == "improving"
    assert 4.5 < s["slope_per_30d"] < 7.5
    p = s["predicted_next"]
    assert p["lower"] <= p["value"] <= p["upper"]
    assert p["value"] > s["average"]


def test_falling_series_is_declining():
    a = assessments_frame(series(1, "Maths", 85, -5, 7, noise=[0, 1, -1, 0.5, -0.5, 1, -1]))
    s = subject_trends(a)[0]
    assert s["trend"] == "declining"
    assert s["slope_per_30d"] < -3.5
    assert s["predicted_next"]["value"] < s["average"]


def test_flat_series_is_stable():
    fit = fit_trend([0, 14, 28, 42, 56], [70, 72, 69, 71, 70])
    assert fit["trend"] == "stable"


def test_threshold_is_documented_boundary():
    assert label_for_slope(config.TREND_SLOPE_THRESHOLD) == "improving"
    assert label_for_slope(-config.TREND_SLOPE_THRESHOLD) == "declining"
    assert label_for_slope(config.TREND_SLOPE_THRESHOLD - 0.01) == "stable"
    assert label_for_slope(None) == "insufficient_data"


def test_prediction_interval_clipped_to_0_100():
    fit = fit_trend([0, 10, 20, 30], [90, 95, 99, 100])
    assert 0 <= fit["predicted_next"]["lower"] <= fit["predicted_next"]["upper"] <= 100


def test_overall_trend_is_not_fooled_by_subject_mix():
    # A strong subject early and a weak subject late, both flat: overall must be stable.
    a = assessments_frame(series(1, "Art", 90, 0, 4) +
                          series(2, "Physics", 55, 0, 4, start=__import__("datetime").date(2026, 11, 1)))
    o = overall_trend(a)
    assert o["trend"] == "stable"
    assert o["average"] == 72.5


def test_two_points_is_insufficient():
    fit = fit_trend([0, 14], [60, 70])
    assert fit == {"trend": "insufficient_data", "slope_per_30d": None, "predicted_next": None}


def test_same_day_results_are_insufficient():
    assert fit_trend([5, 5, 5], [60, 70, 65])["trend"] == "insufficient_data"
