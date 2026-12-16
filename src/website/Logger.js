const API_BASE = "/api";
const MODE_ALIASES = { collaborative: "socratic" };

async function postJson(path, body = {}, { keepalive = false } = {}) {
    const response = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive,
        body: JSON.stringify(body),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.error || `Request failed: HTTP ${response.status}`);
    }

    return data;
}

function readStoredId(key) {
    const raw = sessionStorage.getItem(key);

    if (raw === null || raw.trim() === "") {
        throw new Error(`Missing ${key}. Return to player setup.`);
    }

    const id = Number(raw.trim().replace(/^["']|["']$/g, ""));

    if (!Number.isSafeInteger(id) || id < 0) {
        throw new Error(`Invalid ${key}. Return to player setup.`);
    }

    return id;
}

class Logger {
    constructor() {
        this.clockFn = null;
        this.fallbackStartMs = performance.now();
        this.currentRoom = "maze";

        const savedSessionId = Number(sessionStorage.getItem("sessionId"));
        this.sessionId =
            Number.isSafeInteger(savedSessionId) && savedSessionId > 0
                ? savedSessionId
                : null;

        this.sessionStartPromise = null;
    }

    get aiMode() {
        const savedMode = sessionStorage.getItem("aiMode") || "full";
        return MODE_ALIASES[savedMode] || savedMode;
    }

    setClock(fn) {
        if (typeof fn === "function") {
            this.clockFn = fn;
        }
    }

    getElapsedTime() {
        const seconds = this.clockFn
            ? this.clockFn()
            : (performance.now() - this.fallbackStartMs) / 1000;

        return Number(seconds.toFixed(3));
    }

    setCurrentRoom(roomName) {
        if (roomName) {
            this.currentRoom = roomName;
        }
    }

    #resolveUserId(playerOrId) {
        if (playerOrId === "player1") return readStoredId("user1Id");
        if (playerOrId === "player2") return readStoredId("user2Id");

        const id = Number(playerOrId);
        return Number.isSafeInteger(id) ? id : readStoredId("user1Id");
    }

    #clearSessionId() {
        this.sessionId = null;
        sessionStorage.removeItem("sessionId");
    }

    async initSession() {
        if (this.sessionId !== null) {
            return this.sessionId;
        }

        if (!this.sessionStartPromise) {
            this.sessionStartPromise = (async () => {
                const data = await postJson("/session/start", {
                    user1_id: readStoredId("user1Id"),
                    user2_id: readStoredId("user2Id"),
                    ai_mode: this.aiMode,
                });

                if (!Number.isSafeInteger(data.session_id)) {
                    throw new Error("Flask did not return a valid session ID.");
                }

                this.sessionId = data.session_id;
                sessionStorage.setItem("sessionId", String(this.sessionId));
                return this.sessionId;
            })();
        }

        const startPromise = this.sessionStartPromise;

        try {
            return await startPromise;
        } catch (error) {
            console.error("[Logger] Could not start session:", error);
            return null;
        } finally {
            if (this.sessionStartPromise === startPromise) {
                this.sessionStartPromise = null;
            }
        }
    }

    async #postWithSessionRetry(path, buildBody, options = {}) {
        let sessionId = await this.initSession();
        if (!Number.isSafeInteger(sessionId)) return null;

        try {
            return await postJson(path, buildBody(sessionId), options);
        } catch (error) {
            // Recover once if Flask restarted and lost the cached session_id
            if (/session/i.test(error.message)) {
                this.#clearSessionId();
                sessionId = await this.initSession();
                if (Number.isSafeInteger(sessionId)) {
                    return await postJson(path, buildBody(sessionId), options);
                }
            }
            throw error;
        }
    }

    async logAction(
        player = "player1",
        actionName,
        roomName = this.currentRoom,
    ) {
        try {
            return await this.#postWithSessionRetry(
                "/log/action",
                (sessionId) => ({
                    session_id: sessionId,
                    user_id: this.#resolveUserId(player),
                    action_name: actionName,
                    room_name: roomName,
                    game_clock_time: this.getElapsedTime(),
                }),
                { keepalive: true },
            );
        } catch (error) {
            console.error("[Logger] Could not log action:", error);
            return null;
        }
    }

    async logPrompt(
        userPrompt,
        botResponse,
        promptTime,
        responseTime = this.getElapsedTime(),
    ) {
        try {
            return await this.#postWithSessionRetry(
                "/log/prompt",
                (sessionId) => ({
                    session_id: sessionId,
                    user_prompt: userPrompt,
                    bot_response: botResponse,
                    prompt_time: promptTime,
                    response_time: responseTime,
                }),
                { keepalive: true },
            );
        } catch (error) {
            console.error("[Logger] Could not log prompt:", error);
            return null;
        }
    }

    async endSession() {
        if (this.sessionId === null) return null;

        try {
            const data = await postJson(
                "/session/end",
                { session_id: this.sessionId },
                { keepalive: true },
            );
            this.#clearSessionId();
            return data;
        } catch (error) {
            console.error("[Logger] Could not end session:", error);
            return null;
        }
    }
}

export const logger = new Logger();
window.logger = logger;