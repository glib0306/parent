import json
import os

from datasets import synthetic
from features.risk_features import RISK_FEATURES
from models import registry


def test_artifact_and_metrics_written(risk_model):
    assert os.path.exists(registry.risk_artifact_path())
    with open(registry.metrics_path()) as fh:
        m = json.load(fh)
    for k in ("accuracy", "roc_auc", "precision", "recall", "brier_score"):
        assert m["test"][k] is not None
    assert set(m["bias"]["per_group"]) == {"group_a", "group_b"}
    assert "true_positive_rate" in m["bias"]["gaps"]
    assert risk_model.version == "slppcs-ai-1.0.0"


def test_group_attribute_is_never_a_feature():
    rec = synthetic.generate(n=5, seed=1)[0]
    assert "group" not in rec["payload"]
    assert not any("group" in f or "gender" in f or "ethnic" in f for f in RISK_FEATURES)
