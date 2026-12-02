import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = path.dirname(fileURLToPath(import.meta.url))
const page = readFileSync(path.join(here, 'WorkerConsolePage.tsx'), 'utf8')
const app = readFileSync(path.join(here, '../App.tsx'), 'utf8')

describe('OMDA Worker Console safety and navigation contract', () => {
  it('is reachable from the authenticated dashboard navigation and router', () => {
    expect(app).toContain("to: '/workers', label: 'Workers'")
    expect(app).toContain('path="/workers" element={<WorkerConsolePage />}')
  })

  it('keeps one-time worker credentials in component memory only', () => {
    expect(page).toContain('setOneTimeSecret({ token: result.workerToken')
    expect(page).toContain('navigator.clipboard.writeText(oneTimeSecret.token)')
    expect(page).toContain('never stored by this page')
    expect(page).not.toMatch(/localStorage\.(?:setItem|getItem)\([^)]*workerToken/i)
  })

  it('exposes short-lived one-time approvals without granting execution or external publishing', () => {
    expect(page).toContain('Human approval gateway')
    expect(page).toContain('createOmdaWorkerApproval')
    expect(page).toContain('Approve once')
    expect(page).toContain('consumed once by the assigned worker while it owns a live lease')
  })

  it('does not expose an execution or external publishing action', () => {
    expect(page).not.toMatch(/\/execute|\/publish|sendEmail|submitApplication/i)
    expect(page).toContain('neither handler launches agents')
    expect(page).toContain('Only running sessions can be assigned')
  })

  it('exposes downloadable task preparation receipts without implying task execution', () => {
    expect(page).toContain('Task preparation artifacts')
    expect(page).toContain('listOmdaWorkerExecutions')
    expect(page).toContain('exportOmdaWorkerExecution')
    expect(page).toContain('Download JSON')
    expect(page).toContain('They do not start the task or cause external side effects')
  })

  it('exposes integrity-checked generated file downloads for the bounded artifact handler', () => {
    expect(page).toContain('Generated files')
    expect(page).toContain('listOmdaWorkerGeneratedArtifacts')
    expect(page).toContain('exportOmdaWorkerGeneratedArtifact')
    expect(page).toContain('Download file')
    expect(page).toContain('HTML, scripts and binary files are not accepted')
  })

  it('exposes approval-gated static website previews with sandboxed frames and integrity-checked downloads', () => {
    expect(page).toContain('Static website previews')
    expect(page).toContain('exportOmdaWorkerSitePreview')
    expect(page).toContain('srcDoc={previewDocument.html}')
    expect(page).toContain('sandbox=""')
    expect(page).toContain('Download HTML')
    expect(page).toContain('scripts, forms and external requests are excluded')
  })
})
