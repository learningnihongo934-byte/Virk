// virk-ai: streams chat completions from Workers AI to Virk's AI sidebar.
//   POST /chat   { messages: [{role, content}], model?, max_tokens? }   (Authorization: Bearer <key>)
//   -> text/event-stream of  data: {"t":"token"}  ...  data: {"done":true}
//   GET  /ping   -> { ok, model }                                      (Authorization required)
// Only the SHA-256 of the key is stored here (secret KEY_HASH), so the repo can stay public.
const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it'
const THINKERS = /qwen3|gemma-4|gpt-oss|deepseek|glm|kimi/i
const ALLOWED = /^@cf\/[\w.-]+\/[\w.:-]+$/
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...cors } })

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
async function authorized(req, env) {
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!key || !env.KEY_HASH) return false
  return (await sha256(key)) === env.KEY_HASH.trim().toLowerCase()
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (!(await authorized(req, env))) return json({ error: 'unauthorized' }, 401)
    if (url.pathname === '/ping') return json({ ok: true, model: DEFAULT_MODEL })
    if (url.pathname !== '/chat' || req.method !== 'POST') return json({ error: 'not found' }, 404)

    const body = await req.json().catch(() => null)
    if (!body || !Array.isArray(body.messages) || !body.messages.length) return json({ error: 'messages required' }, 400)
    const model = typeof body.model === 'string' && ALLOWED.test(body.model) ? body.model : DEFAULT_MODEL
    const messages = body.messages.slice(-40).map((m) => ({ role: ['system', 'user', 'assistant'].includes(m.role) ? m.role : 'user', content: String(m.content || '').slice(0, 60000) }))

    let upstream
    try {
      const opts = { messages, stream: true, max_tokens: Math.min(Number(body.max_tokens) || 1500, 4000) }
      if (body.think === false && THINKERS.test(model)) opts.chat_template_kwargs = { enable_thinking: false }
      try { upstream = await env.AI.run(model, opts) }
      catch (e) { if (!opts.chat_template_kwargs) throw e; delete opts.chat_template_kwargs; upstream = await env.AI.run(model, opts) }
    } catch (e) {
      const msg = String(e && e.message || e)
      const quota = /3036|429|neuron|limit|quota/i.test(msg)
      return json({ error: quota ? 'daily free limit reached' : msg, quota }, quota ? 429 : 502)
    }

    // Normalise Workers AI SSE ({response}) and OpenAI-style SSE ({choices[0].delta}) into {t}.
    const enc = new TextEncoder(), dec = new TextDecoder()
    let buf = '', neurons = 0
    const out = new TransformStream({
      transform(chunk, ctrl) {
        buf += dec.decode(chunk, { stream: true })
        const lines = buf.split('\n')
        buf = lines.pop()
        for (const line of lines) {
          const l = line.trim()
          if (!l.startsWith('data:')) continue
          const data = l.slice(5).trim()
          if (data === '[DONE]') continue
          try {
            const j = JSON.parse(data)
            if (j.usage && j.usage.neurons) neurons += j.usage.neurons
            const d = j.choices && j.choices[0] && j.choices[0].delta
            const r = d && (d.reasoning || d.reasoning_content)
            if (r) ctrl.enqueue(enc.encode('data: ' + JSON.stringify({ r }) + '\n\n'))
            const t = j.response ?? (j.choices && j.choices[0] && ((j.choices[0].delta && j.choices[0].delta.content) ?? j.choices[0].text)) ?? ''
            if (t) ctrl.enqueue(enc.encode('data: ' + JSON.stringify({ t }) + '\n\n'))
          } catch {}
        }
      },
      flush(ctrl) { ctrl.enqueue(enc.encode('data: ' + JSON.stringify({ done: true, model, neurons: Math.round(neurons * 10) / 10 }) + '\n\n')) },
    })
    return new Response(upstream.pipeThrough(out), { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', ...cors } })
  },
}
