import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import ts from 'typescript'
let source = (await fs.readFile(new URL('../src/lib/ai.ts', import.meta.url), 'utf8')).replace(/^import .*$/gm, '')
source += '\nexport { routedCall };'
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { routedCall } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
const originalFetch = globalThis.fetch
try {
  let calls = []
  let outputs = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    return Response.json({ choices: [{ message: { content: outputs.shift() } }] })
  }
  const messages = [{ role: 'user', content: 'Return a procedure as JSON.' }]
  outputs = ['{"steps":[{"step":1,"action":"Assess"},{"step":}]}', '{"steps":[{"step":1,"action":"Assess","rationale":"Baseline"}]}']
  const result = await routedCall('retdem', messages, 0.2, 8000, true)
  assert.equal(JSON.parse(result).steps[0].action, 'Assess')
  assert.deepEqual(calls, ['/api/nvidia', '/api/groq'])
  calls = []
  outputs = ['{"steps":[{"step":1}', 'null', '[]']
  await assert.rejects(routedCall('retdem', messages, 0.2, 8000, true), /JSON object/)
  assert.deepEqual(calls, ['/api/nvidia', '/api/groq', '/api/cloudflare'])
  calls = []
  outputs = ['\x60\x60\x60json\n{"steps":[]}\n\x60\x60\x60']
  await routedCall('retdem', messages, 0.2, 8000, true)
  assert.equal(calls.length, 1)
  outputs = ['Ordinary text response']
  assert.equal(await routedCall('chat', messages), 'Ordinary text response')
  console.log('Passed: malformed and truncated JSON trigger fallback; invalid roots rejected; complete fenced JSON and ordinary chat accepted.')
} finally {
  globalThis.fetch = originalFetch
}
