import type { VercelRequest, VercelResponse } from '@vercel/node'

const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || process.env.VITE_NVIDIA_API_KEY

// NVIDIA NIM endpoint — compatible with OpenAI chat completions format
export const config = { maxDuration: 60 }

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  if (!NVIDIA_API_KEY) {
    return res.status(500).json({ error: 'NVIDIA_API_KEY not configured' })
  }

  const { model, messages, temperature, max_tokens, response_format } = req.body
  const selectedModel = model || 'nvidia/nemotron-3.5-super-vl-120b-a12b'

  try {
    const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${NVIDIA_API_KEY}`,
      },
      body: JSON.stringify({
        model: selectedModel,
        // Reserve the output budget for the answer rather than hidden reasoning.
        ...(selectedModel === 'nvidia/nemotron-3.5-super-vl-120b-a12b'
          ? { chat_template_kwargs: { enable_thinking: false } } : {}),
        messages,
        temperature,
        max_tokens,
        ...(response_format ? { response_format: { type: 'json_object' } } : {}),
      }),
    })

    const data = await response.json()

    if (!response.ok) {
      return res.status(response.status).json({ error: data.error?.message || response.statusText })
    }

    return res.status(200).json(data)
  } catch (error: any) {
    console.error('NVIDIA proxy error:', error)
    return res.status(500).json({ error: error.message || 'Internal server error' })
  }
}
