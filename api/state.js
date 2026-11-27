// Optional shared persistence on Vercel using an Upstash Redis / Vercel KV store (REST API).
// If no store is connected, the app keeps saved changes in each visitor's browser instead.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = process.env.STATE_KEY || 'campusfest:overlay:v1';

async function redis(cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(cmd) });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).result;
}

export default async function handler(req, res) {
  if (!URL_ || !TOKEN) return res.status(200).json({ enabled: false });
  try {
    if (req.method === 'GET') { const v = await redis(['GET', KEY]); return res.status(200).json({ enabled: true, overlay: v ? JSON.parse(v) : null }); }
    if (req.method === 'PUT') {
      const s = JSON.stringify(req.body?.overlay ?? null);
      if (s.length > 900_000) return res.status(413).json({ error: 'overlay too large' });
      await redis(['SET', KEY, s]); return res.status(200).json({ enabled: true, saved: true });
    }
    if (req.method === 'DELETE') { await redis(['DEL', KEY]); return res.status(200).json({ enabled: true, reset: true }); }
    return res.status(405).json({ error: 'method' });
  } catch (e) { return res.status(500).json({ enabled: true, error: String(e) }); }
}
