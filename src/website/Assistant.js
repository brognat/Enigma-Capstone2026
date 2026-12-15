import { logger } from "./Logger.js";

// ============================================================================
// TODO (Flask + AI Integration): Waiting on enigma_rag_ai.py to be integrated
// into the Flask server (flask_app.py). Once the Flask AI route is ready:
//   1. Confirm ENDPOINTS.chat matches the Flask route (proxied via /api).
//   2. Comment out the Local Echo block and uncomment the fetch() block below.
// ============================================================================
const AI_API_CONFIG = {
  BASE_URL: "/api",
  ENDPOINTS: {
    chat: "/chat", // POST { session_id, mode, room, message } -> { reply }
  },
};

const savedAiMode = sessionStorage.getItem("aiMode");
const selectedAiMode = ["full", "collaborative", "none"].includes(savedAiMode)
  ? savedAiMode
  : "full";
const greetings = {
  full: "Hi! I'm your A.I. game assistant, here to help you escape!",
  collaborative:
    "Hi! I'm your A.I. collaborator, here to help you and your team escape!",
};

// Timeout window before restoring the user's message if no reply arrives
const REPLY_TIMEOUT_MS = 15000;

const companions = [
  ...document.querySelectorAll(".robot-face[data-ai-mode]"),
].map((toggle) => ({
  toggle,
  panel: document.querySelector(
    `.robot-chat[data-ai-mode="${toggle.dataset.aiMode}"]`,
  ),
  messages: document.querySelector(
    `.robot-chat[data-ai-mode="${toggle.dataset.aiMode}"] .robot-chat-messages`,
  ),
}));

let openCompanion = null;

// Clones the robot icon for dynamically appended assistant messages
function createAvatar(toggle, mode) {
  const wrapper = document.createElement("span");
  wrapper.className = "robot-chat-avatar";
  wrapper.setAttribute("aria-hidden", "true");

  const avatar = document.createElement("span");
  avatar.className = `robot-face robot-face--${mode}`;
  avatar.replaceChildren(
    ...Array.from(toggle.children, (child) => child.cloneNode(true)),
  );

  wrapper.append(avatar);
  return wrapper;
}

// Appends a user or assistant message bubble to the chat log and scrolls to the bottom
function appendMessage(companion, text, role, mode) {
  const row = document.createElement("div");
  row.className = `robot-chat-row robot-chat-row--${role}`;

  const message = document.createElement("p");
  message.className = "robot-chat-message";
  message.textContent = text;
  row.append(message);

  if (role === "assistant") {
    row.append(createAvatar(companion.toggle, mode));
  }

  companion.messages.append(row);
  companion.messages.scrollTop = companion.messages.scrollHeight;
  return message;
}

function setChatOpen(companion, isOpen) {
  const wasOpen = !companion.panel.hidden;

  companion.panel.hidden = !isOpen;
  companion.toggle.setAttribute("aria-expanded", String(isOpen));
  companion.toggle.setAttribute(
    "aria-label",
    isOpen ? "Close game guide chat" : "Open game guide chat",
  );
  openCompanion = isOpen ? companion : null;

  if (wasOpen !== isOpen) {
    logger.logAction("player1", isOpen ? "chat_opened" : "chat_closed");
  }

  if (isOpen) {
    companion.panel.querySelector(".robot-chat-input").focus();
  } else {
    companion.toggle.focus();
  }
}

companions.forEach((companion) => {
  const isSelected = companion.toggle.dataset.aiMode === selectedAiMode;
  companion.toggle.hidden = !isSelected;
  companion.panel.hidden = true;

  if (!isSelected) return;

  companion.panel.querySelector(".robot-chat-message").textContent =
    greetings[selectedAiMode];

  const avatar = document.createElement("span");
  avatar.className = `robot-face robot-face--${selectedAiMode}`;
  avatar.replaceChildren(
    ...Array.from(companion.toggle.children, (child) => child.cloneNode(true)),
  );
  companion.panel.querySelector(".robot-chat-avatar").append(avatar);

  const input = companion.panel.querySelector(".robot-chat-input");
  const form = companion.panel.querySelector(".robot-chat-composer");
  const sendButton = form.querySelector('button[type="submit"]');

  // Per-turn state to lock input while waiting and restore text on error/timeout
  let isWaitingForReply = false;
  let pendingMessage = null;
  let pendingPromptTime = null;
  let replyTimeoutId = null;

  // Finalizes a turn on reply (keeps input clear) or failure (restores prompt)
  function finishTurn({ replyText = null, errorText = null } = {}) {
    if (!isWaitingForReply) return;

    clearTimeout(replyTimeoutId);
    replyTimeoutId = null;

    if (replyText !== null) {
      const responseTime = logger.getElapsedTime();
      appendMessage(companion, replyText, "assistant", selectedAiMode);

      if (pendingMessage !== null && pendingPromptTime !== null) {
        logger.logPrompt(
          pendingMessage,
          replyText,
          pendingPromptTime,
          responseTime,
        );
      }

      pendingMessage = null;
      pendingPromptTime = null;
    } else if (errorText !== null) {
      appendMessage(companion, errorText, "assistant", selectedAiMode);
      if (pendingMessage) {
        input.value = pendingMessage;
      }
      pendingMessage = null;
      pendingPromptTime = null;
    }

    isWaitingForReply = false;
    input.disabled = false;
    sendButton.disabled = !input.value.trim();
    input.focus();
  }

  // Enables Send only when the input has text and no reply is pending
  input.addEventListener("input", () => {
    sendButton.disabled = isWaitingForReply || !input.value.trim();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  // Submits the user's message, locks the input with a timeout fallback, and requests an AI reply
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || isWaitingForReply) return;

    const promptTime = logger.getElapsedTime();
    appendMessage(companion, message, "user", selectedAiMode);
    pendingMessage = message;
    pendingPromptTime = promptTime;
    input.value = "";
    isWaitingForReply = true;
    input.disabled = true;
    sendButton.disabled = true;

    if (logger.sessionId === null) {
      await logger.initSession();
    }

    replyTimeoutId = setTimeout(() => {
      finishTurn({
        errorText: "I couldn't reach the A.I. assistant. Please try again.",
      });
    }, REPLY_TIMEOUT_MS);

    // TODO: Remove once Flask is implemented
    // Local echo test implementation
    setTimeout(() => {
      finishTurn({ replyText: `[Local Echo] ${message}` });
    }, 300);

    // Flask implementation (uncomment when implementing ai)
    /*
    try {
      const response = await fetch(
        `${AI_API_CONFIG.BASE_URL}${AI_API_CONFIG.ENDPOINTS.chat}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            session_id: logger.sessionId,
            mode: logger.aiMode,
            room: logger.currentRoom,
            message,
          }),
        },
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (!data || typeof data.reply !== "string" || !data.reply.trim()) {
        throw new Error("Empty AI reply");
      }
      finishTurn({ replyText: data.reply.trim() });
    } catch (error) {
      console.warn("[Assistant] Failed to fetch AI reply:", error);
      finishTurn({
        errorText: "I couldn't reach the A.I. assistant. Please try again.",
      });
    }
    */
  });

  // Flushes an in-flight prompt if the player leaves or finishes the room before a reply arrives
  window.addEventListener("pagehide", () => {
    if (
      isWaitingForReply &&
      pendingMessage !== null &&
      pendingPromptTime !== null
    ) {
      logger.logPrompt(
        pendingMessage,
        "[No response - session ended]",
        pendingPromptTime,
        logger.getElapsedTime(),
      );
      pendingMessage = null;
      pendingPromptTime = null;
    }
  });

  companion.toggle.addEventListener("click", () => {
    setChatOpen(companion, companion.panel.hidden);
  });

  companion.panel
    .querySelector(".robot-chat-close")
    .addEventListener("click", () => {
      setChatOpen(companion, false);
    });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && openCompanion) {
    setChatOpen(openCompanion, false);
  }
});
