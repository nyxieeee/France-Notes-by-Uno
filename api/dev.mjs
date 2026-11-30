// Dev server for local API proxy
// Run with: node api/dev.mjs
// Then start Vite: npm run dev

const { createServer } = await import('http')
const { readFileSync, existsSync } = await import('fs')
const { join, dirname } = await import('path')
const { fileURLToPath } = await import('url')

const __dirname = dirname(fileURLToPath(import.meta.url))
const envPath = join(__dirname, '..', '.env')

// Load .env
if (existsSync(envPath)) {
  const envContent = readFileSync(envPath, 'utf-8')
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim()
    if (trimmed && !trimmed.startsWith('#')) {
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim()
        const value = trimmed.slice(eqIdx + 1).trim()
        if (!process.env[key]) {
          process.env[key] = value
        }
      }
    }
  }
}

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY
const GROQ_API_KEY = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY
const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || process.env.VITE_NVIDIA_API_KEY

const CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN
const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID

const EDGE_VOICES = {
  DOC_UNO: 'en-US-AndrewMultilingualNeural',
  NURSE_FLORENCE: 'en-US-AvaMultilingualNeural',
}

async function edgeSpeech(text, voice) {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts')
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 10000 })
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3)
    const { audioStream } = tts.toStream(text)
    const chunks = []
    await new Promise((resolve, reject) => {
      audioStream.on('data', d => chunks.push(d))
      audioStream.on('close', resolve)
      audioStream.on('error', reject)
    })
    if (!chunks.length) throw new Error('No audio returned')
    return Buffer.concat(chunks)
  } finally {
    tts.close()
  }
}

if (!GEMINI_API_KEY && !GROQ_API_KEY && !NVIDIA_API_KEY && !(CLOUDFLARE_API_TOKEN && CLOUDFLARE_ACCOUNT_ID)) {
  console.warn('⚠ No API keys found in .env. Create a .env file from .env.example')
}

async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost:3001')
  const path = url.pathname


  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Method not allowed' }))
    return
  }

  let body
  try {
    body = await new Promise((resolve, reject) => {
      let data = ''
      req.on('data', chunk => data += chunk)
      req.on('end', () => {
        try { resolve(JSON.parse(data)) } catch { reject(new Error('Invalid JSON')) }
      })
      req.on('error', reject)
    })
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Invalid JSON body' }))
    return
  }

  try {
    if (path === '/api/gemini') {
      if (!GEMINI_API_KEY) throw new Error('VITE_GEMINI_API_KEY not set')
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${body.model}:generateContent?key=${GEMINI_API_KEY}`
      const apiRes = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await apiRes.json()
      res.writeHead(apiRes.status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))

    } else if (path === '/api/groq') {
      if (!GROQ_API_KEY) throw new Error('GROQ_API_KEY not set')
      const apiRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${GROQ_API_KEY}` },
        body: JSON.stringify({ ...body, model: body.model || 'openai/gpt-oss-120b' }),
      })
      const data = await apiRes.json()
      res.writeHead(apiRes.status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))

    } else if (path === '/api/nvidia') {
      if (!NVIDIA_API_KEY) throw new Error('NVIDIA_API_KEY not set')
      const selectedModel = body.model || 'nvidia/nemotron-3.5-super-vl-120b-a12b'
      const apiRes = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${NVIDIA_API_KEY}` },
        body: JSON.stringify({ ...body, model: selectedModel, ...(selectedModel === 'nvidia/nemotron-3.5-super-vl-120b-a12b' ? { chat_template_kwargs: { enable_thinking: false } } : {}) }),
      })
      const data = await apiRes.json()
      res.writeHead(apiRes.status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))

    } else if (path === '/api/cloudflare') {
      if (!CLOUDFLARE_API_TOKEN || !CLOUDFLARE_ACCOUNT_ID) throw new Error('Cloudflare credentials not configured')
      const apiRes = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(CLOUDFLARE_ACCOUNT_ID)}/ai/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${CLOUDFLARE_API_TOKEN}` },
        body: JSON.stringify({ model: '@cf/openai/gpt-oss-20b', messages: body.messages, temperature: body.temperature, max_tokens: body.max_tokens, ...(body.response_format ? { response_format: { type: 'json_object' } } : {}) }),
      })
      const data = await apiRes.json()
      res.writeHead(apiRes.status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(apiRes.ok ? data : { error: data.errors?.[0]?.message || data.error?.message || 'Cloudflare request failed' }))

    } else if (path === '/api/tts') {
      const { text, speaker, voice } = body
      if (!text || !EDGE_VOICES[speaker]) throw new Error('Missing text or unknown speaker')
      const voiceName = typeof voice === 'string' && /^[a-z]{2,3}-[A-Z]{2}-[A-Za-z]+Neural$/.test(voice) ? voice : EDGE_VOICES[speaker]
      const input = String(text).slice(0, 5000)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
      const audio = await edgeSpeech(input, voiceName).catch(() => edgeSpeech(input, voiceName))
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify({ audio: audio.toString('base64'), contentType: 'audio/mpeg' }))

    } else {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Not found' }))
    }
  } catch (error) {
    console.error(`Proxy error [${path}]:`, error)
    res.writeHead(500, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: error.message || 'Internal server error' }))
  }
}

const PORT = 3001
createServer(handleRequest).listen(PORT, () => {
  console.log(`✅ API dev server running on http://localhost:${PORT}`)
  console.log(`   Routes: /api/groq, /api/nvidia, /api/gemini, /api/cloudflare, /api/tts`)
  console.log(`   Start Vite in another terminal: npm run dev`)
})
