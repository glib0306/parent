"""Flask application implementing the internal Node -> Python contract (API.md).

Security (SRS 14.2): every /v1/* route requires ``X-Internal-Key`` equal to
``AI_INTERNAL_KEY`` (constant-time compare). /health is open. Request bodies are
size-capped, parsed defensively and validated; any failure returns a JSON error
envelope ``{"error": {"code", "message"}}`` - never an HTML page or a traceback.
Request bodies are never logged (data minimisation, SRS 9.4).
"""
import hmac
import logging

from flask import Flask, jsonify, request
from werkzeug.exceptions import HTTPException

import config
from inference.class_analysis import analyze_class
from inference.risk import RiskModel
from inference.student import analyze_student
from models import registry
from preprocessing.cleaning import utc_now_iso
from preprocessing.validation import ValidationError, validate_class_payload, validate_student_payload

log = logging.getLogger("slppcs.api")


def _error(status, code, message, field=None):
    body = {"error": {"code": code, "message": message}}
    if field:
        body["error"]["field"] = field
    return jsonify(body), status


def _envelope(data):
    out = {"advisory": True, "model_version": config.MODEL_VERSION, "generated_at": utc_now_iso()}
    out.update(data)
    out["disclaimer"] = config.DISCLAIMER
    return out


def _json_body():
    body = request.get_json(force=True, silent=True)
    if body is None:
        raise ValidationError("Request body must be valid JSON", "body")
    return body


def create_app(risk_model=None, internal_key=None):
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = config.MAX_BODY_BYTES
    app.config["JSON_SORT_KEYS"] = False
    key = (internal_key or config.internal_key()).encode("utf-8")
    if key == config.DEFAULT_INTERNAL_KEY.encode("utf-8"):
        log.warning("AI_INTERNAL_KEY not set - using the development default key")
    model = risk_model or RiskModel.load_or_train()
    app.config["RISK_MODEL"] = model

    @app.before_request
    def _auth():
        if request.path.startswith("/v1/"):
            supplied = request.headers.get("X-Internal-Key", "").encode("utf-8")
            if not hmac.compare_digest(supplied, key):
                return _error(401, "UNAUTHORIZED", "Missing or invalid X-Internal-Key header")
        return None

    @app.route("/health", methods=["GET"])
    def health():
        return jsonify({"status": "ok", "model_version": config.MODEL_VERSION})

    @app.route("/v1/models", methods=["GET"])
    def models():
        return jsonify(_envelope({"models": registry.catalogue(model.artifact)}))

    @app.route("/v1/analyze/student", methods=["POST"])
    def student():
        payload = validate_student_payload(_json_body())
        return jsonify(_envelope(analyze_student(payload, model)))

    @app.route("/v1/analyze/class", methods=["POST"])
    def klass():
        payload = validate_class_payload(_json_body())
        result = analyze_class(payload)
        result["class_section_id"] = payload["class_section_id"]
        return jsonify(_envelope(result))

    @app.errorhandler(ValidationError)
    def _validation(e):
        return _error(400, "VALIDATION_ERROR", e.message, e.field)

    @app.errorhandler(HTTPException)
    def _http(e):
        codes = {404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED", 413: "PAYLOAD_TOO_LARGE", 400: "VALIDATION_ERROR"}
        return _error(e.code, codes.get(e.code, "HTTP_ERROR"), e.description or e.name)

    @app.errorhandler(Exception)
    def _internal(e):
        log.exception("unhandled error on %s %s", request.method, request.path)
        return _error(500, "INTERNAL_ERROR", "The AI service failed to process the request")

    return app
