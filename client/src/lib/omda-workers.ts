import { apiFetch } from './api'

export interface OmdaWorker {
  id: string
  workerId: string
  label: string
  status: 'active' | 'revoked'
  revision: number
  createdAt: string
  updatedAt: string
  lastSeenAt: string | null
  revokedAt: string | null
  scope: readonly string[]
}

export interface WorkerVerification {
  valid: boolean
  reason: string | null
  eventCount: number
  lastHash: string | null
}

export interface WorkerListResponse {
  items: Array<{ worker: OmdaWorker; verification: WorkerVerification }>
  maxActiveWorkers: number
}

export interface WorkerCredentialResponse {
  worker: OmdaWorker
  workerToken: string
  tokenDelivery: 'shown_once'
}

export interface WorkerAssignmentsResponse {
  workerId: string
  items: Array<{
    assignment: {
      id: string
      workerId: string
      sessionId: string
      status: 'active' | 'revoked'
      revision: number
      createdAt: string
      updatedAt: string
      revokedAt: string | null
    }
    verification: WorkerVerification
  }>
  maxActiveAssignments: number
}

export interface TaskSessionSummary {
  id: string
  label: string
  planSha256: string
  status: 'draft' | 'running' | 'paused' | 'completed' | 'cancelled' | 'failed'
  revision: number
  createdAt: string
  updatedAt: string
}

export interface TaskSessionListResponse {
  items: TaskSessionSummary[]
  page: number
  pageSize: number
  total: number
}


export const OMDA_WORKER_APPROVAL_ACTIONS = [
  'task.prepare',
  'artifact.generate',
  'website.preview',
  'job.draft',
  'email.draft',
] as const
export type OmdaWorkerApprovalAction = typeof OMDA_WORKER_APPROVAL_ACTIONS[number]

export interface OmdaWorkerApproval {
  id: string
  workerId: string
  assignmentId: string
  sessionId: string
  action: OmdaWorkerApprovalAction
  status: 'approved' | 'consumed' | 'revoked' | 'expired'
  expired: boolean
  revision: number
  createdAt: string
  updatedAt: string
  expiresAt: string
  consumedAt: string | null
  revokedAt: string | null
  expiredAt: string | null
}

export interface WorkerApprovalsResponse {
  workerId: string
  items: Array<{ approval: OmdaWorkerApproval; verification: WorkerVerification }>
  maxActiveApprovals: number
}

const workerPath = (id: string) => '/api/omda/workers/' + encodeURIComponent(id)
const assignmentPath = (id: string, sessionId: string) =>
  workerPath(id) + '/assignments/' + encodeURIComponent(sessionId)

export function listOmdaWorkers(): Promise<WorkerListResponse> {
  return apiFetch<WorkerListResponse>('/api/omda/workers')
}

export function listOmdaTaskSessions(): Promise<TaskSessionListResponse> {
  return apiFetch<TaskSessionListResponse>('/api/omda/task-sessions?page=1&pageSize=100')
}

export function createOmdaWorker(label: string): Promise<WorkerCredentialResponse> {
  return apiFetch<WorkerCredentialResponse>('/api/omda/workers', {
    method: 'POST',
    body: JSON.stringify({ label }),
  })
}

export function rotateOmdaWorkerCredential(id: string, expectedRevision: number): Promise<WorkerCredentialResponse> {
  return apiFetch<WorkerCredentialResponse>(workerPath(id) + '/rotate', {
    method: 'POST',
    body: JSON.stringify({ expectedRevision }),
  })
}

export function revokeOmdaWorkerCredential(id: string, expectedRevision: number): Promise<{ worker: OmdaWorker }> {
  return apiFetch<{ worker: OmdaWorker }>(workerPath(id) + '/revoke', {
    method: 'POST',
    body: JSON.stringify({ expectedRevision }),
  })
}

export function listOmdaWorkerAssignments(id: string): Promise<WorkerAssignmentsResponse> {
  return apiFetch<WorkerAssignmentsResponse>(workerPath(id) + '/assignments')
}

export function assignOmdaWorkerToSession(id: string, sessionId: string) {
  return apiFetch( workerPath(id) + '/assignments', {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  })
}

export function revokeOmdaWorkerAssignment(id: string, sessionId: string, expectedRevision: number) {
  return apiFetch(assignmentPath(id, sessionId) + '/revoke', {
    method: 'POST',
    body: JSON.stringify({ expectedRevision }),
  })
}

export function verifyOmdaWorker(id: string) {
  return apiFetch(workerPath(id) + '/verify')
}

export function verifyOmdaWorkerAssignment(id: string, sessionId: string) {
  return apiFetch(assignmentPath(id, sessionId) + '/verify')
}


export function listOmdaWorkerApprovals(id: string): Promise<WorkerApprovalsResponse> {
  return apiFetch<WorkerApprovalsResponse>(workerPath(id) + '/approvals')
}

export function createOmdaWorkerApproval(
  id: string,
  input: { sessionId: string; action: OmdaWorkerApprovalAction; ttlSeconds?: number },
) {
  return apiFetch<{ approval: OmdaWorkerApproval; verification: WorkerVerification; created: boolean; ttlSeconds: number }>(
    workerPath(id) + '/approvals',
    { method: 'POST', body: JSON.stringify(input) },
  )
}

export function revokeOmdaWorkerApproval(id: string, approvalId: string, expectedRevision: number) {
  return apiFetch<{ approval: OmdaWorkerApproval; verification: WorkerVerification }>(
    workerPath(id) + '/approvals/' + encodeURIComponent(approvalId) + '/revoke',
    { method: 'POST', body: JSON.stringify({ expectedRevision }) },
  )
}


export interface OmdaWorkerExecution {
  id: string
  workerId: string
  sessionId: string
  action: 'task.prepare'
  status: 'succeeded'
  artifactSha256: string
  artifactBytes: number
  createdAt: string
  completedAt: string
}

export interface WorkerExecutionsResponse {
  workerId: string
  items: Array<{
    execution: OmdaWorkerExecution
    verification: { valid: boolean; artifactSha256: string; artifactBytes: number }
  }>
  maxRetainedExecutions: number
}

export interface WorkerExecutionExportResponse {
  execution: OmdaWorkerExecution
  verification: { valid: boolean; artifactSha256: string; artifactBytes: number }
  artifact: Record<string, unknown>
}

export function listOmdaWorkerExecutions(id: string): Promise<WorkerExecutionsResponse> {
  return apiFetch<WorkerExecutionsResponse>(workerPath(id) + '/executions')
}

export function exportOmdaWorkerExecution(id: string, executionId: string): Promise<WorkerExecutionExportResponse> {
  return apiFetch<WorkerExecutionExportResponse>(
    workerPath(id) + '/executions/' + encodeURIComponent(executionId) + '/export',
  )
}

export interface OmdaWorkerGeneratedArtifact {
  id: string
  workerId: string
  sessionId: string
  fileName: string
  format: 'txt' | 'md' | 'json'
  mimeType: string
  contentSha256: string
  contentBytes: number
  status: 'succeeded'
  createdAt: string
  completedAt: string
}

export interface WorkerGeneratedArtifactsResponse {
  workerId: string
  items: Array<{
    artifact: OmdaWorkerGeneratedArtifact
    verification: { valid: boolean; contentSha256: string; contentBytes: number }
  }>
  maxRetainedArtifacts: number
}

export interface WorkerGeneratedArtifactExportResponse {
  artifact: OmdaWorkerGeneratedArtifact & { content: string }
  verification: { valid: boolean; contentSha256: string; contentBytes: number }
}

export function listOmdaWorkerGeneratedArtifacts(id: string): Promise<WorkerGeneratedArtifactsResponse> {
  return apiFetch<WorkerGeneratedArtifactsResponse>(workerPath(id) + '/generated-artifacts')
}

export function exportOmdaWorkerGeneratedArtifact(id: string, artifactId: string): Promise<WorkerGeneratedArtifactExportResponse> {
  return apiFetch<WorkerGeneratedArtifactExportResponse>(
    workerPath(id) + '/generated-artifacts/' + encodeURIComponent(artifactId) + '/export',
  )
}


export interface OmdaWorkerSitePreview {
  id: string
  workerId: string
  sessionId: string
  fileName: string
  title: string
  language: 'en' | 'ar'
  theme: 'slate' | 'indigo' | 'emerald'
  mimeType: string
  contentSha256: string
  contentBytes: number
  status: 'succeeded'
  createdAt: string
  completedAt: string
}

export interface WorkerSitePreviewsResponse {
  workerId: string
  items: Array<{
    preview: OmdaWorkerSitePreview
    verification: { valid: boolean; contentSha256: string; contentBytes: number }
  }>
  maxRetainedPreviews: number
}

export interface WorkerSitePreviewExportResponse {
  preview: OmdaWorkerSitePreview & { html: string }
  verification: { valid: boolean; contentSha256: string; contentBytes: number }
}

export function listOmdaWorkerSitePreviews(id: string): Promise<WorkerSitePreviewsResponse> {
  return apiFetch<WorkerSitePreviewsResponse>(workerPath(id) + '/site-previews')
}

export function exportOmdaWorkerSitePreview(id: string, previewId: string): Promise<WorkerSitePreviewExportResponse> {
  return apiFetch<WorkerSitePreviewExportResponse>(
    workerPath(id) + '/site-previews/' + encodeURIComponent(previewId) + '/export',
  )
}
