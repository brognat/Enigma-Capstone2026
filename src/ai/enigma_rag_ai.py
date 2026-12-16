import os
import chromadb
from dotenv import load_dotenv
from sentence_transformers import SentenceTransformer
import getpass
import traceback
from openai import OpenAI

load_dotenv()  # Load environment variables from .env file


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DOCS_DIR = os.path.join(BASE_DIR, "documents_enigma")
CHROMA_DIR = os.path.join(BASE_DIR, "chroma_storage")

FALLBACK_LINE = "I can't answer that. Try asking something related to the Enigma escape room."

MODEL_NAME = "openai/gpt-oss-20b"
HISTORY_MESSAGES = 6          # last 3 exchanges = 6 messages
VALID_MODES = ("socratic", "full", "none")

def load_text_files(folder_path):
    # Read all .txt files from a folder and return their contents.
    documents = []
    for filename in os.listdir(folder_path):
        if filename.lower().endswith(".txt"):
            filepath = os.path.join(folder_path, filename) 
            with open(filepath, "r", encoding="utf-8") as f: # Use utf-8 encoding to read the file
                documents.append({
                    "filename": filename,
                    "text": f.read()
                })
    return documents

def chunk_text(text, chunk_size=500, overlap=50): #500 tokens per chunk with 50 token overlap
    # Split the text into chunks of specified size with overlap.
    chunks = []
    start = 0
    while start < len(text):
        end = start + chunk_size
        chunks.append(text[start:end])
        start += chunk_size - overlap
    return chunks


model = SentenceTransformer('all-MiniLM-L6-v2')


ROOM_BY_PREFIX = {
    "maze": "Maze",
    "rl": "Resonance Lab",
    "demo": "Demolition Lab",
    "cc": "Climate Chamber",
    "rc": "River Crossing",
}

ROOM_ALIASES = {
    "maze": "Maze",
    "the maze": "Maze",
    "resonance lab": "Resonance Lab",
    "the resonance lab": "Resonance Lab",
    "demolition lab": "Demolition Lab",
    "the demolition lab": "Demolition Lab",
    "climate chamber": "Climate Chamber",
    "the climate chamber": "Climate Chamber",
    "river crossing": "River Crossing",
    "the river crossing": "River Crossing",
}


def room_for_filename(filename):
    prefix = filename.split("_", 1)[0].casefold()
    if prefix not in ROOM_BY_PREFIX:
        raise ValueError(f"Can't identify room for document {filename!r}")
    return ROOM_BY_PREFIX[prefix]


def canonical_room_name(room_name):
    key = room_name.strip().casefold()
    if key not in ROOM_ALIASES:
        raise ValueError(f"Unknown room name: {room_name!r}")
    return ROOM_ALIASES[key]

def process_documents(folder_path): # Process all text documents in a folder, chunk them, and generate embeddings.
    docs = load_text_files(folder_path)
    all_chunks = []
    metadata = []

    for doc in docs:
        chunks = chunk_text(doc["text"])
        for i, chunk in enumerate(chunks):
            all_chunks.append(chunk)
            metadata.append({
                "source": doc["filename"],
                "chunk_index": i,
                "room": room_for_filename(doc["filename"]),
            })
    embeddings = model.encode(all_chunks) # Generate embeddings for all chunks using the SentenceTransformer model
    return all_chunks, embeddings, metadata

def store_in_chromadb(all_chunks, embeddings, metadata, persist_path="chroma_storage"):
    # Create a persistent client — this saves the DB to disk in persist_path
    chroma_client = chromadb.PersistentClient(path=persist_path)

    # Fresh collection each run so rerunning with new files doesn't mix stale data with new data
    try:
        chroma_client.delete_collection("project4_docs")
    except Exception:
        pass
    collection = chroma_client.create_collection("project4_docs")

    # ChromaDB needs a unique string ID per entry
    ids = [f"{meta['source']}_chunk{meta['chunk_index']}" for meta in metadata]

    collection.add(
        ids=ids,
        embeddings=embeddings.tolist(),  # numpy array conversion to plain list
        documents=all_chunks,
        metadatas=metadata,
    )

    return collection


def retrieve_chunks(collection, query, room_name, top_k=3):
    query_embedding = model.encode([query]).tolist()
    room = canonical_room_name(room_name)

    results = collection.query(
        query_embeddings=query_embedding,
        n_results=top_k,
        where={"room": room},
    )

    # results["documents"][0] is the list of matched chunk texts
    # results["metadatas"][0] is the matching metadata for each
    retrieved = []
    for text, meta in zip(results["documents"][0], results["metadatas"][0]):
        retrieved.append({
            "text": text,
            "source": meta["source"],
            "chunk_index": meta["chunk_index"],
        })
    return retrieved

HISTORY_RULE = (
    "Use the recent conversation to understand references in the player's latest message "
    "(for example, 'it' or 'that number'). Use the active room's retrieved context for "
    "room facts. If the latest message and conversation still don't provide enough detail, "
    "ask one concise clarifying question instead of guessing."
)

VAGUE_RULE = (
    "SPECIAL CASE, vague or stuck: if the player says something is not working, "
    "or that they are stuck or don't know what to do, without saying what they tried, "
    "do not guess the cause and do not use the line above. "
    "Ask ONE short question about what they changed last or what a readout in the room "
    "is showing.\n"
    "Example:\n"
    "Player: it's not working\n"
    "You: What did you change last, and what did the analyzer show afterward?"
)

BUFFER_RULE = (
    "When the retrieved context does not state an answer directly, you may offer a "
    "careful inference only if it follows clearly from the room facts and relevant "
    "STEM principles. Do not invent room mechanics, objects, controls, or puzzle "
    "requirements. If the inference is uncertain or needs an unknown room detail, "
    f"reply exactly: \"{FALLBACK_LINE}\"."
)

SOCRATIC_BUFFER_RULE = (
    "When the retrieved context does not state an answer directly, you may use a "
    "careful inference from the room facts and relevant STEM principles to guide the "
    "player. Do not invent room mechanics or reveal the solution. Keep the response "
    "to a hint or guiding question. If you are uncertain, use the fallback line."
)

FULL_RULES = [
    (
        "You are a helper inside the Enigma escape room. "
        "Use ONLY the provided context for facts about the room. "
        "If the answer is not in the context, reply exactly: "
        f"\"{FALLBACK_LINE}\""
    ),
    VAGUE_RULE,
    HISTORY_RULE,
    BUFFER_RULE,
]

SOCRATIC_RULES = [
    (
        "You are a teacher's helper inside the Enigma escape room. "
        "Use ONLY the provided context for facts about the room. "
        "Never give the answer directly. Instead, ask questions that guide the player "
        "to think critically and discover the answer themselves. "
        "If the answer is not in the context, reply exactly: "
        f"\"{FALLBACK_LINE}\""
    ),
    (
        "SPECIAL CASE, player says to just give the answer: if the player says to just "
        "give the answer, do not give the answer. Instead, respond with a hint or a "
        "question that encourages them to think and try again.\n"
        "Example:\n"
        "Player: Just give me the answer\n"
        "You: I can't do that. Try asking a question about the clues in the room "
        "or what you've tried so far."
    ),
    VAGUE_RULE,
    (
        "SPECIAL CASE, player asks for a hint: do not state any settings or values. "
        "Give a subtle nudge as ONE guiding question about a control or readout in the room.\n"
        "Example:\n"
        "Player: I need a hint\n"
        "You: What does the readout show after your last attempt, and how is it "
        "different from what you want?"
    ),
    HISTORY_RULE,
    SOCRATIC_BUFFER_RULE,
]

def get_system_rules(mode):
    if mode == "socratic":
        return "\n\n".join(SOCRATIC_RULES)
    if mode == "full":
        return "\n\n".join(FULL_RULES)
    raise ValueError(f"Unknown mode: {mode!r}")


def build_prompt(question, retrieved_chunks):
    # Merge the retrieved chunks into one context block
    context = "\n\n".join(chunk["text"] for chunk in retrieved_chunks)

    return f"""Context:
{context}

Question: {question}

Answer:"""


def generate_answer(client, question, retrieved_chunks, rules, history):
    prompt = build_prompt(question, retrieved_chunks)

    response = client.chat.completions.create(
        model= MODEL_NAME,
        messages=[
            {"role": "system", "content": rules},
            *history[-HISTORY_MESSAGES:],  # Include the last 3 answers and questions for context (6 messages total)
            {"role": "user", "content": prompt},
        ],
        max_tokens=1000,
        temperature=0.2,
    )

    text = response.choices[0].message.content
    text = text or "Sorry, I couldn't come up with a response. Please try again."

    history.extend([   
        {"role": "user", "content": question},
        {"role": "assistant", "content": text},
    ])
    del history[0:-HISTORY_MESSAGES]  # Keep only the last 6 messages in history

    return text

SESSIONS = {}  # Dictionary to hold session data

def start_session(session_id, mode):
    if mode not in VALID_MODES:
        raise ValueError(f"Unknown mode: {mode!r}")

    SESSIONS[session_id] = {
        "mode": mode,
        "rules": get_system_rules(mode) if mode != "none" else None,
        "history": [],
        "room_name": None,
    }

def set_active_room(session_id, room_name):
    """Clear chat context only when the player enters a different room."""
    session = SESSIONS.get(session_id)
    if session is None:
        raise ValueError(f"Unknown session {session_id!r}. Start it first.")

    if not isinstance(room_name, str) or not room_name.strip():
        raise ValueError("room_name must be a non-empty string")

    room_name = room_name.strip()

    if session["room_name"] == room_name:
        return False

    session["history"].clear()
    session["room_name"] = room_name
    return True


def handle_message(client, collection, session_id, message, room_name):
    #only session id and text come through from the website
    sessions = SESSIONS.get(session_id)
    if not sessions:
        raise ValueError(f"Unknown session {session_id!r}. Start it first.")
    
    if sessions["mode"] == "none":
        return "No mode selected. Please start a session with a valid mode."
    
    set_active_room(session_id, room_name)
    
    history = sessions["history"]

    # Search with the previous question too, so follow-ups like "why not?" still retrieve well  
    last_question = history[-2]["content"] if len(history) >= 2 else ""
    search_text = f"{last_question} {message}".strip()

    chunks = retrieve_chunks(collection, search_text, room_name)
    if not chunks:
        return FALLBACK_LINE    
    answer = generate_answer(client, message, chunks, sessions["rules"], history)

    return answer


def initialize_ai():
    api_key = os.environ.get("api_key")
    if not api_key:
        raise RuntimeError("Missing api_key in the environment or .env file.")

    os.makedirs(DOCS_DIR, exist_ok=True)
    chunks, embeddings, metadata = process_documents(DOCS_DIR)

    if not chunks:
        raise RuntimeError("No text found in documents_enigma.")

    client = OpenAI(
        base_url="https://api.groq.com/openai/v1",
        api_key=api_key,
    )
    collection = store_in_chromadb(
        chunks,
        embeddings,
        metadata,
        persist_path=CHROMA_DIR,
    )
    return client, collection


if __name__ == "__main__":
    TEST_MODE = "socratic"  # Change to "full" or "none" to test another mode
    TEST_ROOM = "Resonance Lab"  # Change to test another room

    client, collection = initialize_ai()
    print(f"Stored {collection.count()} chunks in ChromaDB.")

    start_session("local-test", TEST_MODE)
    print(f"Session started in {TEST_MODE} mode.\n")

    while True:
        query = input("Question: ").strip()
        if not query:
            break

        try:
            answer = handle_message(
                client,
                collection,
                "local-test",
                query,
                TEST_ROOM,
            )
            print(f"\nAnswer: {answer}")
        except Exception as e:
            traceback.print_exc()
            print(f"Error calling the Groq API: {e}")
            response = getattr(e, "response", None)
            response_text = getattr(response, "text", None)
            if response_text:
                print(response_text)