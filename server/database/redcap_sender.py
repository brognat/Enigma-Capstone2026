import csv
import io
import logging
import threading

import requests

import config
import enigma_db as db

log = logging.getLogger("sender")
_sync_lock = threading.Lock()


class RedcapUnavailable(Exception):
    """Network error, server error, or bad token. Leave rows pending and stop."""


class RedcapRejected(Exception):
    """REDCap answered 400: something in the data is invalid."""


# Maps each queue table to its REDCap shape.
# 'pk' = column used to mark rows sent; 'instrument' = repeating instrument name (None = record row).
TABLES = {
    "session_queue": dict(
        pk="session_id", instrument=None,
        fields=["user1_id", "user2_id", "ai_mode"],
    ),
    "action_queue": dict(
        pk="id", instrument="action_log",
        fields=["user_id", "action_name", "room_name", "game_clock_time", "logged_at"],
    ),
    "prompt_queue": dict(
        pk="id", instrument="prompt_log",
        fields=["user_prompt", "bot_response",
                "prompt_time", "response_time", "logged_at_prompt"],
    ),
}


def to_csv(spec, rows):
    """Build the CSV as a string in memory. Nothing is written to disk."""
    cols = ["session_id"]
    if spec["instrument"]:
        cols += ["redcap_repeat_instrument", "redcap_repeat_instance"]
    cols += spec["fields"]

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=cols, lineterminator="\n")
    writer.writeheader()
    for r in rows:
        out = {"session_id": r["session_id"]}
        if spec["instrument"]:
            out["redcap_repeat_instrument"] = spec["instrument"]
            out["redcap_repeat_instance"] = r["instance"]
        for f in spec["fields"]:
            out[f] = "" if r[f] is None else r[f]
        writer.writerow(out)
    return buf.getvalue()


def post_csv(csv_text):
    try:
        resp = requests.post(
            config.REDCAP_URL,
            data={
                "token": config.REDCAP_TOKEN,
                "content": "record",
                "action": "import",
                "format": "csv",
                "type": "flat",
                "overwriteBehavior": "normal",   # blank cells never wipe existing data
                "forceAutoNumber": "false",      # use our session_id as the record name
                "returnContent": "count",
                "returnFormat": "json",
                "data": csv_text,
            },
            timeout=60,
        )
    except requests.RequestException as e:
        raise RedcapUnavailable(str(e))
    if resp.status_code in (401, 403) or resp.status_code >= 500:
        raise RedcapUnavailable(f"HTTP {resp.status_code}: {resp.text[:200]}")
    if resp.status_code != 200:
        raise RedcapRejected(f"HTTP {resp.status_code}: {resp.text[:300]}")
    return resp.json()


def _mark_sent(conn, table, pk_value):
    pk = TABLES[table]["pk"]
    conn.execute(
        f"UPDATE {table} SET status = 'sent', last_error = NULL WHERE {pk} = ?", (pk_value,)
    )


def _mark_rejected(conn, table, pk_value, error):
    pk = TABLES[table]["pk"]
    conn.execute(
        f"""UPDATE {table}
            SET attempts = attempts + 1,
                last_error = ?,
                status = CASE WHEN attempts + 1 >= ? THEN 'failed' ELSE 'pending' END
            WHERE {pk} = ?""",
        (str(error)[:500], config.MAX_ATTEMPTS, pk_value),
    )


def send_rows(conn, table, rows):
    """Send a batch. If REDCap rejects it, retry row by row to isolate the bad one."""
    spec = TABLES[table]
    try:
        post_csv(to_csv(spec, rows))
    except RedcapRejected as e:
        if len(rows) == 1:
            _mark_rejected(conn, table, rows[0][spec["pk"]], e)
            log.warning("%s row %s rejected: %s", table, rows[0][spec["pk"]], e)
        else:
            for r in rows:
                send_rows(conn, table, [r])
        return
    # RedcapUnavailable is deliberately not caught: it propagates and rows stay pending.
    for r in rows:
        _mark_sent(conn, table, r[spec["pk"]])


def _session_status(conn, session_id):
    row = conn.execute(
        "SELECT status FROM session_queue WHERE session_id = ?", (session_id,)
    ).fetchone()
    return row["status"] if row else None


def sync_session(conn, session_id):
    """Order matters: the session record first, then its actions and prompts."""
    if _session_status(conn, session_id) == "pending":
        rows = conn.execute(
            "SELECT * FROM session_queue WHERE session_id = ?", (session_id,)
        ).fetchall()
        send_rows(conn, "session_queue", rows)

    if _session_status(conn, session_id) != "sent":
        log.warning("session %s not sent yet; holding its logs", session_id)
        return

    for table in ("action_queue", "prompt_queue"):
        rows = conn.execute(
            f"SELECT * FROM {table} WHERE session_id = ? AND status = 'pending' ORDER BY instance",
            (session_id,),
        ).fetchall()
        for i in range(0, len(rows), config.BATCH_SIZE):
            send_rows(conn, table, rows[i:i + config.BATCH_SIZE])


def sync_all(conn):
    """Retry everything still pending (e.g. after a REDCap outage)."""
    ids = conn.execute(
        """SELECT session_id FROM session_queue WHERE status = 'pending'
           UNION SELECT session_id FROM action_queue WHERE status = 'pending'
           UNION SELECT session_id FROM prompt_queue WHERE status = 'pending'
           ORDER BY session_id"""
    ).fetchall()
    for row in ids:
        sync_session(conn, row["session_id"])


def run_sync(session_id=None):
    """Thread-safe entry point: opens its own connection, never raises."""
    with _sync_lock:
        conn = db.connect()
        try:
            # One pass over everything pending, oldest session first. This covers the session
            # that just ended plus anything left over from earlier failures or outages.
            sync_all(conn)
        except RedcapUnavailable as e:
            log.error("REDCap unavailable, data stays queued: %s", e)
        except Exception:
            log.exception("sync failed")
        finally:
            conn.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    db.init_db()
    run_sync()   # manual retry:  python sender.py