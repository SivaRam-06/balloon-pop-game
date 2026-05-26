import json
import os
import threading
import time
from pathlib import Path

from flask import Flask, jsonify, render_template, request


app = Flask(__name__, instance_relative_config=True)

_lock = threading.Lock()


def _scores_path() -> Path:
    # Stored in the Flask instance folder so it works without needing a DB.
    instance_dir = Path(app.instance_path)
    instance_dir.mkdir(parents=True, exist_ok=True)
    return instance_dir / "scores.json"


def _load_scores() -> dict:
    path = _scores_path()
    if not path.exists():
        return {"best": 0, "top": []}  # top: list of {score:int, ts:float}

    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        # Corrupt or unreadable data: start fresh.
        return {"best": 0, "top": []}


def _save_scores(data: dict) -> None:
    path = _scores_path()
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def _normalize_score(value) -> int:
    try:
        score = int(value)
    except Exception:
        score = 0
    return max(0, score)


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/leaderboard")
def leaderboard():
    with _lock:
        data = _load_scores()
        best = int(data.get("best", 0) or 0)
        top = data.get("top", []) or []
    # Convert to a simple list of ints for the UI.
    cleaned = []
    for row in top[:10]:
        s = _normalize_score(row.get("score", 0) if isinstance(row, dict) else row)
        ts = row.get("ts") if isinstance(row, dict) else None
        cleaned.append({"score": s, "ts": ts})
    return jsonify({"best": best, "top": cleaned[:10]})


@app.post("/api/submit_score")
def submit_score():
    payload = request.get_json(silent=True) or {}
    score = _normalize_score(payload.get("score", 0))

    with _lock:
        data = _load_scores()
        top = data.get("top", []) or []

        top.append({"score": score, "ts": time.time()})
        # Keep only top scores.
        top = sorted(top, key=lambda x: (int(x.get("score", 0) or 0)), reverse=True)[:10]

        best = int(max((int(x.get("score", 0) or 0) for x in top), default=0))
        data = {"best": best, "top": top}
        _save_scores(data)

    return jsonify({"ok": True, "best": best})


if __name__ == "__main__":
    # debug=True is fine for local development.
    app.run(host="127.0.0.1", port=5000, debug=True)

