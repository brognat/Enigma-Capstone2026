import sqlite3
from contextlib import contextmanager

import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS session_queue (
    session_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    user1_id    INTEGER NOT NULL,
    user2_id    INTEGER NOT NULL,
    ai_mode     TEXT NOT NULL CHECK (ai_mode IN ('full','socratic','none')),
    status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
    attempts    INTEGER NOT NULL DEFAULT 0,
    last_error  TEXT,
    CHECK (user1_id <> user2_id)
);

CREATE TABLE IF NOT EXISTS action_queue (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id      INTEGER NOT NULL,
    instance        INTEGER NOT NULL,
    user_id         INTEGER NOT NULL,
    action_name     TEXT,
    room_name       TEXT,
    game_clock_time REAL,
    logged_at       TEXT NOT NULL DEFAULT (datetime('now')),
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    last_error      TEXT,
    UNIQUE (session_id, instance),
    FOREIGN KEY (session_id) REFERENCES session_queue(session_id)
);

CREATE TABLE IF NOT EXISTS prompt_queue (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id        INTEGER NOT NULL,
    instance          INTEGER NOT NULL,
    user_prompt       TEXT,
    bot_response      TEXT,
    prompt_time       REAL,
    response_time     REAL,
    logged_at_prompt  TEXT NOT NULL DEFAULT (datetime('now')),
    status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
    attempts          INTEGER NOT NULL DEFAULT 0,
    last_error        TEXT,
    UNIQUE (session_id, instance),
    FOREIGN KEY (session_id) REFERENCES session_queue(session_id)
);
"""


def connect():
    """One short-lived connection per request/thread (SQLite connections aren't thread-safe)."""
    conn = sqlite3.connect(config.DB_PATH, timeout=5, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def init_db():
    conn = connect()
    conn.executescript(SCHEMA)
    conn.close()


@contextmanager
def transaction(conn):
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise


def _check_valid_id(user_id):
    if config.VALID_USER_IDS is not None and user_id not in config.VALID_USER_IDS:
        raise ValueError(f"unknown participant id {user_id}")


def _check_user_in_session(conn, session_id, user_id):
    row = conn.execute(
        "SELECT user1_id, user2_id FROM session_queue WHERE session_id = ?", (session_id,)
    ).fetchone()
    if row is None:
        raise ValueError(f"session {session_id} does not exist")
    if user_id not in (row["user1_id"], row["user2_id"]):
        raise ValueError(f"user {user_id} is not part of session {session_id}")


AI_MODES = ("full", "socratic", "none")
MODE_ALIASES = {"collaborative": "socratic"}  # value the setup form sends -> code stored in REDCap


def start_session(conn, user1_id, user2_id, ai_mode):
    user1_id, user2_id = int(user1_id), int(user2_id)
    if user1_id == user2_id:
        raise ValueError("user1_id and user2_id must be different")
    ai_mode = MODE_ALIASES.get(ai_mode, ai_mode)
    if ai_mode not in AI_MODES:
        raise ValueError(f"ai_mode must be one of {AI_MODES}, got {ai_mode!r}")
    _check_valid_id(user1_id)
    _check_valid_id(user2_id)
    cur = conn.execute(
        "INSERT INTO session_queue (user1_id, user2_id, ai_mode) VALUES (?, ?, ?)",
        (user1_id, user2_id, ai_mode),
    )
    return cur.lastrowid


def log_action(conn, session_id, user_id, action_name, room_name, game_clock_time):
    session_id, user_id = int(session_id), int(user_id)
    game_clock_time = None if game_clock_time is None else float(game_clock_time)
    _check_user_in_session(conn, session_id, user_id)
    with transaction(conn):
        instance = conn.execute(
            "SELECT COALESCE(MAX(instance), 0) + 1 FROM action_queue WHERE session_id = ?",
            (session_id,),
        ).fetchone()[0]
        conn.execute(
            """INSERT INTO action_queue
               (session_id, instance, user_id, action_name, room_name, game_clock_time)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (session_id, instance, user_id, action_name, room_name, game_clock_time),
        )
    return instance


def log_prompt(conn, session_id, user_prompt, bot_response, prompt_time, response_time):
    session_id = int(session_id)
    if conn.execute("SELECT 1 FROM session_queue WHERE session_id = ?", (session_id,)).fetchone() is None:
        raise ValueError(f"session {session_id} does not exist")
    prompt_time = None if prompt_time is None else float(prompt_time)
    response_time = None if response_time is None else float(response_time)
    with transaction(conn):
        instance = conn.execute(
            "SELECT COALESCE(MAX(instance), 0) + 1 FROM prompt_queue WHERE session_id = ?",
            (session_id,),
        ).fetchone()[0]
        conn.execute(
            """INSERT INTO prompt_queue
               (session_id, instance, user_prompt, bot_response, prompt_time, response_time)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (session_id, instance, user_prompt, bot_response, prompt_time, response_time),
        )
    return instance
