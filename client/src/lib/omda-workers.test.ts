import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from './api'
import {
  assignOmdaWorkerToSession,
  createOmdaWorkerApproval,
  listOmdaWorkerApprovals,
  revokeOmdaWorkerApproval,
  createOmdaWorker,
  listOmdaTaskSessions,
  listOmdaWorkerAssignments,
  listOmdaWorkers,
  revokeOmdaWorkerAssignment,
  revokeOmdaWorkerCredential,
  rotateOmdaWorkerCredential,
} from './omda-workers'

vi.mock('./api', () => ({ apiFetch: vi.fn() }))

const mockedApiFetch = vi.mocked(apiFetch)

describe('OMDA worker console API client', () => {
  beforeEach(() => vi.clearAllMocks())

  it('loads worker registry and task sessions through dashboard-authenticated APIs', async () => {
    mockedApiFetch.mockResolvedValueOnce({ items: [], maxActiveWorkers: 10 })
    await listOmdaWorkers()
    expect(mockedApiFetch).toHaveBeenCalledWith('/api/omda/workers')

    mockedApiFetch.mockResolvedValueOnce({ items: [], page: 1, pageSize: 100, total: 0 })
    await listOmdaTaskSessions()
    expect(mockedApiFetch).toHaveBeenLastCalledWith('/api/omda/task-sessions?page=1&pageSize=100')
  })

  it('creates a worker without persisting its one-time credential', async () => {
    mockedApiFetch.mockResolvedValueOnce({ workerToken: 'one-time-secret' })
    await createOmdaWorker('research-worker')
    expect(mockedApiFetch).toHaveBeenCalledWith('/api/omda/workers', {
      method: 'POST',
      body: JSON.stringify({ label: 'research-worker' }),
    })
  })

  it('encodes worker IDs and sends revision checks for credential changes', async () => {
    mockedApiFetch.mockResolvedValueOnce({})
    await rotateOmdaWorkerCredential('worker/with slash', 4)
    expect(mockedApiFetch).toHaveBeenCalledWith('/api/omda/workers/worker%2Fwith%20slash/rotate', {
      method: 'POST',
      body: JSON.stringify({ expectedRevision: 4 }),
    })

    mockedApiFetch.mockResolvedValueOnce({})
    await revokeOmdaWorkerCredential('worker-id', 5)
    expect(mockedApiFetch).toHaveBeenLastCalledWith('/api/omda/workers/worker-id/revoke', {
      method: 'POST',
      body: JSON.stringify({ expectedRevision: 5 }),
    })
  })

  it('lists, grants and revokes only the selected worker assignment', async () => {
    mockedApiFetch.mockResolvedValueOnce({ items: [] })
    await listOmdaWorkerAssignments('worker-id')
    expect(mockedApiFetch).toHaveBeenCalledWith('/api/omda/workers/worker-id/assignments')

    mockedApiFetch.mockResolvedValueOnce({})
    await assignOmdaWorkerToSession('worker-id', 'session-id')
    expect(mockedApiFetch).toHaveBeenCalledWith('/api/omda/workers/worker-id/assignments', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 'session-id' }),
    })

    mockedApiFetch.mockResolvedValueOnce({})
    await revokeOmdaWorkerAssignment('worker-id', 'session/id', 2)
    expect(mockedApiFetch).toHaveBeenLastCalledWith('/api/omda/workers/worker-id/assignments/session%2Fid/revoke', {
      method: 'POST',
      body: JSON.stringify({ expectedRevision: 2 }),
    })
  })

  it('lists, grants and revision-revokes one-time approvals for the selected worker', async () => {
    mockedApiFetch.mockResolvedValueOnce({ items: [], maxActiveApprovals: 10 })
    await listOmdaWorkerApprovals('worker-id')
    expect(mockedApiFetch).toHaveBeenCalledWith('/api/omda/workers/worker-id/approvals')

    mockedApiFetch.mockResolvedValueOnce({ created: true })
    await createOmdaWorkerApproval('worker-id', {
      sessionId: 'session-id',
      action: 'artifact.generate',
      ttlSeconds: 90,
    })
    expect(mockedApiFetch).toHaveBeenLastCalledWith('/api/omda/workers/worker-id/approvals', {
      method: 'POST',
      body: JSON.stringify({ sessionId: 'session-id', action: 'artifact.generate', ttlSeconds: 90 }),
    })

    mockedApiFetch.mockResolvedValueOnce({})
    await revokeOmdaWorkerApproval('worker-id', 'approval/id', 1)
    expect(mockedApiFetch).toHaveBeenLastCalledWith('/api/omda/workers/worker-id/approvals/approval%2Fid/revoke', {
      method: 'POST',
      body: JSON.stringify({ expectedRevision: 1 }),
    })
  })
})
