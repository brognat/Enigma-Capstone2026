// ============================================================================
// TODO (Flask Integration): Update BASE_URL and ENDPOINTS to match the final
// Flask server routes once your teammate finishes the backend API.
// ============================================================================
const API_CONFIG = {
    BASE_URL: "http://127.0.0.1:5000", // Placeholder Flask server URL
    ENDPOINTS: {
        startSession: "/session/start", // POST { user1_id, user2_id, ai_mode }
        logAction: "/log/action",       // POST { session_id, user_id, action_name, room_name, game_clock_time }
        logPrompt: "/log/prompt",       // POST { session_id, user_prompt, bot_response, prompt_time, response_time }
        endSession: "/session/end",     // POST { session_id }
    },
};

const MODE_ALIASES = { collaborative: "socratic" };

// TODO: Remove once Flask is implemented
const STORAGE_KEY = "enigma_local_csv_queues";

// TODO: Remove once Flask is implemented
const CSV_HEADERS = {
    session_queue: [
        "session_id",
        "user1_id",
        "user2_id",
        "ai_mode",
        "status",
        "attempts",
        "last_error",
    ],
    action_queue: [
        "id",
        "session_id",
        "instance",
        "user_id",
        "action_name",
        "room_name",
        "game_clock_time",
        "logged_at",
        "status",
        "attempts",
        "last_error",
    ],
    prompt_queue: [
        "id",
        "session_id",
        "instance",
        "user_prompt",
        "bot_response",
        "prompt_time",
        "response_time",
        "logged_at_prompt",
        "status",
        "attempts",
        "last_error",
    ],
};

// TODO: Remove once Flask is implemented
function formatUtcTimestamp(date = new Date()) {
    // Matches SQLite datetime('now') -> "YYYY-MM-DD HH:MM:SS"
    return date.toISOString().replace("T", " ").slice(0, 19);
}

// TODO: Remove once Flask is implemented
function escapeCsvCell(value) {
    if (value === null || value === undefined) return "";
    const str = String(value);
    if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

// TODO: Remove once Flask is implemented
function buildCsvContent(headers, rows) {
    const headerLine = headers.map(escapeCsvCell).join(",");
    const dataLines = rows.map((row) =>
        headers.map((col) => escapeCsvCell(row[col])).join(",")
    );
    return [headerLine, ...dataLines].join("\n");
}

class Logger {
    constructor() {
        this.clockFn = null;
        this.fallbackStartMs = performance.now();
        this.currentRoom = "maze";
        this.sessionId = null;
        this.user1Id = null;
        this.user2Id = null;
        this.aiMode = "full";

        // TODO: Remove once Flask is implemented
        this.queues = this.#loadLocalQueues();
        this.#loadSessionFromStorage();
    }

    setClock(fn) {
        if (typeof fn === "function") {
            this.clockFn = fn;
        }
    }

    getElapsedTime() {
        const rawSeconds = this.clockFn
            ? this.clockFn()
            : (performance.now() - this.fallbackStartMs) / 1000;
        return Number(rawSeconds.toFixed(3));
    }

    setCurrentRoom(roomSlug) {
        if (roomSlug) {
            this.currentRoom = roomSlug;
        }
    }

    #loadSessionFromStorage() {
        const rawU1 = sessionStorage.getItem("user1Id");
        const rawU2 = sessionStorage.getItem("user2Id");
        const rawMode = sessionStorage.getItem("aiMode") || "full";
        const rawSid = sessionStorage.getItem("sessionId");

        this.user1Id = rawU1 ? Number(rawU1) : 1;
        this.user2Id = rawU2 ? Number(rawU2) : 2;
        this.aiMode = MODE_ALIASES[rawMode] || rawMode;
        this.sessionId = rawSid ? Number(rawSid) : null;
    }

    #resolveUserId(playerOrId) {
        if (playerOrId === "player1") return this.user1Id;
        if (playerOrId === "player2") return this.user2Id;
        const parsed = Number(playerOrId);
        return Number.isFinite(parsed) ? parsed : this.user1Id;
    }

    // TODO: Remove once Flask is implemented
    #loadLocalQueues() {
        try {
            const saved = sessionStorage.getItem(STORAGE_KEY);
            if (saved) {
                return JSON.parse(saved);
            }
        } catch (err) {
            console.warn("[Logger] Failed to read local log cache:", err);
        }
        return {
            session_queue: [],
            action_queue: [],
            prompt_queue: [],
        };
    }

    // TODO: Remove once Flask is implemented
    #saveLocalQueues() {
        try {
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(this.queues));
        } catch (err) {
            console.warn("[Logger] Failed to persist local log cache:", err);
        }
    }

    async initSession() {
        this.#loadSessionFromStorage();

        if (this.sessionId !== null) {
            return this.sessionId;
        }

        // TODO: Remove once Flask is implemented
        // Local csv test implementation
        const nextSessionId =
            this.queues.session_queue.reduce(
                (max, row) => Math.max(max, Number(row.session_id) || 0),
                0
            ) + 1;

        this.sessionId = nextSessionId;
        sessionStorage.setItem("sessionId", String(nextSessionId));

        const sessionRow = {
            session_id: nextSessionId,
            user1_id: this.user1Id,
            user2_id: this.user2Id,
            ai_mode: this.aiMode,
            status: "pending",
            attempts: 0,
            last_error: "",
        };

        this.queues.session_queue.push(sessionRow);
        this.#saveLocalQueues();
        console.log("[Logger][session_queue]", sessionRow);
        return this.sessionId;

        // Flask implementation (uncomment when implemented)
        /*
        try {
            const response = await fetch(
                `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.startSession}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        user1_id: this.user1Id,
                        user2_id: this.user2Id,
                        ai_mode: this.aiMode,
                    }),
                }
            );
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const data = await response.json();
            this.sessionId = data.session_id;
            sessionStorage.setItem("sessionId", String(this.sessionId));
            return this.sessionId;
        } catch (error) {
            console.warn("[Logger] Failed to start backend session:", error);
            return null;
        }
        */
    }

    async logAction(player = "player1", actionName, roomName = this.currentRoom) {
        if (this.sessionId === null) {
            await this.initSession();
        }

        const userId = this.#resolveUserId(player);
        const gameClockTime = this.getElapsedTime();

        // TODO: Remove once Flask is implemented
        // Local csv test implementation
        const sessionActions = this.queues.action_queue.filter(
            (r) => r.session_id === this.sessionId
        );
        const nextInstance = sessionActions.length + 1;
        const nextId = this.queues.action_queue.length + 1;

        const actionRow = {
            id: nextId,
            session_id: this.sessionId,
            instance: nextInstance,
            user_id: userId,
            action_name: actionName,
            room_name: roomName,
            game_clock_time: gameClockTime,
            logged_at: formatUtcTimestamp(),
            status: "pending",
            attempts: 0,
            last_error: "",
        };

        this.queues.action_queue.push(actionRow);
        this.#saveLocalQueues();
        console.log("[Logger][action_queue]", actionRow);
        return actionRow;

        // Flask implementation (uncomment when implemented)
        /*
        try {
            const response = await fetch(
                `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.logAction}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    keepalive: true,
                    body: JSON.stringify({
                        session_id: this.sessionId,
                        user_id: userId,
                        action_name: actionName,
                        room_name: roomName,
                        game_clock_time: gameClockTime,
                    }),
                }
            );
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            return await response.json();
        } catch (error) {
            console.warn("[Logger] Failed to log action:", error);
            return null;
        }
        */
    }

    async logPrompt(userPrompt, botResponse, promptTime, responseTime = this.getElapsedTime()) {
        if (this.sessionId === null) {
            await this.initSession();
        }

        // TODO: Remove once Flask is implemented
        // Loca; csv test implementation
        const sessionPrompts = this.queues.prompt_queue.filter(
            (r) => r.session_id === this.sessionId
        );
        const nextInstance = sessionPrompts.length + 1;
        const nextId = this.queues.prompt_queue.length + 1;

        const promptRow = {
            id: nextId,
            session_id: this.sessionId,
            instance: nextInstance,
            user_prompt: userPrompt,
            bot_response: botResponse,
            prompt_time: promptTime,
            response_time: responseTime,
            logged_at_prompt: formatUtcTimestamp(),
            status: "pending",
            attempts: 0,
            last_error: "",
        };

        this.queues.prompt_queue.push(promptRow);
        this.#saveLocalQueues();
        console.log("[Logger][prompt_queue]", promptRow);
        return promptRow;

        // Flask implementation (uncomment when implemented)
        /*
        try {
            const response = await fetch(
                `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.logPrompt}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    keepalive: true,
                    body: JSON.stringify({
                        session_id: this.sessionId,
                        user_prompt: userPrompt,
                        bot_response: botResponse,
                        prompt_time: promptTime,
                        response_time: responseTime,
                    }),
                }
            );
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            return await response.json();
        } catch (error) {
            console.warn("[Logger] Failed to log prompt:", error);
            return null;
        }
        */
    }

    async endSession({ downloadLocalCsv = true } = {}) {
        // TODO: Remove once Flask is implemented
        // Loca csv test implementation
        if (downloadLocalCsv) {
            this.downloadCsv();
        }

        // Flask implementation (uncomment when implemented)
        /*
        try {
            await fetch(
                `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.endSession}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    keepalive: true,
                    body: JSON.stringify({
                        session_id: this.sessionId,
                    }),
                }
            );
        } catch (error) {
            console.warn("[Logger] Failed to end backend session:", error);
        }
        */
    }

    // TODO: Remove once Flask is implemented
    #triggerFileDownload(filename, csvContent) {
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    // TODO: Remove once Flask is implemented
    downloadCsv() {
        const files = [
            {
                filename: "session_queue.csv",
                content: buildCsvContent(
                    CSV_HEADERS.session_queue,
                    this.queues.session_queue
                ),
            },
            {
                filename: "action_queue.csv",
                content: buildCsvContent(
                    CSV_HEADERS.action_queue,
                    this.queues.action_queue
                ),
            },
            {
                filename: "prompt_queue.csv",
                content: buildCsvContent(
                    CSV_HEADERS.prompt_queue,
                    this.queues.prompt_queue
                ),
            },
        ];

        // Trigger all 3 synchronously inside the click event so they keep trusted user-click activation
        for (const { filename, content } of files) {
            this.#triggerFileDownload(filename, content);
        }

        console.info(
            "[Logger] Triggered 3 CSV downloads (session_queue, action_queue, prompt_queue). " +
            "If Chrome only saved the first file, click the 'Multiple downloads' icon in the address bar and select 'Allow'."
        );
    }
}

export const logger = new Logger();
// TODO: Remove once Flask is implemented
window.logger = logger;