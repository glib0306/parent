"""Run the AI service.

    python -m api.server            # waitress (production-grade WSGI server)
    python -m api.server --dev      # Flask development server (local debugging only)

Host/port from AI_HOST / AI_PORT (default 127.0.0.1:5001). Trains the risk
model first if no compatible artifact exists.
"""
import argparse
import logging

import config
from api.app import create_app


def main():
    ap = argparse.ArgumentParser(description="SLPPCS AI engine")
    ap.add_argument("--dev", action="store_true", help="use the Flask development server instead of waitress")
    ap.add_argument("--threads", type=int, default=4)
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    app = create_app()
    host, port = config.host(), config.port()
    logging.getLogger("slppcs.api").info("serving %s on http://%s:%d", config.MODEL_VERSION, host, port)
    if args.dev:
        app.run(host=host, port=port, debug=False)
        return
    try:
        from waitress import serve
    except ImportError:
        raise SystemExit("waitress is not installed; run 'pip install -r requirements.txt' or use --dev")
    serve(app, host=host, port=port, threads=args.threads)


if __name__ == "__main__":
    main()
