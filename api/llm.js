// Kongu Brilliance — multi-provider LLM proxy with automatic failover.
// Deployed by Vercel as /api/llm. Keys live ONLY in Vercel env vars, never in the page.
//
// Set any of these in Vercel → Project → Settings → Environment Variables.
// The proxy tries every provider that has a key, in order, and for Groq it tries
// several models until one is available on your account:
//   GROQ_API_KEY        (free, fast, recommended)   model override via GROQ_MODEL
//   GEMINI_API_KEY      (Google, free tier)          model override via GEMINI_MODEL
//   OPENROUTER_API_KEY  (many models)                model override via OPENROUTER_MODEL
//   OPENAI_API_KEY      (paid)                        model override via OPENAI_MODEL
//
// Request  (POST):  { messages:[{role,content}], temperature?, json?, image? }
//   image: optional data URL ("data:image/jpeg;base64,...") — routes to a vision
//          model (Gemini free tier, or OpenAI gpt-4o-mini) so the tutor can READ
//          a photo of a student's handwritten work. Text requests are unchanged.
// Response (200):   { text, provider, model, vision? }
// Response (5xx):   { error, tried:[{provider,error}] }

// MODE ROUTING (request field "mode"):
//   paper -> Perplexity first (PERPLEXITY_API_KEY, model PERPLEXITY_MODEL, default sonar-pro)
//   teach -> OpenAI/ChatGPT first (OPENAI_API_KEY)
//   think -> Claude first (ANTHROPIC_API_KEY, model ANTHROPIC_MODEL, default claude-sonnet-5-5)
// If the preferred provider fails or has no key, the others are tried automatically.
// FREE routing: paper -> Gemini (Google, free) ; teach -> Groq GPT-OSS (ChatGPT-style, free) ; think -> Groq/OpenRouter reasoning models (free)
const MODE_ORDER = { paper: ['gemini','groq','openrouter','perplexity','anthropic','openai'], teach: ['groq','gemini','openrouter','openai','anthropic','perplexity'], think: ['groqthink','openrouter','gemini','groq','anthropic','openai','perplexity'] };

const PROVIDERS = [
  {
    id: 'perplexity', keyEnv: 'PERPLEXITY_API_KEY', kind: 'openai', noJson: true,
    url: 'https://api.perplexity.ai/chat/completions',
    models: () => [process.env.PERPLEXITY_MODEL, 'sonar-pro', 'sonar'].filter(Boolean),
  },
  {
    id: 'anthropic', keyEnv: 'ANTHROPIC_API_KEY', kind: 'anthropic',
    models: () => [process.env.ANTHROPIC_MODEL, 'claude-sonnet-5-5', 'claude-haiku-5-5'].filter(Boolean),
  },
  {
    id: 'groqsearch', keyEnv: 'GROQ_API_KEY', kind: 'openai', groundOnly: true, noJson: true,
    url: 'https://api.groq.com/openai/v1/chat/completions',
    models: () => ['groq/compound', 'groq/compound-mini'],
  },
  {
    id: 'groqthink', keyEnv: 'GROQ_API_KEY', kind: 'openai', modeOnly: true,
    url: 'https://api.groq.com/openai/v1/chat/completions',
    models: () => [process.env.GROQ_THINK_MODEL, 'qwen/qwen3-32b', 'deepseek-r1-distill-llama-70b', 'openai/gpt-oss-120b'].filter(Boolean),
  },
  {
    id: 'groq', keyEnv: 'GROQ_API_KEY', kind: 'openai',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    models: () => [process.env.GROQ_MODEL, 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile',
                   'openai/gpt-oss-20b', 'llama-3.1-8b-instant', 'llama3-70b-8192', 'gemma2-9b-it'].filter(Boolean),
  },
  {
    id: 'gemini', keyEnv: 'GEMINI_API_KEY', kind: 'gemini',
    models: () => [process.env.GEMINI_MODEL, 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-latest'].filter(Boolean),
  },
  {
    id: 'openrouter', keyEnv: 'OPENROUTER_API_KEY', kind: 'openai',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    models: () => [process.env.OPENROUTER_MODEL, 'deepseek/deepseek-r1:free', 'meta-llama/llama-3.3-70b-instruct:free', 'meta-llama/llama-3.3-70b-instruct'].filter(Boolean),
  },
  {
    id: 'openai', keyEnv: 'OPENAI_API_KEY', kind: 'openai',
    url: 'https://api.openai.com/v1/chat/completions',
    models: () => [process.env.OPENAI_MODEL, 'gpt-4o-mini'].filter(Boolean),
  },
];

async function callOpenAI(p, key, model, messages, temperature, json) {
  const body = { model, temperature: temperature ?? 0.4, messages };
  if (json && !p.noJson) body.response_format = { type: 'json_object' };
  const r = await fetch(p.url, {
    signal: AbortSignal.timeout(p.groundOnly ? 25000 : 55000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  if (!r.ok) { const e = new Error(p.id + '/' + model + ' ' + r.status + ' ' + raw.slice(0, 140)); e.status = r.status; throw e; }
  const data = JSON.parse(raw);
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error(p.id + '/' + model + ' returned no content');
  return text;
}

async function callAnthropic(key, model, messages, temperature, json) {
  let sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  if (json) sys += '\nRespond with valid JSON only.';
  const msgs = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
  const body = { model, max_tokens: 4096, temperature: temperature ?? 0.4, messages: msgs };
  if (sys) body.system = sys;
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  if (!r.ok) { const e = new Error('anthropic/' + model + ' ' + r.status + ' ' + raw.slice(0, 140)); e.status = r.status; throw e; }
  const data = JSON.parse(raw);
  const text = (data?.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  if (!text) throw new Error('anthropic/' + model + ' returned no content');
  return text;
}

async function callGemini(p, key, model, messages, temperature, ground) {
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  const contents = messages.filter(m => m.role !== 'system').map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }],
  }));
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + key;
  const body = { contents, generationConfig: { temperature: temperature ?? 0.4 } };
  if (sys) body.systemInstruction = { parts: [{ text: sys }] };
  if (ground) body.tools = [{ google_search: {} }];
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ground ? 28000 : 55000) });
  const raw = await r.text();
  if (!r.ok) { const e = new Error('gemini/' + model + ' ' + r.status + ' ' + raw.slice(0, 140)); e.status = r.status; throw e; }
  const data = JSON.parse(raw);
  const text = data?.candidates?.[0]?.content?.parts?.map(x => x.text).join('') || '';
  if (!text) throw new Error('gemini/' + model + ' returned no content');
  return text;
}

// ---- VISION (multimodal) ---------------------------------------------------
function dataUrlParts(image) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(image || '');
  return m ? { mime: m[1], b64: m[2] } : null;
}
async function callGeminiVision(key, model, messages, image, temperature) {
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  const contents = messages.filter(m => m.role !== 'system').map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }],
  }));
  const img = dataUrlParts(image);
  if (img && contents.length) contents[contents.length - 1].parts.push({ inline_data: { mime_type: img.mime, data: img.b64 } });
  else if (img) contents.push({ role: 'user', parts: [{ inline_data: { mime_type: img.mime, data: img.b64 } }] });
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + key;
  const body = { contents, generationConfig: { temperature: temperature ?? 0.3 } };
  if (sys) body.systemInstruction = { parts: [{ text: sys }] };
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const raw = await r.text();
  if (!r.ok) { const e = new Error('gemini-vision/' + model + ' ' + r.status + ' ' + raw.slice(0, 140)); e.status = r.status; throw e; }
  const data = JSON.parse(raw);
  const text = data?.candidates?.[0]?.content?.parts?.map(x => x.text).join('') || '';
  if (!text) throw new Error('gemini-vision returned no content');
  return text;
}
async function callOpenAIVision(url, key, model, messages, image, temperature, json) {
  const msgs = messages.slice();
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === 'user') { msgs[i] = { role: 'user', content: [{ type: 'text', text: msgs[i].content }, { type: 'image_url', image_url: { url: image } }] }; break; }
  }
  const body = { model, temperature: temperature ?? 0.3, messages: msgs };
  if (json) body.response_format = { type: 'json_object' };
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key }, body: JSON.stringify(body) });
  const raw = await r.text();
  if (!r.ok) { const e = new Error('openai-vision/' + model + ' ' + r.status + ' ' + raw.slice(0, 140)); e.status = r.status; throw e; }
  const data = JSON.parse(raw);
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('openai-vision returned no content');
  return text;
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const available = PROVIDERS.filter(p => process.env[p.keyEnv]).map(p => p.id);
    return res.status(200).json({ ok: true, providers: available });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  let payload = req.body;
  if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch { payload = {}; } }
  const { messages, temperature, json, image, mode, ground } = payload || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'messages[] required' });

  // ---- VISION request: route to a multimodal model ----
  if (image) {
    const vtried = [];
    const gk = process.env.GEMINI_API_KEY, ok = process.env.OPENAI_API_KEY;
    if (gk) { try { const text = await callGeminiVision(gk, 'gemini-2.5-flash', messages, image, temperature); return res.status(200).json({ text, provider: 'gemini', model: 'gemini-2.5-flash', vision: true }); } catch (e) { vtried.push({ provider: 'gemini', error: String(e.message || e).slice(0, 180) }); } }
    if (ok) { try { const text = await callOpenAIVision('https://api.openai.com/v1/chat/completions', ok, 'gpt-4o-mini', messages, image, temperature, json); return res.status(200).json({ text, provider: 'openai', model: 'gpt-4o-mini', vision: true }); } catch (e) { vtried.push({ provider: 'openai', error: String(e.message || e).slice(0, 180) }); } }
    return res.status(503).json({ error: 'Vision needs a GEMINI_API_KEY (free) or OPENAI_API_KEY in Vercel env vars.', tried: vtried });
  }

  let active = PROVIDERS.filter(p => process.env[p.keyEnv] && (!p.modeOnly || mode === 'think') && (!p.groundOnly || ground));
  const order = ground ? ['gemini', 'groqsearch', 'groq', 'openrouter'] : MODE_ORDER[mode];
  if (order) active = active.slice().sort((a, b) => {
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  else active = active.filter(p => p.id !== 'perplexity' && p.id !== 'anthropic').concat(active.filter(p => p.id === 'perplexity' || p.id === 'anthropic'));
  if (!active.length) return res.status(503).json({ error: 'No AI provider configured. Add GROQ_API_KEY in Vercel env vars.', tried: [] });

  const tried = [];
  for (const p of active) {
    const key = process.env[p.keyEnv];
    const mlist = ground && p.id === 'gemini' ? ['gemini-2.5-flash-lite', 'gemini-2.5-flash'] : p.models();
    for (const model of mlist) {
      try {
        let text = p.kind === 'gemini'
          ? await callGemini(p, key, model, messages, temperature, ground && !model.startsWith('gemini-1'))
          : p.kind === 'anthropic'
          ? await callAnthropic(key, model, messages, temperature, json)
          : await callOpenAI(p, key, model, messages, temperature, json);
        text = String(text).replace(/<think>[\s\S]*?<\/think>/g, '').trim();
        if (!text) throw new Error(p.id + '/' + model + ' empty after reasoning');
        return res.status(200).json({ text, provider: p.id, model, mode: mode || null, grounded: !!(ground && ((p.id === 'gemini' && !model.startsWith('gemini-1')) || p.id === 'groqsearch')), ...(ground ? { tried } : {}) });
      } catch (e) {
        tried.push({ provider: p.id, model, error: String(e.message || e).slice(0, 180) });
        // model_not_found → try next model; other errors → also try next, then next provider
      }
    }
  }
  return res.status(502).json({ error: 'All providers failed', tried });
}
