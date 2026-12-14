import sqlite3
import threading

from flask import Flask, jsonify, request

import enigma_db as db
import redcap_sender as sender

from pathlib import Path
import sys

PROJECT_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT_ROOT / "src"))

from ai import enigma_rag_ai as ai



app = Flask(__name__)
db.init_db()

ai_client, ai_collection = ai.initialize_ai()

# One session at a time on one computer, so the server just remembers the current one.
# (If the server restarts mid-session, call /session/start again.)
state = {"session_id": None}


def handle(fn):
    """Open a connection, run fn(conn, json_body), return JSON. Bad input -> 400."""
    conn = db.connect()
    try:
        body = request.get_json(silent=True) or {}
        return jsonify(fn(conn, body))
    except (KeyError, ValueError, TypeError, sqlite3.IntegrityError) as e:
        return jsonify(error=f"{type(e).__name__}: {e}"), 400
    finally:
        conn.close()


def _require_session():
    if state["session_id"] is None:
        raise ValueError("no active session; call /session/start first")
    return state["session_id"]


@app.post("/session/start")
def session_start():
    def run(conn, b):
        mode = db.MODE_ALIASES.get(b["ai_mode"], b["ai_mode"])
        sid = db.start_session(conn, b["user1_id"], b["user2_id"], mode)
        ai.start_session(sid, mode)
        state["session_id"] = sid
        return {"session_id": sid}
    return handle(run)


@app.post("/log/action")
def log_action():
    def run(conn, b):
        sid = _require_session()
        n = db.log_action(conn, sid, b["user_id"], b.get("action_name"),
                          b.get("room_name"), b.get("game_clock_time"))
        return {"session_id": sid, "instance": n}
    return handle(run)


@app.post("/log/prompt")
def log_prompt():
    def run(conn, b):
        sid = _require_session()
        n = db.log_prompt(conn, sid, b.get("user_prompt"),
                          b.get("bot_response"), b.get("prompt_time"), b.get("response_time"))
        return {"session_id": sid, "instance": n}
    return handle(run)

@app.post("/chat")
def chat():
    def run(conn, b):
        sid = _require_session()
        message = b.get("message")
        room_name = b.get("room_name")

        if not isinstance(message, str) or not message.strip():
            raise ValueError("message must be a non-empty string")
        if not isinstance(room_name, str) or not room_name.strip():
            raise ValueError("room_name must be a non-empty string")

        message = message.strip()
        room_name = room_name.strip()

        reply = ai.handle_message(
            ai_client, ai_collection, sid, message, room_name
        )
        instance = db.log_prompt(
            conn,
            sid,
            message,
            reply,
            b.get("prompt_time"),
            b.get("response_time"),
        )
        return {"session_id": sid, "reply": reply, "instance": instance}

    return handle(run)

@app.post("/session/end")
def session_end():
    sid = state["session_id"]
    if sid is None:
        return jsonify(error="no active session"), 400
    state["session_id"] = None
    # Send to REDCap in the background; the data is already safe in queue.db either way.
    threading.Thread(target=sender.run_sync, args=(sid,), daemon=True).start()
    return jsonify(session_id=sid, sync="started"), 202


@app.post("/sync")
def sync_now():
    threading.Thread(target=sender.run_sync, daemon=True).start()
    return jsonify(sync="started"), 202


if __name__ == "__main__":
    # Bound to localhost: only this computer can reach it.
    app.run(host="127.0.0.1", port=49201)
