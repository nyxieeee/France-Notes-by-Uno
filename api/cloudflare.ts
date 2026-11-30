import type { VercelRequest, VercelResponse } from '@vercel/node'

const CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN
const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID

// Optional Cloudflare Workers AI text backup. Model is pinned server-side.
export const config = { maxDuration: 60 }

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  if (!CLOUDFLARE_API_TOKEN || !CLOUDFLARE_ACCOUNT_ID) {
    return res.status(500).json({ error: 'Cloudflare credentials not configured' })
  }

  const { messages, temperature, max_tokens, response_format } = req.body

  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(CLOUDFLARE_ACCOUNT_ID)}/ai/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${CLOUDFLARE_API_TOKEN}`,
      },
      body: JSON.stringify({
        model: '@cf/openai/gpt-oss-20b',
        messages,
        temperature,
        max_tokens,
        ...(response_format ? { response_format: { type: 'json_object' } } : {}),
      }),
    })

    const data = await response.json()

    if (!response.ok) {
      return res.status(response.status).json({ error: data.errors?.[0]?.message || data.error?.message || response.statusText })
    }

    return res.status(200).json(data)
  } catch (error: any) {
    console.error('Cloudflare proxy error:', error)
    return res.status(500).json({ error: error.message || 'Internal server error' })
  }
}
