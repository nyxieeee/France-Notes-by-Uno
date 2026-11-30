import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import ts from 'typescript'
const source = await fs.readFile(new URL('../src/lib/quizGeneration.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { cleanQuizQuestionText: clean } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
const stem = 'Which intervention should the nurse perform?'
const choices = ['Assist with oral hygiene.', 'Administer IV furosemide.', 'Obtain a 12-lead ECG.', 'Perform a neurovascular assessment.']
const suffix = ' A. Obtain a 12-lead ECG. B. Perform a neurovascular assessment. C. Assist with oral hygiene. D. Administer IV furosemide.'
assert.equal(clean(stem + suffix, choices), stem)
assert.equal(clean(stem + suffix.replaceAll('. ', ')\n'), choices), stem)
assert.equal(clean(stem, choices), stem)
const clinicalList = 'Assess findings: A. Airway obstruction B. Breathing difficulty C. Cyanosis D. Drowsiness. Which action is best?'
assert.equal(clean(clinicalList, choices), clinicalList)
const mismatch = stem + suffix.replace('Administer IV furosemide.', 'Give oxygen.')
assert.equal(clean(mismatch, choices), mismatch)
assert.equal(clean(stem + suffix, []), stem + suffix)
assert.equal(clean('Explain the sequence: A. Assess B. Plan', []), 'Explain the sequence: A. Assess B. Plan')
const sataChoices = ['One', 'Two', 'Three', 'Four', 'Five', 'Six']
assert.equal(clean('Select all that apply.\n(A) One\n(B) Two\n(C) Three\n(D) Four\n(E) Five\n(F) Six', sataChoices), 'Select all that apply.')
console.log('Passed: inline, multiline, shuffled and SATA duplicate options removed; clinical lists, written questions and mismatched text preserved.')
