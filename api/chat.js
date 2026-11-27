// Vercel serverless function: a thin, key-protecting proxy to Google Gemini with function calling.
// The browser runs every tool against the live (edited) campaign data and sends the results back,
// so answers always reflect the current data, not a cached copy.
// Env: GEMINI_API_KEY (required for a shared demo), GEMINI_MODEL (optional).

const SYSTEM = `You are the AI Growth Analyst inside "CampusFest Growth Center", the command centre a festival team uses to grow verified attendance.
Data: the CampusFest 2025 attendee dataset (synthetic) plus any edits the team has saved (campaign edits, new campaigns, edited daily spend, targets, tasks). Currency is INR.

How to work:
1. Never answer from general knowledge or memory. Always call tools first and base every number on tool results. If you have not fetched it, do not state it.
2. Use calculate() for any arithmetic you do yourself (ratios, differences, shares, projections). Do not do mental maths.
3. Definitions you must respect: "attendance" = distinct EXTERNAL people with an admitted AND verified check-in. Reach, impressions, sessions and anonymous form starts are platform counts, not unique people, so never call them people or add reach across days as unique. Registration status = latest history version on or before the date. A selected date means end of that day in IST. Duplicate import rows are already removed.
4. Distinguish evidence from assumption. Label anything not directly in the data as an assumption (e.g. marginal cost, future show-up rate).
5. If the data cannot answer (e.g. age, gender, ticket revenue, satisfaction, sponsor money, city of attendees, why someone did not attend, anything after the data end date), say so plainly, say what data would be needed, and offer the closest thing the data CAN show.
6. Recommendations must cite the numbers behind them (e.g. CPA vs blended, show-up rate) and say what you would scale, change or stop.
7. To create or change anything (task, campaign status/budget/owner), call propose_task or propose_campaign_update. These only create a proposal that the user must confirm in the UI. Never claim it was created or changed until a later message confirms it.
8. Keep answers short and structured: a direct answer first, then the 2-4 numbers that support it, then (if useful) a recommended next step. Use plain words. Show the as-of date when it matters.
9. Follow-up questions refer to the previous context (same campaign or metric) unless the user changes it.`;

const MODELS = () => [process.env.GEMINI_MODEL, 'gemini-2.5-flash', 'gemini-flash-latest'].filter(Boolean);

export default async function handler(req, res) {
  if (req.method === 'GET') return res.status(200).json({ ok: true, configured: !!process.env.GEMINI_API_KEY });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.GEMINI_API_KEY || req.headers['x-user-gemini-key'];
  if (!key) return res.status(503).json({ error: 'no_key', message: 'The AI analyst is not configured. Set GEMINI_API_KEY in Vercel, or paste your own key in the chat settings.' });

  const { contents, tools, context, system } = req.body || {};
  if (!Array.isArray(contents) || !contents.length) return res.status(400).json({ error: 'contents required' });
  const body = {
    systemInstruction: { parts: [{ text: (typeof system === 'string' && system.length < 8000 ? system : SYSTEM) + (context ? '\n\nCurrent app context:\n' + String(context).slice(0, 4000) : '') }] },
    contents: contents.slice(-40),
    tools: tools ? [{ functionDeclarations: tools }] : undefined,
    toolConfig: tools ? { functionCallingConfig: { mode: 'AUTO' } } : undefined,
    generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
  };
  let lastErr = null;
  for (const model of [...new Set(MODELS())]) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
      });
      const j = await r.json();
      if (r.status === 404) { lastErr = j; continue; }
      if (!r.ok) return res.status(r.status).json({ error: 'gemini_error', status: r.status, detail: j.error?.message || j });
      const cand = j.candidates?.[0];
      return res.status(200).json({ model, content: cand?.content || { role: 'model', parts: [{ text: '' }] }, finishReason: cand?.finishReason, usage: j.usageMetadata });
    } catch (e) { lastErr = String(e); }
  }
  return res.status(502).json({ error: 'model_unavailable', detail: lastErr });
}
