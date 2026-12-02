import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CircleAlert, Copy, Eye, FileDown, KeyRound, Link2, Plus, RefreshCw, ShieldCheck, ShieldX, Unlink, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import {
  assignOmdaWorkerToSession,
  createOmdaWorkerApproval,
  createOmdaWorker,
  exportOmdaWorkerExecution,
  exportOmdaWorkerGeneratedArtifact,
  exportOmdaWorkerSitePreview,
  listOmdaTaskSessions,
  listOmdaWorkerAssignments,
  listOmdaWorkerApprovals,
  listOmdaWorkerExecutions,
  listOmdaWorkerGeneratedArtifacts,
  listOmdaWorkerSitePreviews,
  listOmdaWorkers,
  revokeOmdaWorkerAssignment,
  revokeOmdaWorkerApproval,
  revokeOmdaWorkerCredential,
  rotateOmdaWorkerCredential,
  type OmdaWorker,
  type OmdaWorkerApprovalAction,
} from '@/lib/omda-workers'

type OneTimeSecret = { token: string; label: string; action: 'created' | 'rotated' }

function formatDate(value: string | null): string {
  if (!value) return 'Never'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString()
}

function StatusPill({ status }: { status: string }) {
  const tone = status === 'active' || status === 'running' || status === 'succeeded'
    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : status === 'revoked' || status === 'failed' || status === 'cancelled'
      ? 'border-destructive/30 bg-destructive/10 text-destructive'
      : 'border-border bg-muted text-muted-foreground'
  return <span className={'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ' + tone}>{status}</span>
}

export default function WorkerConsolePage() {
  const queryClient = useQueryClient()
  const [label, setLabel] = useState('')
  const [selectedWorkerId, setSelectedWorkerId] = useState('')
  const [selectedSessionId, setSelectedSessionId] = useState('')
  const [approvalSessionId, setApprovalSessionId] = useState('')
  const [approvalAction, setApprovalAction] = useState<OmdaWorkerApprovalAction>('task.prepare')
  const [oneTimeSecret, setOneTimeSecret] = useState<OneTimeSecret | null>(null)
  const [actionError, setActionError] = useState('')
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [downloadBusyId, setDownloadBusyId] = useState('')
  const [generatedDownloadBusyId, setGeneratedDownloadBusyId] = useState('')
  const [sitePreviewBusyId, setSitePreviewBusyId] = useState('')
  const [previewDocument, setPreviewDocument] = useState<{ id: string; title: string; html: string } | null>(null)

  const workersQuery = useQuery({
    queryKey: ['omda-workers'],
    queryFn: listOmdaWorkers,
  })
  const sessionsQuery = useQuery({
    queryKey: ['omda-task-sessions', 'worker-console'],
    queryFn: listOmdaTaskSessions,
  })
  const assignmentsQuery = useQuery({
    queryKey: ['omda-worker-assignments', selectedWorkerId],
    queryFn: () => listOmdaWorkerAssignments(selectedWorkerId),
    enabled: Boolean(selectedWorkerId),
  })
  const approvalsQuery = useQuery({
    queryKey: ['omda-worker-approvals', selectedWorkerId],
    queryFn: () => listOmdaWorkerApprovals(selectedWorkerId),
    enabled: Boolean(selectedWorkerId),
  })
  const executionsQuery = useQuery({
    queryKey: ['omda-worker-executions', selectedWorkerId],
    queryFn: () => listOmdaWorkerExecutions(selectedWorkerId),
    enabled: Boolean(selectedWorkerId),
  })
  const generatedArtifactsQuery = useQuery({
    queryKey: ['omda-worker-generated-artifacts', selectedWorkerId],
    queryFn: () => listOmdaWorkerGeneratedArtifacts(selectedWorkerId),
    enabled: Boolean(selectedWorkerId),
  })
  const sitePreviewsQuery = useQuery({
    queryKey: ['omda-worker-site-previews', selectedWorkerId],
    queryFn: () => listOmdaWorkerSitePreviews(selectedWorkerId),
    enabled: Boolean(selectedWorkerId),
  })

  const workers = workersQuery.data?.items ?? []
  const selectedEntry = workers.find(entry => entry.worker.id === selectedWorkerId)
  const selectedWorker = selectedEntry?.worker
  const assignments = assignmentsQuery.data?.items ?? []
  const approvals = approvalsQuery.data?.items ?? []
  const activeApprovals = approvals.filter(item => item.approval.status === 'approved' && !item.approval.expired)
  const activeAssignments = useMemo(
    () => assignments.filter(item => item.assignment.status === 'active'),
    [assignments],
  )
  const assignedSessionIds = useMemo(
    () => new Set(activeAssignments.map(item => item.assignment.sessionId)),
    [activeAssignments],
  )
  const runningSessions = (sessionsQuery.data?.items ?? []).filter(session => session.status === 'running')
  const activeWorkers = workers.filter(entry => entry.worker.status === 'active').length

  useEffect(() => {
    if (!selectedWorkerId && workers.length > 0) setSelectedWorkerId(workers[0]!.worker.id)
    if (selectedWorkerId && !workers.some(entry => entry.worker.id === selectedWorkerId)) {
      setSelectedWorkerId(workers[0]?.worker.id ?? '')
    }
  }, [workers, selectedWorkerId])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['omda-workers'] })
    void queryClient.invalidateQueries({ queryKey: ['omda-task-sessions', 'worker-console'] })
    if (selectedWorkerId) {
      void queryClient.invalidateQueries({ queryKey: ['omda-worker-assignments', selectedWorkerId] })
      void queryClient.invalidateQueries({ queryKey: ['omda-worker-approvals', selectedWorkerId] })
      void queryClient.invalidateQueries({ queryKey: ['omda-worker-executions', selectedWorkerId] })
      void queryClient.invalidateQueries({ queryKey: ['omda-worker-generated-artifacts', selectedWorkerId] })
      void queryClient.invalidateQueries({ queryKey: ['omda-worker-site-previews', selectedWorkerId] })
    }
  }

  const createMutation = useMutation({
    mutationFn: createOmdaWorker,
    onSuccess: result => {
      setOneTimeSecret({ token: result.workerToken, label: result.worker.label, action: 'created' })
      setCopyState('idle')
      setLabel('')
      setSelectedWorkerId(result.worker.id)
      setActionError('')
      void queryClient.invalidateQueries({ queryKey: ['omda-workers'] })
    },
    onError: error => setActionError(error instanceof Error ? error.message : 'Unable to create worker'),
  })

  const rotateMutation = useMutation({
    mutationFn: ({ worker }: { worker: OmdaWorker }) => rotateOmdaWorkerCredential(worker.id, worker.revision),
    onSuccess: result => {
      setOneTimeSecret({ token: result.workerToken, label: result.worker.label, action: 'rotated' })
      setCopyState('idle')
      setActionError('')
      void queryClient.invalidateQueries({ queryKey: ['omda-workers'] })
    },
    onError: error => setActionError(error instanceof Error ? error.message : 'Unable to rotate credential'),
  })

  const revokeMutation = useMutation({
    mutationFn: ({ worker }: { worker: OmdaWorker }) => revokeOmdaWorkerCredential(worker.id, worker.revision),
    onSuccess: () => {
      setActionError('')
      void queryClient.invalidateQueries({ queryKey: ['omda-workers'] })
      if (selectedWorkerId) void queryClient.invalidateQueries({ queryKey: ['omda-worker-assignments', selectedWorkerId] })
    },
    onError: error => setActionError(error instanceof Error ? error.message : 'Unable to revoke worker'),
  })

  const assignMutation = useMutation({
    mutationFn: ({ workerId, sessionId }: { workerId: string; sessionId: string }) =>
      assignOmdaWorkerToSession(workerId, sessionId),
    onSuccess: () => {
      setSelectedSessionId('')
      setActionError('')
      void queryClient.invalidateQueries({ queryKey: ['omda-worker-assignments', selectedWorkerId] })
    },
    onError: error => setActionError(error instanceof Error ? error.message : 'Unable to assign session'),
  })

  const revokeAssignmentMutation = useMutation({
    mutationFn: ({ workerId, sessionId, revision }: { workerId: string; sessionId: string; revision: number }) =>
      revokeOmdaWorkerAssignment(workerId, sessionId, revision),
    onSuccess: () => {
      setActionError('')
      void queryClient.invalidateQueries({ queryKey: ['omda-worker-assignments', selectedWorkerId] })
    },
    onError: error => setActionError(error instanceof Error ? error.message : 'Unable to revoke assignment'),
  })



  const createApprovalMutation = useMutation({
    mutationFn: ({ workerId, sessionId, action }: { workerId: string; sessionId: string; action: OmdaWorkerApprovalAction }) =>
      createOmdaWorkerApproval(workerId, { sessionId, action, ttlSeconds: 120 }),
    onSuccess: () => {
      setApprovalSessionId('')
      setActionError('')
      void queryClient.invalidateQueries({ queryKey: ['omda-worker-approvals', selectedWorkerId] })
    },
    onError: error => setActionError(error instanceof Error ? error.message : 'Unable to create approval'),
  })

  const revokeApprovalMutation = useMutation({
    mutationFn: ({ workerId, approvalId, revision }: { workerId: string; approvalId: string; revision: number }) =>
      revokeOmdaWorkerApproval(workerId, approvalId, revision),
    onSuccess: () => {
      setActionError('')
      void queryClient.invalidateQueries({ queryKey: ['omda-worker-approvals', selectedWorkerId] })
    },
    onError: error => setActionError(error instanceof Error ? error.message : 'Unable to revoke approval'),
  })

  const busy = createMutation.isPending || rotateMutation.isPending || revokeMutation.isPending
    || assignMutation.isPending || revokeAssignmentMutation.isPending
    || createApprovalMutation.isPending || revokeApprovalMutation.isPending

  async function copySecret() {
    if (!oneTimeSecret) return
    try {
      await navigator.clipboard.writeText(oneTimeSecret.token)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  async function downloadExecution(executionId: string) {
    if (!selectedWorkerId) return
    setDownloadBusyId(executionId)
    setActionError('')
    try {
      const result = await exportOmdaWorkerExecution(selectedWorkerId, executionId)
      if (!result.verification.valid) throw new Error('Task preparation artifact failed integrity verification')
      const blob = new Blob([JSON.stringify(result.artifact, null, 2)], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'omda-task-preparation-' + executionId + '.json'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to download task preparation artifact')
    } finally {
      setDownloadBusyId('')
    }
  }

  async function downloadGeneratedArtifact(artifactId: string) {
    if (!selectedWorkerId) return
    setGeneratedDownloadBusyId(artifactId)
    setActionError('')
    try {
      const result = await exportOmdaWorkerGeneratedArtifact(selectedWorkerId, artifactId)
      if (!result.verification.valid) throw new Error('Generated file failed integrity verification')
      const blob = new Blob([result.artifact.content], { type: result.artifact.mimeType })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = result.artifact.fileName
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to download generated file')
    } finally {
      setGeneratedDownloadBusyId('')
    }
  }

  async function openSitePreview(previewId: string) {
    if (!selectedWorkerId) return
    setSitePreviewBusyId(previewId)
    setActionError('')
    try {
      const result = await exportOmdaWorkerSitePreview(selectedWorkerId, previewId)
      if (!result.verification.valid) throw new Error('Site preview failed integrity verification')
      setPreviewDocument({ id: previewId, title: result.preview.title, html: result.preview.html })
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to open site preview')
    } finally {
      setSitePreviewBusyId('')
    }
  }

  async function downloadSitePreview(previewId: string) {
    if (!selectedWorkerId) return
    setSitePreviewBusyId(previewId)
    setActionError('')
    try {
      const result = await exportOmdaWorkerSitePreview(selectedWorkerId, previewId)
      if (!result.verification.valid) throw new Error('Site preview failed integrity verification')
      const blob = new Blob([result.preview.html], { type: 'text/html;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = result.preview.fileName
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to download site preview')
    } finally {
      setSitePreviewBusyId('')
    }
  }

  function confirmRevoke(worker: OmdaWorker) {
    if (window.confirm('Revoke ' + worker.label + '? Its credential will stop authenticating immediately.')) {
      revokeMutation.mutate({ worker })
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Worker Console"
        description="إدارة هويات الوكلاء وتخصيص جلسات المهام — دون تشغيل تلقائي."
        actions={
          <Button variant="outline" size="sm" onClick={refresh} disabled={busy}>
            <RefreshCw className="size-4" /> Refresh
          </Button>
        }
      />

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Registered workers</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{workers.length}</p>
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Active credentials</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{activeWorkers}</p>
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Running sessions available</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{runningSessions.length}</p>
        </div>
      </section>

      {actionError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {oneTimeSecret && (
        <section aria-live="polite" className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold">{oneTimeSecret.action === 'created' ? 'Worker credential created' : 'Worker credential rotated'}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Save this token now. It is shown once and is never stored by this page.
              </p>
            </div>
            <Button variant="ghost" size="icon" aria-label="Hide one-time credential" onClick={() => setOneTimeSecret(null)}>
              <X className="size-4" />
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">{oneTimeSecret.label}</p>
          <code className="mt-2 block select-all break-all rounded-xl bg-background p-3 text-xs">{oneTimeSecret.token}</code>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={copySecret}>
              <Copy className="size-4" /> Copy credential
            </Button>
            {copyState === 'copied' && <span className="text-xs text-emerald-700 dark:text-emerald-300">Copied to clipboard</span>}
            {copyState === 'failed' && <span className="text-xs text-amber-700 dark:text-amber-300">Clipboard unavailable — select and copy the token manually</span>}
            <Button size="sm" variant="outline" onClick={() => setOneTimeSecret(null)}>I saved it</Button>
          </div>
        </section>
      )}

      <section className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="space-y-4">
          <div className="rounded-2xl border bg-card p-4">
            <h2 className="font-semibold">Register a worker</h2>
            <p className="mt-1 text-xs text-muted-foreground">Creates a separate credential. The token is returned once only.</p>
            <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={event => {
              event.preventDefault()
              if (label.trim()) createMutation.mutate(label.trim())
            }}>
              <input
                aria-label="Worker label"
                className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={label}
                onChange={event => setLabel(event.target.value)}
                placeholder="e.g. research-worker"
                maxLength={80}
                required
              />
              <Button type="submit" disabled={!label.trim() || busy}>
                <Plus className="size-4" /> Create
              </Button>
            </form>
            <p className="mt-2 text-[11px] text-muted-foreground">Maximum 10 active workers per account.</p>
          </div>

          <div className="rounded-2xl border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Worker registry</h2>
              <span className="text-xs text-muted-foreground">{workers.length} / 50 retained</span>
            </div>
            {workersQuery.isLoading ? (
              <p className="py-6 text-sm text-muted-foreground">Loading workers…</p>
            ) : workersQuery.isError ? (
              <p role="alert" className="py-4 text-sm text-destructive">
                {workersQuery.error instanceof Error ? workersQuery.error.message : 'Unable to load workers'}
              </p>
            ) : workers.length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">No workers registered yet.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {workers.map(entry => {
                  const worker = entry.worker
                  const selected = worker.id === selectedWorkerId
                  return (
                    <button
                      key={worker.id}
                      type="button"
                      onClick={() => { setSelectedWorkerId(worker.id); setSelectedSessionId(''); setApprovalSessionId('') }}
                      aria-pressed={selected}
                      className={'w-full rounded-xl border p-3 text-left transition-colors ' + (selected ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50')}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{worker.label}</span>
                          <span className="mt-1 block truncate font-mono text-[10px] text-muted-foreground">{worker.workerId}</span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <StatusPill status={worker.status} />
                          {entry.verification.valid
                            ? <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-300"><ShieldCheck className="size-3" /> Ledger valid</span>
                            : <span className="inline-flex items-center gap-1 text-[10px] text-destructive"><ShieldX className="size-3" /> Ledger invalid</span>}
                        </span>
                      </span>
                      <span className="mt-2 block text-[10px] text-muted-foreground">Last seen: {formatDate(worker.lastSeenAt)}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-semibold">Worker access</h2>
                <p className="mt-1 text-xs text-muted-foreground">Rotate or revoke credentials for the selected worker.</p>
              </div>
              {selectedWorker && <StatusPill status={selectedWorker.status} />}
            </div>
            {!selectedWorker ? (
              <p className="py-6 text-sm text-muted-foreground">Select a worker to manage its access.</p>
            ) : (
              <>
                <p className="mt-3 break-all font-mono text-xs text-muted-foreground">{selectedWorker.workerId}</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-xl bg-muted/50 p-3">
                    <p className="text-[11px] text-muted-foreground">Credential revision</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">{selectedWorker.revision}</p>
                  </div>
                  <div className="rounded-xl bg-muted/50 p-3">
                    <p className="text-[11px] text-muted-foreground">Active assignments</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">{activeAssignments.length}</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={selectedWorker.status !== 'active' || busy} onClick={() => rotateMutation.mutate({ worker: selectedWorker })}>
                    <KeyRound className="size-4" /> Rotate credential
                  </Button>
                  <Button size="sm" variant="destructive" disabled={selectedWorker.status !== 'active' || busy} onClick={() => confirmRevoke(selectedWorker)}>
                    <ShieldX className="size-4" /> Revoke worker
                  </Button>
                </div>
              </>
            )}
          </div>

          <div className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">Task assignments</h2>
                <p className="mt-1 text-xs text-muted-foreground">Only running sessions can be assigned from this console.</p>
              </div>
              <span className="text-xs text-muted-foreground">{activeAssignments.length} active</span>
            </div>
            {!selectedWorker ? (
              <p className="py-5 text-sm text-muted-foreground">Select a worker first.</p>
            ) : (
              <>
                <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={event => {
                  event.preventDefault()
                  if (selectedSessionId && selectedWorker.status === 'active') {
                    assignMutation.mutate({ workerId: selectedWorker.id, sessionId: selectedSessionId })
                  }
                }}>
                  <select
                    aria-label="Running task session"
                    className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm"
                    value={selectedSessionId}
                    onChange={event => setSelectedSessionId(event.target.value)}
                  >
                    <option value="">Choose a running task…</option>
                    {runningSessions.filter(session => !assignedSessionIds.has(session.id)).map(session => (
                      <option key={session.id} value={session.id}>{session.label}</option>
                    ))}
                  </select>
                  <Button type="submit" size="sm" disabled={!selectedSessionId || selectedWorker.status !== 'active' || busy}>
                    <Link2 className="size-4" /> Assign
                  </Button>
                </form>
                {sessionsQuery.isError && <p role="alert" className="mt-2 text-xs text-destructive">Unable to load task sessions.</p>}
                {runningSessions.length === 0 && <p className="mt-2 text-xs text-muted-foreground">No running sessions are available. Start a task session before assigning a worker.</p>}
                {assignmentsQuery.isLoading ? (
                  <p className="py-5 text-sm text-muted-foreground">Loading assignments…</p>
                ) : assignmentsQuery.isError ? (
                  <p role="alert" className="py-4 text-sm text-destructive">Unable to load assignments.</p>
                ) : assignments.length === 0 ? (
                  <p className="py-5 text-sm text-muted-foreground">No assignment history for this worker.</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {assignments.map(item => {
                      const assignment = item.assignment
                      const session = sessionsQuery.data?.items.find(entry => entry.id === assignment.sessionId)
                      return (
                        <div key={assignment.id} className="rounded-xl border p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{session?.label ?? assignment.sessionId}</p>
                              <p className="mt-1 font-mono text-[10px] text-muted-foreground">{assignment.sessionId}</p>
                            </div>
                            <StatusPill status={assignment.status} />
                          </div>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                              {item.verification.valid ? <CheckCircle2 className="size-3 text-emerald-600" /> : <CircleAlert className="size-3 text-destructive" />}
                              {item.verification.valid ? 'Audit valid' : 'Audit invalid'}
                            </span>
                            {assignment.status === 'active' && (
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={busy}
                                onClick={() => revokeAssignmentMutation.mutate({
                                  workerId: selectedWorker.id,
                                  sessionId: assignment.sessionId,
                                  revision: assignment.revision,
                                })}
                              >
                                <Unlink className="size-3" /> Revoke assignment
                              </Button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </section>


      <section className="rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">Human approval gateway</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Grant one short-lived approval for one assigned running session and one internal-only action.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">{activeApprovals.length} active / {approvals.length} retained</span>
        </div>
        {!selectedWorker ? (
          <p className="py-5 text-sm text-muted-foreground">Select a worker first.</p>
        ) : (
          <>
            <form className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" onSubmit={event => {
              event.preventDefault()
              if (approvalSessionId && assignedSessionIds.has(approvalSessionId) && selectedWorker.status === 'active') {
                createApprovalMutation.mutate({ workerId: selectedWorker.id, sessionId: approvalSessionId, action: approvalAction })
              }
            }}>
              <select
                aria-label="Approval task session"
                className="h-9 min-w-0 rounded-lg border bg-background px-3 text-sm"
                value={approvalSessionId}
                onChange={event => setApprovalSessionId(event.target.value)}
              >
                <option value="">Choose an assigned running task…</option>
                {runningSessions.filter(session => assignedSessionIds.has(session.id)).map(session => (
                  <option key={session.id} value={session.id}>{session.label}</option>
                ))}
              </select>
              <select
                aria-label="Approved action"
                className="h-9 min-w-0 rounded-lg border bg-background px-3 text-sm"
                value={approvalAction}
                onChange={event => setApprovalAction(event.target.value as OmdaWorkerApprovalAction)}
              >
                <option value="task.prepare">Prepare task</option>
                <option value="artifact.generate">Generate artifact</option>
                <option value="website.preview">Build website preview</option>
                <option value="job.draft">Draft job application</option>
                <option value="email.draft">Draft email</option>
              </select>
              <Button type="submit" size="sm" disabled={!approvalSessionId || !assignedSessionIds.has(approvalSessionId) || selectedWorker.status !== 'active' || busy}>
                <ShieldCheck className="size-4" /> Approve once
              </Button>
            </form>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Approval expires after 120 seconds and can be consumed once by the assigned worker while it owns a live lease.
            </p>
            {approvalsQuery.isLoading ? (
              <p className="py-5 text-sm text-muted-foreground">Loading approvals…</p>
            ) : approvalsQuery.isError ? (
              <p role="alert" className="py-4 text-sm text-destructive">Unable to load approvals.</p>
            ) : approvals.length === 0 ? (
              <p className="py-5 text-sm text-muted-foreground">No approval history for this worker.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {approvals.map(item => {
                  const approval = item.approval
                  const session = sessionsQuery.data?.items.find(entry => entry.id === approval.sessionId)
                  const status = approval.expired ? 'expired' : approval.status
                  return (
                    <div key={approval.id} className="rounded-xl border p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{approval.action}</p>
                          <p className="mt-1 truncate text-xs text-muted-foreground">{session?.label ?? approval.sessionId}</p>
                          <p className="mt-1 text-[10px] text-muted-foreground">Expires: {formatDate(approval.expiresAt)}</p>
                        </div>
                        <StatusPill status={status} />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                          {item.verification.valid
                            ? <CheckCircle2 className="size-3 text-emerald-600" />
                            : <CircleAlert className="size-3 text-destructive" />}
                          {item.verification.valid ? 'Audit valid' : 'Audit invalid'}
                        </span>
                        {approval.status === 'approved' && !approval.expired && (
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={busy}
                            onClick={() => revokeApprovalMutation.mutate({
                              workerId: selectedWorker.id,
                              approvalId: approval.id,
                              revision: approval.revision,
                            })}
                          >
                            <Unlink className="size-3" /> Revoke approval
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </section>

      <section className="rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">Task preparation artifacts</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Locally generated, integrity-checked JSON packets. They do not start the task or cause external side effects.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {executionsQuery.data?.items.length ?? 0} recent / {executionsQuery.data?.maxRetainedExecutions ?? 200} retained limit
          </span>
        </div>
        {!selectedWorker ? (
          <p className="py-5 text-sm text-muted-foreground">Select a worker first.</p>
        ) : executionsQuery.isLoading ? (
          <p className="py-5 text-sm text-muted-foreground">Loading task preparation artifacts…</p>
        ) : executionsQuery.isError ? (
          <p role="alert" className="py-4 text-sm text-destructive">Unable to load task preparation artifacts.</p>
        ) : (executionsQuery.data?.items.length ?? 0) === 0 ? (
          <p className="py-5 text-sm text-muted-foreground">No task preparation artifacts have been created by this worker.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {executionsQuery.data!.items.map(item => {
              const execution = item.execution
              return (
                <div key={execution.id} className="rounded-xl border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">Task preparation · {execution.sessionId}</p>
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        SHA-256: {execution.artifactSha256}
                      </p>
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        {execution.artifactBytes} bytes · {formatDate(execution.completedAt)}
                      </p>
                    </div>
                    <StatusPill status={item.verification.valid ? execution.status : 'invalid'} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                      {item.verification.valid
                        ? <CheckCircle2 className="size-3 text-emerald-600" />
                        : <CircleAlert className="size-3 text-destructive" />}
                      {item.verification.valid ? 'Artifact integrity valid' : 'Artifact integrity invalid'}
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!item.verification.valid || downloadBusyId === execution.id}
                      onClick={() => void downloadExecution(execution.id)}
                    >
                      <FileDown className="size-3" />
                      {downloadBusyId === execution.id ? 'Preparing…' : 'Download JSON'}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">Generated files</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Approved local TXT, Markdown and JSON files. Downloads are integrity-checked; HTML, scripts and binary files are not accepted.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {generatedArtifactsQuery.data?.items.length ?? 0} recent / {generatedArtifactsQuery.data?.maxRetainedArtifacts ?? 200} retained limit
          </span>
        </div>
        {!selectedWorker ? (
          <p className="py-5 text-sm text-muted-foreground">Select a worker first.</p>
        ) : generatedArtifactsQuery.isLoading ? (
          <p className="py-5 text-sm text-muted-foreground">Loading generated files…</p>
        ) : generatedArtifactsQuery.isError ? (
          <p role="alert" className="py-4 text-sm text-destructive">Unable to load generated files.</p>
        ) : (generatedArtifactsQuery.data?.items.length ?? 0) === 0 ? (
          <p className="py-5 text-sm text-muted-foreground">No generated files have been created by this worker.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {generatedArtifactsQuery.data!.items.map(item => {
              const artifact = item.artifact
              return (
                <div key={artifact.id} className="rounded-xl border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-all text-sm font-medium">{artifact.fileName}</p>
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        {artifact.format.toUpperCase()} · {artifact.contentBytes} bytes · {formatDate(artifact.createdAt)}
                      </p>
                      <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">SHA-256: {artifact.contentSha256}</p>
                    </div>
                    <StatusPill status={item.verification.valid ? artifact.status : 'invalid'} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                      {item.verification.valid
                        ? <CheckCircle2 className="size-3 text-emerald-600" />
                        : <CircleAlert className="size-3 text-destructive" />}
                      {item.verification.valid ? 'File integrity valid' : 'File integrity invalid'}
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!item.verification.valid || generatedDownloadBusyId === artifact.id}
                      onClick={() => void downloadGeneratedArtifact(artifact.id)}
                    >
                      <FileDown className="size-3" />
                      {generatedDownloadBusyId === artifact.id ? 'Preparing…' : 'Download file'}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">Static website previews</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Approval-gated, locally rendered HTML. Preview frames are sandboxed; scripts, forms and external requests are excluded.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {sitePreviewsQuery.data?.items.length ?? 0} recent / {sitePreviewsQuery.data?.maxRetainedPreviews ?? 40} retained limit
          </span>
        </div>
        {previewDocument && (
          <div className="mt-3 rounded-xl border p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="truncate text-sm font-medium">{previewDocument.title}</p>
              <Button size="xs" variant="outline" onClick={() => setPreviewDocument(null)}>
                <X className="size-3" /> Close preview
              </Button>
            </div>
            <iframe
              title={'Static preview: ' + previewDocument.title}
              srcDoc={previewDocument.html}
              sandbox=""
              referrerPolicy="no-referrer"
              className="h-[520px] w-full rounded-lg border bg-white"
            />
          </div>
        )}
        {!selectedWorker ? (
          <p className="py-5 text-sm text-muted-foreground">Select a worker first.</p>
        ) : sitePreviewsQuery.isLoading ? (
          <p className="py-5 text-sm text-muted-foreground">Loading static previews…</p>
        ) : sitePreviewsQuery.isError ? (
          <p role="alert" className="py-4 text-sm text-destructive">Unable to load static site previews.</p>
        ) : (sitePreviewsQuery.data?.items.length ?? 0) === 0 ? (
          <p className="py-5 text-sm text-muted-foreground">No static website previews have been generated by this worker.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {sitePreviewsQuery.data!.items.map(item => {
              const preview = item.preview
              return (
                <div key={preview.id} className="rounded-xl border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-all text-sm font-medium">{preview.title}</p>
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        {preview.language.toUpperCase()} · {preview.theme} · {preview.contentBytes} bytes · {formatDate(preview.createdAt)}
                      </p>
                      <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">SHA-256: {preview.contentSha256}</p>
                    </div>
                    <StatusPill status={item.verification.valid ? preview.status : 'invalid'} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                      {item.verification.valid
                        ? <CheckCircle2 className="size-3 text-emerald-600" />
                        : <CircleAlert className="size-3 text-destructive" />}
                      {item.verification.valid ? 'Preview integrity valid' : 'Preview integrity invalid'}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={!item.verification.valid || sitePreviewBusyId === preview.id}
                        onClick={() => void openSitePreview(preview.id)}
                      >
                        <Eye className="size-3" /> {sitePreviewBusyId === preview.id ? 'Loading…' : 'Preview'}
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={!item.verification.valid || sitePreviewBusyId === preview.id}
                        onClick={() => void downloadSitePreview(preview.id)}
                      >
                        <FileDown className="size-3" /> Download HTML
                      </Button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-sky-500/30 bg-sky-500/5 p-4">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-sky-700 dark:text-sky-300" />
          <div>
            <h2 className="text-sm font-semibold">Safety boundary</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              This console manages credentials, task assignments and one-time approvals. The local artifact handler can create bounded TXT, Markdown or JSON downloads, and the website.preview handler can create static HTML from a strict text-only site definition after a separate approval. Preview frames are sandboxed and do not execute scripts or make external requests; neither handler launches agents, executes shell commands, calls model providers, publishes content, sends email, or submits applications. Worker credentials are never saved in browser storage.
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}
