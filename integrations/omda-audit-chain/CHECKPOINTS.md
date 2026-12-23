# External audit checkpoints

The hash chain detects edits to records while the chain remains intact. A separately retained checkpoint adds a way to detect truncation or a full rewrite that would otherwise produce a self-consistent shorter chain.

1. Run `verifyAuditChain(records)` from `index.mjs`.
2. Pass the successful result to `createAuditCheckpoint()`.
3. Store the returned three-field object outside the audit export (for example, in a separately controlled backup or operator-held release record).
4. On a later inspection, verify the complete chain and pass its verification result plus the retained checkpoint to `verifyAuditCheckpoint()`.

A valid result means the current chain is consistent with the anchor. `advanced: true` means more events were appended after the checkpoint.

**Trust boundary:** the checkpoint is not signed and does not authenticate its creator. Anyone able to replace both the chain and its external checkpoint can defeat this control. Protect the checkpoint independently; do not store it beside the only copy of the audit file. The helper performs no storage, network, signing, or key management.
