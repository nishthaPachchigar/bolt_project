import dotenv from "dotenv";
import path from "path";
import express from "express";
import { BASE_PROMPT, getSystemPrompt } from "./prompts";
import cors from "cors";
import {basePrompt as nodeBasePrompt} from "./defaults/node";
import {basePrompt as reactBasePrompt} from "./defaults/react";

// Always use this backend's .env, even when the parent process has an older
// GEMINI_API_KEY set. Resolve relative to this file so start works from any cwd.
dotenv.config({ path: path.resolve(__dirname, "../.env"), override: true });

const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
if (!geminiApiKey) {
  console.error("GEMINI_API_KEY is not set in environment variables");
  process.exit(1);
}

// Configurable models: primary and comma-separated fallbacks
const geminiModel = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const geminiFallbackModelsStr = process.env.GEMINI_FALLBACK_MODELS || "";
const geminiFallbackModels = geminiFallbackModelsStr
  .split(",")
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

// Configure retry behavior
const geminiMaxRetries = Number(process.env.GEMINI_MAX_RETRIES) || 2;
const geminiBaseBackoffMs = Number(process.env.GEMINI_BASE_BACKOFF_MS) || 500;

// Reference models for validation (optional; can be omitted if user supplies their own)
const geminiValidatedModels = [
  "gemini-1.5-flash",
  "gemini-1.5-flash-8b",
  "gemini-1.5-flash-002",
  "gemini-pro",
  "gemini-pro-vision",
  "gemini-2.0-flash",
  "gemini-2.0-flash-exp",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
];

/** Checks whether a model string is likely a Google Gemini model name. */
function isValidGeminiModel(model: string): boolean {
  if (!model || model.trim().length === 0) return false;
  const lower = model.trim().toLowerCase();
  return (
    lower.includes("gemini") ||
    lower.includes("flash") ||
    lower.includes("pro") ||
    lower.includes("lite")
  );
}

/** Sends a request to the Gemini REST API with automatic retry and fallback. */
async function generateContentWithFallback(
  modelCycle: string[],
  contents: string,
  systemInstruction?: string
): Promise<any> {
  const uniqueModels = [...new Set(modelCycle.filter(Boolean))];
  let lastError = "All Gemini model attempts failed";

  for (const model of uniqueModels) {
    console.info(`Trying Gemini model: ${model}`);

    for (let attempt = 0; attempt <= geminiMaxRetries; attempt++) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

      const body: any = {
        contents: [
          {
            role: "user",
            parts: [{ text: contents }],
          },
        ],
      };

      if (systemInstruction) {
        body.systemInstruction = {
          parts: [{ text: systemInstruction }],
        };
      }

      let response: Response;

      try {
        response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": geminiApiKey as string,
          } as unknown as Record<string, string>,
          body: JSON.stringify(body),
        });
      } catch (error) {
        lastError = error instanceof Error ? error.message : "Network error";

        if (attempt < geminiMaxRetries) {
          const delay = geminiBaseBackoffMs * 2 ** attempt;
          console.warn(`${model}: network error. Retrying in ${delay}ms`);
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }

        console.warn(`${model}: retries exhausted. Moving to next model.`);
        break;
      }

      if (response.ok) {
        const data = await response.json();

        console.info(
          `Gemini success: model=${model}, status=${response.status}, attempt=${attempt + 1}`
        );

        return data;
      }

      const responseText = await response.text();
      let providerMessage = response.statusText;

      try {
        const parsed = JSON.parse(responseText);
        providerMessage = parsed.error?.message || providerMessage;
      } catch {}

      lastError = `Gemini ${model}: HTTP ${response.status} - ${providerMessage}`;

      if (response.status === 400 || response.status === 401 || response.status === 403) {
        throw new Error(lastError);
      }

      const retryable = response.status === 429 || response.status >= 500;

      if (!retryable) {
        throw new Error(lastError);
      }

      if (attempt < geminiMaxRetries) {
        const delay = geminiBaseBackoffMs * 2 ** attempt;

        console.warn(
          `${model}: HTTP ${response.status}. Retry ${attempt + 1}/${geminiMaxRetries} in ${delay}ms`
        );

        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }

      console.warn(
        `${model}: retries exhausted after ${attempt + 1} attempts. Moving to next model.`
      );

      break;
    }
  }

  throw new Error(`All configured Gemini models failed. Last error: ${lastError}`);
}

/** Generates content using the Gemini API with model fallback logic. */
async function generateContent(
  contents: string,
  systemInstruction?: string
): Promise<any> {
  // Build the model cycle: primary first, then fallbacks
  const modelCycle: string[] = [geminiModel, ...geminiFallbackModels];

  // Validate that at least one model looks like a Gemini model
  const hasValidModel = modelCycle.some(isValidGeminiModel);
  if (!hasValidModel) {
    console.warn(
      "No Gemini-like model configured. Using configured models anyway."
    );
  }

  console.info(
    `Gemini configured: primary="${geminiModel}", fallbacks=${geminiFallbackModelsStr || "none"}, maxRetries=${geminiMaxRetries}`
  );

  return await generateContentWithFallback(modelCycle, contents, systemInstruction);
}

function sendGeminiError(res: express.Response, error: unknown) {
  if (error instanceof Error) {
    return res.status(502).json({
      message: error.message,
    });
  }
  return res.status(502).json({ message: "Gemini request failed" });
}

const app = express();

app.use(cors({
  origin: "http://localhost:5173"
}));

app.use(express.json());

const asyncRoute = (handler: express.RequestHandler): express.RequestHandler =>
  (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

/** POST /template - Generate node/react classification */
app.post("/template", asyncRoute(async (req, res) => {
  const prompt = req.body?.prompt;
  if (typeof prompt !== "string" || !prompt.trim()) {
    res.status(400).json({ message: "prompt must be a non-empty string" });
    return;
  }

  let result: any;
  try {
    result = await generateContent(prompt, "Return either node or react based on what you think this project should be. Only return one word, either 'node' or 'react'. Do not return anything else.");
  } catch (error: any) {
    console.error("Gemini template generation failed:", error.message);
    sendGeminiError(res, error);
    return;
  }

  if (!result || !result.candidates || result.candidates.length === 0) {
    res.status(502).json({ message: "No response from AI provider", error: "No candidates in response" });
    return;
  }

  const answer = (result.candidates[0].content?.parts?.[0]?.text || "").trim().toLowerCase().replace(/[^a-z]/g, "");
  console.log("Template answer:", answer);

  if (answer === "react") {
    res.json({
      prompts: [BASE_PROMPT, `Here is an artifact that contains all files of the project visible to you.\nConsider the contents of ALL files in the project.\n\n${reactBasePrompt}\n\nHere is a list of files that exist on the file system but are not being shown to you:\n\n  - .gitignore\n  - package-lock.json`],
      uiPrompts: [reactBasePrompt]
    });
    return;
  }

  if (answer === "node") {
    res.json({
      prompts: [`Here is an artifact that contains all files of the project visible to you.\nConsider the contents of ALL files in the project.\n\n${nodeBasePrompt}\n\nHere is a list of files that exist on the file system but are not being shown to you:\n\n  - .gitignore\n  - package-lock.json`],
      uiPrompts: [nodeBasePrompt]
    });
    return;
  }

  res.status(403).json({message: "You cant access this"});
}));

/** POST /chat - Chat/assistant functionality */
app.post("/chat", asyncRoute(async (req, res) => {
  const messages = req.body?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 100 ||
      messages.some((message: unknown) => !message || typeof message !== "object" ||
          !("content" in message) || typeof message.content !== "string" ||
          !("role" in message) || !(["user", "assistant", "model"]).includes(String(message.role)))) {
    res.status(400).json({ message: "messages must be a non-empty array of user and assistant messages" });
    return;
  }

  // Gemini requires alternating user/model turns. Merge adjacent messages
  // with the same role, then send the final user turn as the new message.
  const turns: { role: "user" | "model"; parts: { text: string }[] }[] = [];
  for (const message of messages as { role: string; content: string }[]) {
    const role = message.role === "user" ? "user" : "model";
    const previous = turns[turns.length - 1];
    if (previous?.role === role) previous.parts[0].text += "\n\n" + message.content;
    else turns.push({ role, parts: [{ text: message.content }] });
  }
  if (turns[0]?.role !== "user" || turns[turns.length - 1]?.role !== "user") {
    res.status(400).json({ message: "conversation must start and end with a user message" });
    return;
  }
  const finalTurn = turns.pop()!;

  // Build conversation history for the REST API
  // The Gemini REST API expects parts with role "user" or "model"
  const history: { role: string; parts: { text: string }[] }[] = [];
  for (const turn of turns) {
    history.push({
      role: turn.role,
      parts: turn.parts.map(part => ({ text: part.text })),
    });
  }

  let result: any;
  try {
    result = await generateContent(finalTurn.parts[0].text, getSystemPrompt());
  } catch (error: any) {
    console.error("Gemini chat generation failed:", error.message);
    sendGeminiError(res, error);
    return;
  }

  if (!result || !result.candidates || result.candidates.length === 0) {
    res.status(502).json({ message: "No response from AI provider", error: "No candidates in response" });
    return;
  }

  const answer = result.candidates[0].content?.parts?.[0]?.text || "";
  console.log("Chat response received", JSON.stringify({ model: geminiModel, responseCharacters: answer.length }));

  res.json({
    response: answer
  });
}));

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const err = error instanceof Error ? error : new Error(String(error));
  console.error("Request failed:", err);
  res.status(500).json({
    message: "The AI provider rejected or could not complete the request",
    error: err.message,
  });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Backend server running on port ${port}; templateModel=${geminiModel}; chatModel=${geminiModel}; fallbackModels=${geminiFallbackModelsStr || "none"}; entry=${__filename}`);
});