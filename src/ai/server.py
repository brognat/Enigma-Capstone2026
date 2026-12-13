import json
import logging
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

from enigma_rag_ai import (
    DOCS_DIR,
    SESSIONS,
    OpenAI,
    handle_message,
    process_documents,
    start_session,
    store_in_chromadb,
)

HOST = "127.0.0.1"
PORT = 49170
MAX_MESSAGE_LENGTH = 4000

client = None
collection = None


class ChatHandler(BaseHTTPRequestHandler):
    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/api/chat":
            self._send_json(404, {"error": "Endpoint not found."})
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            if content_length <= 0 or content_length > 16000:
                raise ValueError("Request body must be between 1 and 16000 bytes.")

            payload = json.loads(self.rfile.read(content_length))
            session_id = payload.get("sessionId")
            mode = payload.get("mode")
            message = payload.get("message")

            if not isinstance(session_id, str) or not session_id.strip() or len(session_id) > 128:
                raise ValueError("A valid sessionId is required.")
            if mode not in ("full", "socratic"):
                raise ValueError("Mode must be 'full' or 'socratic'.")
            if not isinstance(message, str) or not message.strip():
                raise ValueError("A non-empty message is required.")
            if len(message) > MAX_MESSAGE_LENGTH:
                raise ValueError(
                    f"Messages must be {MAX_MESSAGE_LENGTH} characters or fewer."
                )
        except (json.JSONDecodeError, UnicodeDecodeError, ValueError, AttributeError) as error:
            self._send_json(400, {"error": str(error)})
            return

        if session_id not in SESSIONS or SESSIONS[session_id]["mode"] != mode:
            start_session(session_id, mode)

        try:
            reply = handle_message(client, collection, session_id, message.strip())
        except Exception:
            logging.exception("AI assistant request failed")
            self._send_json(
                502,
                {"error": "The A.I. assistant could not process that message."},
            )
            return

        self._send_json(200, {"reply": reply})


def initialize_ai():
    api_key = os.environ.get("api_key")
    if not api_key:
        raise RuntimeError("Set api_key in the AI service .env file before starting.")

    ai_client = OpenAI(
        base_url="https://api.groq.com/openai/v1",
        api_key=api_key,
    )
    os.makedirs(DOCS_DIR, exist_ok=True)
    chunks, embeddings, metadata = process_documents(DOCS_DIR)
    if not chunks:
        raise RuntimeError(f"No text found in {DOCS_DIR}. Add .txt knowledge files.")

    ai_collection = store_in_chromadb(chunks, embeddings, metadata)
    logging.info("Loaded %s knowledge chunks.", ai_collection.count())
    return ai_client, ai_collection


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    client, collection = initialize_ai()
    server = HTTPServer((HOST, PORT), ChatHandler)
    logging.info("AI chat API listening on http://%s:%s", HOST, PORT)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logging.info("Stopping AI chat API.")
    finally:
        server.server_close()
