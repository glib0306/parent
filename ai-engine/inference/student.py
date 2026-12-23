"""Full single-student analysis: the body of POST /v1/analyze/student."""
from features import engagement, trend
from features.risk_features import build_risk_features
from inference import anomaly
from preprocessing.cleaning import assessments_frame
from recommendations import rules


def analyze_student(payload, risk_model):
    a = assessments_frame(payload["assessments"])
    overall = trend.overall_trend(a)
    analysis = {
        "student_id": payload["student_id"],
        "overall": overall,
        "subjects": trend.subject_trends(a),
        "attendance": engagement.attendance_summary(payload.get("attendance")),
        "homework": engagement.homework_summary(payload.get("homework")),
    }
    features = build_risk_features(payload, a=a, overall=overall)
    analysis["risk"] = risk_model.predict(features, payload, len(a))
    analysis["anomalies"] = anomaly.detect(a)
    analysis["recommendations"] = rules.generate(analysis, payload)
    return analysis
