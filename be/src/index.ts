import "dotenv/config";
import express from "express";
import { GoogleGenAI } from "@google/genai";
import { BASE_PROMPT, getSystemPrompt } from "./prompts";
import cors from "cors";
import {basePrompt as nodeBasePrompt} from "./defaults/node";
import {basePrompt as reactBasePrompt} from "./defaults/react";

const geminiApiKey = process.env.GEMINI_API_KEY;
if (!geminiApiKey) {
  console.error("GEMINI_API_KEY is not set in environment variables");
  process.exit(1);
}
const ai = new GoogleGenAI({ apiKey: geminiApiKey });
const geminiModel = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));
const asyncRoute = (handler: express.RequestHandler): express.RequestHandler =>
    (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

app.post("/template", asyncRoute(async (req, res) => {
    const prompt = req.body?.prompt;
    if (typeof prompt !== "string" || !prompt.trim()) {
        res.status(400).json({ message: "prompt must be a non-empty string" });
        return;
    }
    
    const result = await ai.models.generateContent({
        model: geminiModel,
        contents: prompt,
        config: {
            systemInstruction: "Return either node or react based on what you think this project should be. Only return one word, either 'node' or 'react'. Do not return anything else.",
        },
    });

    const answer = (result.text || "").trim().toLowerCase().replace(/[^a-z]/g, "");
    console.log("Template answer:", answer);

    if (answer === "react") {
        res.json({
            prompts: [BASE_PROMPT, `Here is an artifact that contains all files of the project visible to you.\nConsider the contents of ALL files in the project.\n\n${reactBasePrompt}\n\nHere is a list of files that exist on the file system but are not being shown to you:\n\n  - .gitignore\n  - package-lock.json\n`],
            uiPrompts: [reactBasePrompt]
        });
        return;
    }

    if (answer === "node") {
        res.json({
            prompts: [`Here is an artifact that contains all files of the project visible to you.\nConsider the contents of ALL files in the project.\n\n${nodeBasePrompt}\n\nHere is a list of files that exist on the file system but are not being shown to you:\n\n  - .gitignore\n  - package-lock.json\n`],
            uiPrompts: [nodeBasePrompt]
        });
        return;
    }

    res.status(403).json({message: "You cant access this"})
    return;
}));

app.post("/chat", asyncRoute(async (req, res) => {
    const messages = req.body?.messages;
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 100 ||
        messages.some((message: unknown) => !message || typeof message !== "object" ||
            !("content" in message) || typeof message.content !== "string" ||
            !("role" in message) || !["user", "assistant", "model"].includes(String(message.role)))) {
        res.status(400).json({ message: "messages must be a non-empty array of user and assistant messages" });
        return;
    }

    // Gemini requires alternating user/model turns. Merge adjacent messages
    // with the same role, then send the final user turn as the new message.
    const turns: { role: "user" | "model"; parts: { text: string }[] }[] = [];
    for (const message of messages as { role: string; content: string }[]) {
        const role = message.role === "user" ? "user" : "model";
        const previous = turns[turns.length - 1];
        if (previous?.role === role) previous.parts[0].text += `\n\n${message.content}`;
        else turns.push({ role, parts: [{ text: message.content }] });
    }
    if (turns[0]?.role !== "user" || turns[turns.length - 1]?.role !== "user") {
        res.status(400).json({ message: "conversation must start and end with a user message" });
        return;
    }
    const finalTurn = turns.pop()!;
    const chat = ai.chats.create({
        model: geminiModel,
        history: turns,
        config: { systemInstruction: getSystemPrompt() },
    });
    const result = await chat.sendMessage({ message: finalTurn.parts[0].text });
    const answer = result.text || "";

    console.log("Chat response:", answer);

    res.json({
        response: answer
    });
}));

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const err = error instanceof Error ? error : new Error(String(error));
    const providerStatus = typeof error === "object" && error !== null && "status" in error &&
        typeof error.status === "number" ? error.status : undefined;
    console.error("Request failed:", {
        name: err.name,
        message: err.message,
        stack: err.stack,
        providerStatus,
    });
    res.status(providerStatus ? 502 : 500).json({
        message: providerStatus ? "The AI provider rejected or could not complete the request" : err.message,
        error: err.message,
        providerStatus,
    });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
    console.log(`Backend server running on port ${port}`);
});
