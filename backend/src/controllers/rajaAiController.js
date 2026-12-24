/**
 * @file backend/src/controllers/rajaAiController.js
 * @description Optional Gemini API proxy that lets Raja answer questions about the Daily Expenses application (no UI actions/events).
 * @exports interpretRajaCommand
 */

const ALLOWED_TYPES = new Set(["answer"]);

function sanitizeAction(raw) {
  if (!raw || typeof raw !== "object") return null;
  const type = String(raw.type || "").trim();
  if (!ALLOWED_TYPES.has(type)) return null;
  const reply = String(raw.reply || "").trim();
  if (!reply) return null;
  return { type: "answer", reply: reply.slice(0, 600) };
}

export async function interpretRajaCommand(req, res) {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.json({ enabled: false, action: null });
  }

  const command = String(req.body?.command || "")
    .trim()
    .slice(0, 400);
  if (!command) {
    return res.status(400).json({ enabled: true, error: "Question is required." });
  }

  const currentPath = String(req.body?.currentPath || "/")
    .trim()
    .slice(0, 120);

  const model = String(process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemPrompt = [
    "You are Raja, the read-only Q&A assistant inside the Daily Expenses web and Android app.",
    "You ONLY answer questions about how the application works (features, settings, themes, reports, gestures, roles, backups).",
    "You do NOT perform any application events — never offer or claim to open pages, fill filters, click buttons, scroll, paginate, export files, or edit data.",
    "If the user asks you to perform an action, politely explain that you only answer questions about the app and briefly tell them which page or menu to use.",
    'Return ONLY valid JSON in the shape: {"type":"answer","reply":"<concise 1-3 sentence answer>"}',
  ].join("\n");

  const userPayload = JSON.stringify({
    question: command,
    currentPath,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPayload }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 256,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!response.ok) {
      return res.json({ enabled: true, action: null });
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = JSON.parse(rawText);
    const action = sanitizeAction(parsed);
    return res.json({ enabled: true, action });
  } catch {
    return res.json({ enabled: true, action: null });
  } finally {
    clearTimeout(timer);
  }
}
