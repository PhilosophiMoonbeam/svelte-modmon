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

**Failure case:** Projects commits first and Audit fails or the process exits before the second write. A project now exists without its required audit record. An after-commit event cannot restore the original atomic invariant. **Check:** Force Audit to fail after Projects writes; read from a new transaction and assert neither row exists. On success, verify both rows and matching tenant and project IDs. If callers retry an operation whose commit outcome is unknown, test the same command key after a lost response: scope the key to tenant, caller and operation; atomically persist it with the result and reject reuse for a different input.

## Events and durable work

A **domain event** describes a fact in the owning module's vocabulary. The module may react to it locally inside its transaction. An **integration event** is a producer-owned public contract for other modules or services; it describes a committed fact. Map selected domain events to explicit integration contracts rather than exposing private objects, rows or request state. Specify event type and schema version, producer, stable event ID, occurrence time, relevant subject and tenant IDs, and the minimum payload. Define compatibility and any required ordering (for example, per project with a sequence); do not assume global ordering or expose secrets.

No outbox is needed for synchronous calls, writes already covered by one transaction, or effects whose loss is acceptable or whose recovery is already covered by a durable source and reconciliation. An awaited after-commit hook is not durable: a crash between commit and the hook loses the effect. Publishing before commit can announce a rolled-back change. Do not use detached request tasks, timers, or in-memory queues as a durability mechanism.

Use a **transactional outbox** when committed state must lead to durable asynchronous work (for example, publishing `project.created` to an external index):

1. Write the business state and the outbox intent in the same transaction. Store the immutable event and its stable ID once. Rollback removes both. The worker only sees committed intent.
2. A worker atomically claims eligible rows with a lease and a claim token, commits the claim, then publishes outside the database transaction. A crash before publication leaves work reclaimable after lease expiry. After durable broker confirmation, mark the row sent only if the worker still owns the claim. A crash after publish but before marking sent, a lost broker confirmation, or a lease expiry during publish can cause redelivery. Retry with the same event ID.
3. At the consumer, acknowledge delivery only after its local transaction commits. Insert a unique inbox key scoped to the consumer and producer/event ID (include tenant if IDs are tenant-scoped), and apply the local effect in that same transaction only on first insertion. A crash before commit rolls back both; a crash after commit but before acknowledgment causes a duplicate that finds the key and skips the effect. Keep deduplication records for the replay horizon. An inbox cannot atomically cover an external effect: use a stable, appropriately scoped provider idempotency key or durable follow-on work with reconciliation.
4. Bound attempts and time spent retrying. Back off with jitter on transient failure; retain exhausted or permanent failures in a terminal state for inspection and controlled repair or replay. Replay the same fact under the same event ID; a corrected fact is a new event. Track pending depth and oldest age, expired claims, retries and terminal failures. Alert on stuck or terminal work and correlate logs by event ID without logging sensitive payloads.

This is not end-to-end exactly-once delivery. **Check:** Kill the worker after claim and after broker confirmation; verify reclamation and safe redelivery. Kill the consumer before and after its commit; deliver duplicates concurrently and verify one local effect. Force permanent failure and verify the terminal record, alert and repair path. Verify a rolled-back business transaction leaves no publishable intent.

## After service extraction

A service call with its own persistence does not participate in the caller's transaction. A successful response, or a timed-out response, does not make two writes atomic. Keep writes enforcing a strict invariant under one transactional owner; for Projects + Audit, keep the canonical creation audit local if it must commit with the project, and replicate it asynchronously. If the business accepts separate commits, model pending and failure states explicitly. Use local transactions, durable events or commands, and idempotent retries; add compensation or operator reconciliation where business semantics allow it. Verify behavior when either service commits and the reply or event is lost. Compensation is a new action, not a rollback of the original commit.

Primary references: [PostgreSQL transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html), [AWS transactional outbox guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), [CloudEvents specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md).
