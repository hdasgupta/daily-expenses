/**
 * @file backend/src/controllers/rajaAiController.js
 * @description Optional Gemini API proxy that translates natural-language/noisy speech commands for Raja into safe structured UI actions.
 * @exports interpretRajaCommand
 */

const ALLOWED_TYPES = new Set([
  "open_nav",
  "close_nav",
  "navigate",
  "change_input",
  "click_button",
  "answer",
]);

function sanitizeAction(raw, allowedPaths) {
  if (!raw || typeof raw !== "object") return null;
  const type = String(raw.type || "").trim();
  if (!ALLOWED_TYPES.has(type)) return null;

  if (type === "open_nav" || type === "close_nav") {
    return { type };
  }
  if (type === "navigate") {
    const path = String(raw.path || "").trim();
    if (!path || (allowedPaths.size > 0 && !allowedPaths.has(path))) return null;
    return { type: "navigate", path };
  }
  if (type === "change_input") {
    const field = String(raw.field || "").trim();
    const value = String(raw.value ?? "").trim();
    if (!field || !value) return null;
    return { type: "change_input", field, value };
  }
  if (type === "click_button") {
    const label = String(raw.label || "").trim();
    if (!label) return null;
    return { type: "click_button", label };
  }
  if (type === "answer") {
    const reply = String(raw.reply || "").trim();
    if (!reply) return null;
    return { type: "answer", reply: reply.slice(0, 600) };
  }
  return null;
}

export async function interpretRajaCommand(req, res) {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.json({ enabled: false, action: null });
  }

  const command = String(req.body?.command || "").trim().slice(0, 400);
  if (!command) {
    return res.status(400).json({ enabled: true, error: "Command is required." });
  }

  const currentPath = String(req.body?.currentPath || "/").trim().slice(0, 120);
  const routes = Array.isArray(req.body?.routes) ? req.body.routes.slice(0, 60) : [];
  const buttons = Array.isArray(req.body?.buttons) ? req.body.buttons.slice(0, 40) : [];
  const fields = Array.isArray(req.body?.fields) ? req.body.fields.slice(0, 30) : [];

  const allowedPaths = new Set(
    routes
      .map((r) => String(r?.path || "").trim())
      .filter(Boolean),
  );

  const model = String(process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemPrompt = [
    "You are Raja, the voice & text assistant inside the Daily Expenses web/Android app.",
    "Convert the user's utterance (which may contain speech-to-text typos) into ONE JSON action object.",
    "Allowed JSON shapes:",
    '- {"type":"open_nav"}',
    '- {"type":"close_nav"}',
    '- {"type":"navigate","path":"<exact path from routes>"}',
    '- {"type":"change_input","field":"<best matching field label>","value":"<new value>"}',
    '- {"type":"click_button","label":"<best matching button text>"}',
    '- {"type":"answer","reply":"<short 1-2 sentence answer>"}',
    "Never invent paths outside the provided routes list. Return ONLY valid JSON.",
  ].join("\n");

  const userPayload = JSON.stringify({
    command,
    currentPath,
    routes: routes.map((r) => ({ path: r?.path, label: r?.label })),
    visibleButtons: buttons,
    visibleFields: fields,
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
          temperature: 0.1,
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
    const action = sanitizeAction(parsed, allowedPaths);
    return res.json({ enabled: true, action });
  } catch {
    return res.json({ enabled: true, action: null });
  } finally {
    clearTimeout(timer);
  }
}
