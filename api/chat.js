import { demoWatermark, requireEngineAccess } from './_auth.js';

// =============================================================
// THE PROFILER — Server-side API endpoint
// =============================================================
// Deploy this file to Vercel at: /api/chat.js
// Set an environment variable ANTHROPIC_API_KEY in Vercel settings.
// The frontend (profiler-bot-live.html) automatically calls /api/chat
// when deployed, so your key never appears in the browser.
// =============================================================

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const access = await requireEngineAccess(req, res);
  if (!access) return;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'AI chat is unavailable.' });
  }

  try {
    const { system, messages } = req.body || {};

    if (typeof system !== 'string' || !system.trim() || !Array.isArray(messages) || !messages.length ||
        messages.some(m => !['user','assistant'].includes(m?.role) || typeof m.content !== 'string')) {
      return res.status(400).json({ error: 'Missing system or messages' });
    }

    if (messages.length > 80 || system.length + messages.reduce((size, m) => size + m.content.length, 0) > 60000) {
      return res.status(413).json({error: 'Please shorten the conversation.'});
    }
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(45000),
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6',
        max_tokens: 1024,
        system,
        messages
      })
    });

    if (!response.ok) {
      return res.status(response.status === 429 ? 429 : 502).json({
        error: 'The chat service is unavailable. Try again later.'
      });
    }

    const data = await response.json();
    const reply = data.content?.[0]?.text || '';

    return res.status(200).json({ reply: demoWatermark(reply, access.tier), tier: access.tier });
  } catch {
    return res.status(502).json({error: 'The chat service is unavailable. Try again later.'});
  }
}
