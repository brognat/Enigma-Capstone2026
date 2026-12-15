import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 49169;

// Serve the Vite build output
app.use(express.static(path.join(__dirname, "..", "dist")));

// Start the server
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});

const FLASK_ORIGIN = "http://127.0.0.1:49201";

app.use(express.json({ limit: "1mb"}));

app.use("/api", async (req, res) => {
    const flaskPath = req.originalUrl.slice("/api".length) || "/";
    const options = { method: req.method };

    if (!["GET", "HEAD"].includes(req.method) && req.body !== undefined) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(req.body);
    }

        try {
        const response = await fetch(`${FLASK_ORIGIN}${flaskPath}`, options);
        const contentType = response.headers.get("content-type");

        if (contentType) res.set("Content-Type", contentType);
        res.status(response.status).send(await response.text());
    } catch (error) {
        console.error("Flask API request failed:", error.message);
        res.status(502).json({ error: "Local Flask service is unavailable." });
    }
});

