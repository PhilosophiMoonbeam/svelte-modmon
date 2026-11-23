# Module workflows

Start with one deployable and direct in-process calls. Name the invariant before choosing how to coordinate writes: what must be true at commit, what can become true later, and what may never happen?

| Requirement | Default |
| --- | --- |
| One capability owns the operation, or needs a simple one-way dependency | Call a named export from the owning module's public facade. Let that module own its transaction. |
| A use case spans capabilities and owns their sequencing or failure policy | Put a server-only orchestrator in `src/server`. Import named operations from each module's `index.server.ts` through explicit facade mappings. Keep business rules in the owning modules. |
| Several local writes must become visible together or not at all | Use one explicit transaction on the same database. The orchestrator owns the boundary; each facade uses that transaction for its own writes. |
| A secondary effect can fail independently | Run it after commit. If loss is acceptable, document it as best effort. If the intent must survive a crash, record durable work in the transaction and process it separately. |

`src/routes` adapts delivery to these calls. Do not use loopback HTTP, import a `*.remote.ts` delivery surface for server-to-server composition, join another module's private tables as routine coordination, or introduce cyclic dependencies. Compose public query results or use an explicitly owned read model for cross-module reads. A module does not import its orchestrator.

## Projects + Audit: one atomic write

**Invariant:** Each committed project creation has its matching creation audit record. An audit record must not claim creation if the project write rolled back.

1. The route passes validated input and explicit actor and tenant identifiers from the authenticated context to the orchestrator. Neither facade reads request globals or takes a request object.
2. The orchestrator opens one transaction using shared server infrastructure. It calls Projects' named `createProject` operation with that transaction and the explicit context. Projects enforces its rules and writes through its private repository. It returns a project ID, not a database row or repository.
3. The orchestrator calls Audit's named `recordProjectCreated` operation with the same transaction, actor, tenant and project ID. Audit writes through its own private repository. The transaction handle is scoped to this operation, not stored globally or accepted as a way to reach another module's tables.
4. The orchestrator returns success only after commit. Either failure aborts the whole transaction. Neither facade opens an independent transaction on this path. Network calls and unrelated effects stay outside the transaction.

**Failure case:** Projects commits first and Audit fails or the process exits before the second write. A project now exists without its required audit record. An after-commit event cannot restore the original atomic invariant. **Check:** Force Audit to fail after Projects writes; read from a new transaction and assert neither row exists. On success, verify both rows and matching tenant and project IDs.

**Unknown commit:** A lost commit acknowledgment or response does not mean rollback. For retryable commands, choose a stable key before the first attempt and scope it to tenant, caller and operation. Claim it under a database uniqueness constraint before mutating; commit the key, input fingerprint and result with the project, audit and any outbox intent. Retry against the same authoritative database with the same key: a committed attempt returns the stored result without repeating the writes; a rolled-back attempt leaves no claim. Reject reuse with different input. Retain the key through the supported retry window. **Check:** Drop the response after commit and retry the same key; assert the same project ID, one audit record and, if used, one outbox intent. Retry with different input and assert rejection without additional writes.

## Events and durable work

A **domain event** describes a fact in the owning module's vocabulary. The module may react to it locally inside its transaction. An **integration event** is a producer-owned public contract for other modules or services; it describes a committed fact. Map selected domain events to explicit integration contracts rather than exposing private objects, rows or request state. Specify event type and schema version, producer, stable event ID, occurrence time, relevant subject and tenant IDs, and the minimum payload. Define compatibility and any required ordering (for example, per project with a sequence); do not assume global ordering or expose secrets.

Use a facade call when the caller needs a result, controls sequencing or requires the callee's write at commit. Use an integration event when independent consumers need to react to a committed fact. If one named handler must do work later, record a durable command instead of inventing a fact. If a durable source already supports recovery, reconcile from it (for example, rebuild an index from Projects) rather than adding an event.

No outbox is needed for synchronous calls, writes already covered by one transaction, or effects whose loss is acceptable. An awaited after-commit hook is not durable: a crash between commit and the hook loses the effect. Publishing before commit can announce a rolled-back change. Do not use detached request tasks, timers, or in-memory queues as a durability mechanism.

Use a **transactional outbox** when committed state must lead to durable asynchronous work (for example, publishing `project.created` to an external index). Keep the dispatcher in the same deployable by default.

1. Write the business state and the outbox intent in the same transaction. Store the immutable event and its stable ID once. Rollback removes both. The worker only sees committed intent.
2. In a short transaction, atomically claim due work or reclaim an expired lease if budget remains. Increment the attempt count and persist a lease deadline and a fresh claim token. Commit the claim before sending; do not hold a transaction open across I/O. Only the worker with the current unexpired claim can update the attempt. Mark a publication sent only after durable broker acceptance; if unconfirmed, retry publication with the same event ID. A lease permits reclaim after a crash; it cannot stop an old sender already in flight.
3. Set a send timeout shorter than the lease, an attempt limit and a retry deadline. Count every claim, even if the worker crashes before sending. On transient failure, release the claim and persist the next eligible time with capped backoff and jitter. Quarantine permanent failures (poison work) immediately and work with no budget left rather than claiming it again. Keep the ID and failure reason; alert and stop automatic retries. After repair, replay the same fact under the same event ID; publish a correction as a new event. Track pending depth and age, expired claims, retries and terminal failures. Correlate by event ID without logging sensitive payloads.
4. At the consumer, insert a unique inbox key scoped to consumer, producer and event ID (include tenant if IDs are tenant-scoped). Apply the local effect in the same transaction, only if the insert wins. Acknowledge only after commit, including on the duplicate path. Before commit, a crash rolls back both inbox and effect; after commit, redelivery finds the key and skips the effect. Retain deduplication records through the supported replay horizon.

**Durable intent is not an exactly-once side effect.** An outbox preserves work across a crash, but delivery can repeat. An inbox protects only writes in its transaction. If a consumer needs an external effect, record follow-on intent with the inbox and local writes, then send outside that transaction. For external sends, reuse one stable idempotency key per logical effect with the same payload, including on replay. Scope the key to the destination account and operation and check the provider's retention window. If deduplication is unavailable or expired and the outcome is unknown, reconcile using a durable reference or escalate for manual resolution; do not blindly resend.

**Recovery checks:**

- Crash after claim and before send: after lease expiry, another attempt can claim the work within budget. Crash after the destination accepts a send but before the sender records acknowledgment: verify broker redelivery uses the same event ID and the old token cannot mark the new claim sent. For a direct provider send, verify that a retry uses the same key and produces one effect within the provider's deduplication window; without that guarantee, verify reconciliation starts without another send.
- Deliver concurrent duplicates and replay the same event after restart. Crash the consumer before commit and verify neither inbox nor effect persists; crash after commit but before acknowledgment and verify eventual acknowledgment with exactly one inbox record and one local effect.
- Roll back the mutation after writing the outbox row. From a fresh transaction, verify no project, audit or outbox row exists for it. Run dispatch and verify no event or downstream effect for that mutation.
- Inject a permanent failure, then separately exhaust the budget with transient failures or expired claims. Verify immediate quarantine for the first and quarantine at the limit for the second. In both cases, verify an alert, no further automatic attempts and controlled replay with the original ID after repair.

## After service extraction

A service call with its own persistence does not participate in the caller's transaction. A successful response, or a timed-out response, does not make two writes atomic. Keep writes enforcing a strict invariant under one transactional owner; for Projects + Audit, keep the canonical creation audit local if it must commit with the project, and replicate it asynchronously. If the business accepts separate commits, model pending and failure states explicitly. Use local transactions, durable events or commands, and idempotent retries; add compensation or operator reconciliation where business semantics allow it. Verify behavior when either service commits and the reply or event is lost. Compensation is a new action, not a rollback of the original commit.

Primary references: [PostgreSQL transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html), [AWS transactional outbox guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), [CloudEvents specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md), [Stripe idempotency contract example](https://docs.stripe.com/api/idempotent_requests).
