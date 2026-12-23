"""Central configuration for the SLPPCS AI engine.

Everything that is a tunable threshold lives here so it is documented in one
place and shared by training, inference and tests.
"""
import os

# ---------------------------------------------------------------------------
# Versioning / safety text (FR-186, FR-193, FR-194, SRS 9.4)
# ---------------------------------------------------------------------------
MODEL_VERSION = "slppcs-ai-1.0.0"

DISCLAIMER = (
    "AI-generated estimates are advisory and must be reviewed by a teacher. "
    "They must not be used on their own for promotion, discipline or placement decisions."
)

# ---------------------------------------------------------------------------
# Service settings (env overridable)
# ---------------------------------------------------------------------------
DEFAULT_INTERNAL_KEY = "dev-internal-key-change-me"
ENGINE_ROOT = os.path.dirname(os.path.abspath(__file__))


def internal_key():
    return os.environ.get("AI_INTERNAL_KEY") or DEFAULT_INTERNAL_KEY


def host():
    return os.environ.get("AI_HOST", "127.0.0.1")


def port():
    try:
        return int(os.environ.get("AI_PORT", "5001"))
    except ValueError:
        return 5001


def artifact_dir():
    return os.environ.get("AI_ARTIFACT_DIR") or os.path.join(ENGINE_ROOT, "models", "artifacts")


MAX_BODY_BYTES = 2 * 1024 * 1024  # 2 MiB request cap

# ---------------------------------------------------------------------------
# Input caps (validation)
# ---------------------------------------------------------------------------
MAX_ASSESSMENTS = 2000
MAX_ATTENDANCE_RECENT = 400
MAX_CLASS_STUDENTS = 500
MAX_COUNT = 100000          # upper bound for any attendance/homework counter
MAX_NAME_LEN = 200

# ---------------------------------------------------------------------------
# Trend estimation (Linear Regression, SRS 9.3)
# ---------------------------------------------------------------------------
# A trend label is only produced with at least this many results.
TREND_MIN_POINTS = 3
# |slope| (percentage points per 30 days) at or above this => improving/declining,
# below it => stable. 2 points/month is roughly one grade band over a term.
TREND_SLOPE_THRESHOLD = 2.0
# Two-sided coverage of the prediction interval for the next result.
PREDICTION_INTERVAL = 0.80
# Prevents a zero-width interval when a short series happens to fit perfectly.
MIN_INTERVAL_HALF_WIDTH = 2.5
# Next assessment is assumed one typical gap after the last one, bounded to:
DEFAULT_GAP_DAYS = 14
MIN_GAP_DAYS, MAX_GAP_DAYS = 7, 60

# ---------------------------------------------------------------------------
# Attendance / homework concern rules
# ---------------------------------------------------------------------------
ATTENDANCE_CONCERN_RATE = 90.0       # rate strictly below this is a concern
LATE_CONCERN_RATE = 10.0             # late arrivals above this % of sessions
CONSECUTIVE_ABSENCE_CONCERN = 3      # run of unexcused absences
HOMEWORK_COMPLETION_CONCERN = 80.0   # completion strictly below this
HOMEWORK_MISSING_CONCERN = 3
HOMEWORK_LATE_CONCERN = 20.0
PASS_MARK = 50.0

# ---------------------------------------------------------------------------
# Risk classification (Logistic Regression)
# ---------------------------------------------------------------------------
# probability < LOW_MAX => low, < MEDIUM_MAX => medium, otherwise high.
RISK_LOW_MAX = 0.35
RISK_MEDIUM_MAX = 0.65
# Assessments needed for full "data coverage" in the confidence value.
RISK_FULL_COVERAGE_ASSESSMENTS = 6

# ---------------------------------------------------------------------------
# Anomaly detection
# ---------------------------------------------------------------------------
ANOMALY_MIN_POINTS = 4            # below this nothing is flagged
ISOLATION_FOREST_MIN_POINTS = 8   # below this, robust (modified) z-score only
ROBUST_Z_THRESHOLD = 3.5          # Iglewicz & Hoaglin modified z-score cut-off
IF_CONFIRM_Z = 2.5                # IF flags must also be this extreme (cuts false alarms)

# ---------------------------------------------------------------------------
# Class clustering (K-Means)
# ---------------------------------------------------------------------------
CLUSTER_MIN_STUDENTS = 4
CLUSTER_MAX_K = 4

# ---------------------------------------------------------------------------
# Bias monitoring (FR-192)
# ---------------------------------------------------------------------------
BIAS_GAP_WARNING = 0.10   # a between-group gap above this is flagged for review

RANDOM_SEED = 42
