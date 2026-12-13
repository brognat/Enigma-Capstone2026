const savedAiMode = sessionStorage.getItem("aiMode");
const selectedAiMode = ["full", "collaborative", "none"].includes(savedAiMode)
  ? savedAiMode
  : "full";
const greetings = {
  full: "Hi! I'm your A.I. game assistant, here to help you escape!",
  collaborative:
    "Hi! I'm your A.I. collaborator, here to help you and your team escape!",
};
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
const sessionId =
  sessionStorage.getItem("aiSessionId") || crypto.randomUUID();
sessionStorage.setItem("aiSessionId", sessionId);

function appendMessage(companion, text, role) {
  const row = document.createElement("div");
  row.className = `robot-chat-row robot-chat-row--${role}`;

  const message = document.createElement("p");
  message.className = "robot-chat-message";
  message.textContent = text;
  row.append(message);
  companion.messages.append(row);
  companion.messages.scrollTop = companion.messages.scrollHeight;
  return message;
}

function setChatOpen(companion, isOpen) {
  companion.panel.hidden = !isOpen;
  companion.toggle.setAttribute("aria-expanded", String(isOpen));
  companion.toggle.setAttribute(
    "aria-label",
    isOpen ? "Close game guide chat" : "Open game guide chat",
  );
  openCompanion = isOpen ? companion : null;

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

  input.addEventListener("input", () => {
    sendButton.disabled = !input.value.trim();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || sendButton.disabled) return;

    appendMessage(companion, message, "user");
    input.value = "";
    input.disabled = true;
    sendButton.disabled = true;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          mode: selectedAiMode === "collaborative" ? "socratic" : "full",
          message,
        }),
      });
      const result = await response.json();

      if (!response.ok || typeof result.reply !== "string") {
        throw new Error(result.error || "The assistant request failed.");
      }

      appendMessage(companion, result.reply, "assistant");
    } catch (error) {
      console.error("Unable to send chat message:", error);
      appendMessage(
        companion,
        "I couldn't reach the A.I. assistant. Please try again.",
        "assistant",
      );
      input.value = message;
    } finally {
      input.disabled = false;
      sendButton.disabled = !input.value.trim();
      input.focus();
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

  setChatOpen(companion, true);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && openCompanion) {
    setChatOpen(openCompanion, false);
  }
});
