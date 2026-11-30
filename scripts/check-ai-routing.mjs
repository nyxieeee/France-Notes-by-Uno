import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import ts from 'typescript'

const load = async source => import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText).toString('base64'))
const originalFetch = globalThis.fetch
const savedEnv = { ...process.env }
try {
  const source = (await fs.readFile(new URL('../src/lib/ai.ts', import.meta.url), 'utf8')).replace(/^import .*$/gm, '')
  const ai = await load(source)
  let calls = []
  let fail = new Set()
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body)
    calls.push({ url, body })
    if (fail.has(url)) return Response.json({ error: 'Unavailable' }, { status: 429 })
    return Response.json({ choices: [{ message: { content: '<think>internal</think>Result' } }] })
  }
  const messages = [{ role: 'user', content: 'Explain the topic.' }]
  for (const feature of ['quiz', 'retdem', 'recitation', 'studybox', 'reviewer', 'ppt', 'funfact']) {
    calls = []
    assert.equal(await ai.generateChatCompletion(messages, feature), 'Result')
    assert.equal(calls[0].url, '/api/nvidia')
    assert.equal(calls[0].body.model, 'nvidia/nemotron-3.5-super-vl-120b-a12b')
    assert.equal(calls.length, 1)
  }
  calls = []
  await ai.generateChatCompletion(messages, 'chat')
  assert.equal(calls[0].body.model, 'openai/gpt-oss-120b')
  calls = []
  fail = new Set(['/api/nvidia', '/api/groq'])
  await ai.generateChatCompletion(messages, 'quiz')
  assert.deepEqual(calls.map(c => c.url), ['/api/nvidia', '/api/groq', '/api/cloudflare'])
  assert.equal(calls[2].body.model, '@cf/openai/gpt-oss-20b')
  calls = []
  fail = new Set(['/api/gemini'])
  await assert.rejects(ai.generateChatCompletion(messages, 'knowledge'), /Unavailable/)
  assert.deepEqual(calls.map(c => c.url), ['/api/gemini'])

  process.env.NVIDIA_API_KEY = 'fixture-key'
  const { default: nvidiaHandler } = await load(await fs.readFile(new URL('../api/nvidia.ts', import.meta.url), 'utf8'))
  const nvidiaResponse = { status(value) { this.code = value; return this }, json(value) { this.value = value; return this } }
  let nvidiaBody
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://integrate.api.nvidia.com/v1/chat/completions')
    nvidiaBody = JSON.parse(options.body)
    // Reproduce a reasoning-only response if the direct-answer flag is absent.
    return Response.json({ choices: [{ message: { content: nvidiaBody.chat_template_kwargs?.enable_thinking === false ? '{"questions":[]}' : '', reasoning_content: 'Internal reasoning' } }] })
  }
  await nvidiaHandler({ method: 'POST', body: { messages, max_tokens: 6000, response_format: { type: 'json_object' } } }, nvidiaResponse)
  assert.equal(nvidiaResponse.code, 200)
  assert.equal(nvidiaBody.chat_template_kwargs.enable_thinking, false)
  assert.equal(nvidiaBody.max_tokens, 6000)
  assert.deepEqual(nvidiaBody.response_format, { type: 'json_object' })
  assert.equal(nvidiaResponse.value.choices[0].message.content, '{"questions":[]}')
  await nvidiaHandler({ method: 'POST', body: { model: 'nvidia/nemotron-nano-12b-v2-vl', messages } }, nvidiaResponse)
  assert.equal(nvidiaBody.chat_template_kwargs, undefined)

  process.env.CLOUDFLARE_ACCOUNT_ID = 'fixture-account'
  process.env.CLOUDFLARE_API_TOKEN = 'fixture-token'
  const { default: handler } = await load(await fs.readFile(new URL('../api/cloudflare.ts', import.meta.url), 'utf8'))
  let sent
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/fixture-account/ai/v1/chat/completions')
    assert.equal(options.headers.Authorization, 'Bearer fixture-token')
    sent = JSON.parse(options.body)
    return Response.json({ choices: [{ message: { content: '{}' } }] })
  }
  const response = { status(value) { this.code = value; return this }, json(value) { this.value = value; return this } }
  await handler({ method: 'POST', body: { model: 'unapproved-model', messages, max_tokens: 200, response_format: { type: 'json_object' } } }, response)
  assert.equal(response.code, 200)
  assert.equal(sent.model, '@cf/openai/gpt-oss-20b')
  assert.equal(sent.max_tokens, 200)
  assert.deepEqual(sent.response_format, { type: 'json_object' })
  await handler({ method: 'GET' }, response)
  assert.equal(response.code, 405)
  globalThis.fetch = async () => Response.json({ errors: [{ message: 'Daily allowance exhausted' }] }, { status: 429 })
  await handler({ method: 'POST', body: { messages } }, response)
  assert.equal(response.code, 429)
  assert.equal(response.value.error, 'Daily allowance exhausted')
  console.log('Passed: Nemotron generation routes, Groq chat, Cloudflare fallback order, Gemini isolation, reasoning cleanup, proxy model pinning, JSON forwarding and quota errors, and Nemotron direct-answer mode.')
} finally {
  globalThis.fetch = originalFetch
  for (const key of ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'NVIDIA_API_KEY']) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
}
