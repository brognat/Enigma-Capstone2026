import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 49169;

app.use(express.json({ limit: "16kb" }));

app.post("/api/chat", async (request, response) => {
    try {
        const aiResponse = await fetch("http://127.0.0.1:49170/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(request.body),
        });
        response
            .status(aiResponse.status)
            .type("application/json")
            .send(await aiResponse.text());
    } catch (error) {
        console.error("AI chat proxy failed:", error);
        response.status(502).json({ error: "The A.I. assistant is unavailable." });
    }
});

// Serve the Vite build output
app.use(express.static(path.join(__dirname, "..", "dist")));

// Start the server
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});