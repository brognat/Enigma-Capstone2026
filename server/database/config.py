import os
from dotenv import load_dotenv

load_dotenv()

DB_PATH = os.environ.get("ENIGMA_DB", "queue.db")

# API Playground shows the URL; the token comes from API settings.
# Set the token as an environment variable so it never lives in the code or in git.
REDCAP_URL = os.environ.get("REDCAP_URL", "")
REDCAP_TOKEN = os.environ.get("REDCAP_TOKEN", "")

BATCH_SIZE = 500     # rows per API call
MAX_ATTEMPTS = 5     # a row that REDCap rejects this many times is marked 'failed'

# Optional: set of researcher-assigned IDs that are allowed, e.g. {101, 102, 103}.
# None = accept any integer.
VALID_USER_IDS = None