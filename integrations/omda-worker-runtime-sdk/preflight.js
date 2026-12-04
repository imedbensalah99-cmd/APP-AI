/**
 * Non-mutating startup probe for an OMDA worker.
 * Never returns identity payloads, tokens, URLs, or raw server messages.
 */
export async function runWorkerPreflight(client) {
  if (!client || typeof client.getIdentity !== 'function') {
    return { ok: false, checks: [{ name: 'client', status: 'fail', detail: 'invalid_client' }] };
  }

  try {
    const identity = await client.getIdentity();
    const validIdentity = identity && typeof identity.workerId === 'string' && identity.workerId.length > 0;
    return {
      ok: Boolean(validIdentity),
      checks: [
        { name: 'runtime_authentication', status: validIdentity ? 'pass' : 'fail',
          detail: validIdentity ? 'authenticated' : 'invalid_identity_response' },
      ],
    };
  } catch (error) {
    const status = Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599
      ? error.status : null;
    const code = typeof error?.code === 'string' && /^[a-z0-9_]{1,64}$/.test(error.code)
      ? error.code : 'connection_failed';
    return {
      ok: false,
      checks: [{ name: 'runtime_authentication', status: 'fail', detail: code, ...(status ? { httpStatus: status } : {}) }],
    };
  }
}
