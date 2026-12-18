// ============================================================
// Notes to Quiz - Backend
// This server does 2 things:
//   1. Serves the website files from the "public" folder
//   2. Provides /api/generate-quiz which talks to Gemini safely
// ============================================================

require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "";

const MAX_NOTES_LENGTH = 12000;
const MIN_NOTES_LENGTH = 50;
const GEMINI_TIMEOUT_MS = 25000;
const RETRYABLE_STATUSES = new Set([429, 503]);

app.use(express.json({ limit: "200kb" }));
app.use(express.static(path.join(__dirname, "public")));

// ------------------------------------------------------------
// Build the prompt we send to Gemini
// ------------------------------------------------------------
function buildPrompt(notes, count, type) {
  let typeInstruction;

  if (type === "mcq") {
    typeInstruction = `Create exactly ${count} multiple choice questions (type "mcq").`;
  } else if (type === "truefalse") {
    typeInstruction = `Create exactly ${count} true or false questions (type "truefalse").`;
  } else {
    const mcqCount = Math.ceil(count / 2);
    const tfCount = count - mcqCount;
    typeInstruction = `Create exactly ${count} questions in total: ${mcqCount} multiple choice questions (type "mcq") and ${tfCount} true or false questions (type "truefalse").`;
  }

  return `You are a helpful teacher. Read the student's study notes and create a quiz from them.

${typeInstruction}

Rules:
- Use ONLY information from the notes below.
- "mcq" questions must have exactly 4 options, with only one correct answer.
- "truefalse" questions must have exactly 2 options: ["True", "False"].
- "correctIndex" is the position (starting from 0) of the correct option.
- "explanation" is 1-2 simple sentences explaining why the answer is correct.
- Mix the position of correct answers; do not always make it the same option.

STUDENT NOTES:
"""
${notes}
"""`;
}

// ------------------------------------------------------------
// Safely parse JSON text from Gemini
// ------------------------------------------------------------
function parseJson(text) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("AI returned empty text.");
  }
  try {
    return JSON.parse(text);
  } catch (_) {
    const cleaned = text.replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1) {
      throw new Error("AI did not return JSON.");
    }
    return JSON.parse(cleaned.slice(start, end + 1));
  }
}

// ------------------------------------------------------------
// Clean and validate questions before sending to frontend
// ------------------------------------------------------------
function cleanQuestions(data, count) {
  const list = Array.isArray(data) ? data : data?.questions;
  if (!Array.isArray(list)) {
    throw new Error("AI response did not contain a questions list.");
  }

  const cleaned = [];

  for (const q of list) {
    if (!q || typeof q.question !== "string") continue;

    const isTrueFalse = q.type === "truefalse";
    const options = isTrueFalse ? ["True", "False"] : q.options;

    if (!Array.isArray(options)) continue;
    if (!isTrueFalse && options.length !== 4) continue;

    const correctIndex = Number(q.correctIndex);
    if (!Number.isInteger(correctIndex)) continue;
    if (correctIndex < 0 || correctIndex >= options.length) continue;

    const trimmedOptions = options.map((o) => String(o).trim());
    if (trimmedOptions.some((o) => !o)) continue;

    cleaned.push({
      type: isTrueFalse ? "truefalse" : "mcq",
      question: q.question.trim(),
      options: trimmedOptions,
      correctIndex,
      explanation: String(q.explanation || "No explanation provided.").trim(),
    });
  }

  if (cleaned.length === 0) {
    throw new Error("AI did not create any valid questions. Please try again.");
  }

  return cleaned.slice(0, count);
}

// ------------------------------------------------------------
// Call Gemini with automatic retry on 429 / 503
// ------------------------------------------------------------
async function callGeminiModel(modelName, payload, parentSignal) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
  const delaysMs = [1200, 2500];

  for (let attempt = 0; attempt <= delaysMs.length; attempt += 1) {
    const res = await fetch(url, {
      method: "POST",
      signal: parentSignal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": API_KEY,
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, status: res.status, data };

    if (!RETRYABLE_STATUSES.has(res.status) || attempt === delaysMs.length) {
      return { ok: false, status: res.status, data };
    }

    await new Promise((r) => setTimeout(r, delaysMs[attempt]));
  }
}

// ------------------------------------------------------------
// API route: POST /api/generate-quiz
// ------------------------------------------------------------
app.post("/api/generate-quiz", async (req, res) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    if (!API_KEY) {
      return res.status(500).json({
        error: "Server is missing GEMINI_API_KEY. Check your .env file.",
      });
    }

    let { notes, count, type } = req.body || {};

    if (typeof notes !== "string" || notes.trim().length < MIN_NOTES_LENGTH) {
      return res.status(400).json({
        error: `Please enter at least ${MIN_NOTES_LENGTH} characters of notes.`,
      });
    }
    notes = notes.trim().slice(0, MAX_NOTES_LENGTH);

    count = parseInt(count, 10);
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      return res.status(400).json({ error: "Number of questions must be 1 to 20." });
    }

    if (!["mcq", "truefalse", "mixed"].includes(type)) {
      type = "mixed";
    }

    const payload = {
      contents: [{ parts: [{ text: buildPrompt(notes, count, type) }] }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            questions: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  type: { type: "STRING", enum: ["mcq", "truefalse"] },
                  question: { type: "STRING" },
                  options: { type: "ARRAY", items: { type: "STRING" } },
                  correctIndex: { type: "INTEGER" },
                  explanation: { type: "STRING" },
                },
                required: ["type", "question", "options", "correctIndex", "explanation"],
              },
            },
          },
          required: ["questions"],
        },
      },
    };

    let attemptRes = await callGeminiModel(MODEL, payload, controller.signal);
    if (
      !attemptRes.ok &&
      RETRYABLE_STATUSES.has(attemptRes.status) &&
      FALLBACK_MODEL &&
      FALLBACK_MODEL !== MODEL
    ) {
      attemptRes = await callGeminiModel(FALLBACK_MODEL, payload, controller.signal);
    }

    if (!attemptRes.ok) {
      const status = attemptRes.status;
      console.error("Gemini error:", JSON.stringify(attemptRes.data));
      let message = "Gemini API error. Please try again.";
      if (status === 503) {
        message = "Gemini is busy right now (503). Wait a few seconds and try again.";
      } else if (status === 429) {
        message = "Too many requests right now. Wait a minute and try again.";
      } else if (status === 400 || status === 403) {
        message = "Gemini rejected the request. Check your API key in .env.";
      } else if (status === 404) {
        message = "Model not found. Update GEMINI_MODEL in your .env file.";
      }
      return res.status(502).json({ error: message });
    }

    const result = attemptRes.data;
    const parts = result?.candidates?.[0]?.content?.parts;
    if (!parts || parts.length === 0) {
      return res.status(502).json({
        error: "Gemini returned an empty answer (maybe blocked by safety filters). Try different notes.",
      });
    }

    const text = parts.map((p) => p.text || "").join("");
    const questions = cleanQuestions(parseJson(text), count);
    return res.json({ questions });
  } catch (err) {
    if (err.name === "AbortError") {
      return res.status(504).json({ error: "Gemini took too long to respond. Try shorter notes." });
    }
    console.error("Server error:", err);
    return res.status(500).json({ error: err.message || "Something went wrong on the server." });
  } finally {
    clearTimeout(timeout);
  }
});

// Simple health check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", keyLoaded: Boolean(API_KEY), model: MODEL });
});

app.listen(PORT, () => {
  console.log(`Notes to Quiz running at http://localhost:${PORT}`);
  if (!API_KEY) {
    console.log("WARNING: GEMINI_API_KEY is not set. Create a .env file first.");
  }
});