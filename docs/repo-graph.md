# Repo-Bound Graph & Async Backend Integration (`ValidRepo` & `RepoGraphDef`)

`entity-walker` provides seamless, type-safe integration with remote REST APIs and generated OpenAPI SDK clients via `ValidRepo` and `RepoGraphDef`.

Binding a repository configuration to `createGraph` enables optimistic updates, lazy loading (`.load()`), custom actions, offline delta queueing, HTTP status error classification, and explicit `RepoError` passing without throwing exceptions.

---

## Quick Example

```typescript
import {
  createGraph,
  type ValidSchema,
  type GraphEdges,
  type GraphDef,
  type RepoGraphDef,
  type ValidRepo,
} from "entity-walker";
import { getTransactions, getTransaction, createTransaction, updateTransaction, deleteTransaction } from "./api/client";

// 1. Define Entity Schema
type Transaction = { id: string; item: string; amount: number; subcategoryId: string };
type Subcategory = { id: string; name: string };
type Schema = ValidSchema<{ transaction: Transaction; subcategory: Subcategory }>;

// 2. Define Edges
const edges = {
  transaction: {
    subcategory: { bidirectional: true, resolve: (t) => t.subcategoryId },
  },
} as const satisfies GraphEdges<Schema>;

// 3. Define the repository with ValidRepo (annotate handler parameters: they are the entity contract)
const repo = {
  isTransientError: (err) => err.status === 503 || err.code === "OFFLINE",
  transaction: {
    list: async () => (await getTransactions()).data,
    read: async (id: string) => (await getTransaction({ path: { id } })).data,
    create: async (data: Omit<Transaction, "id">) => (await createTransaction({ body: data })).data,
    update: async (data: Transaction) => (await updateTransaction({ path: { id: data.id }, body: data })).data,
    delete: async (id: string) => {
      await deleteTransaction({ path: { id } });
    },
  },
} satisfies ValidRepo<GraphDef<Schema, typeof edges>>;

// 4. Define the Type-Safe Graph Definition (schema + edges + repository)
export type AppGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;

// 5. Instantiate the Repo-Bound Graph
const graph = createGraph<AppGraphDef>({
  entities: { transaction: [], subcategory: [] },
  edges,
  repo,
});
```

---

## Repository Handlers Reference

When defining handlers with `ValidRepo<AppGraphDef>`, all parameters and return types are strictly typed according to your `GraphDef`. Operations use explicit error passing (returning `RepoError`) rather than throwing exceptions:

| Handler | Signature | Description |
|---|---|---|
| `list` | `() => Promise<E[] \| RepoError> \| E[] \| RepoError` | Fetches all entities of a type. Called by `list.load()`. |
| `read` | `(id: E["id"]) => Promise<E \| RepoError> \| E \| RepoError` | Fetches a single entity by ID. Called by `node.load()`. |
| `create` | `(data: Omit<E, "id">) => Promise<E \| RepoError> \| E \| RepoError` | Creates a new entity. Called by `graph.createEntity(data)`. |
| `update` | `(data: E) => Promise<E \| void \| undefined \| RepoError> \| E \| void \| undefined \| RepoError` | Updates an entity. Called by `node.update(fn)` and `graph.updateEntity(data)`. |
| `delete` | `(id: E["id"]) => Promise<void \| RepoError> \| void \| RepoError` | Deletes an entity by ID. Called by `node.delete()`. |

---

## Error Classification & HTTP Status Codes

`RepoError` objects extract status codes (`status`), error codes (`code`), and automatically classify whether an error is transient (`isTransient`):

- **Transient Errors (`isTransient: true`)**: HTTP `500`, `502`, `503`, `504`, `429`, `408`, `0` (network failure), or network error messages. Optimistic graph updates are **retained** and queued into `pendingDeltas`.
- **Non-Transient Errors (`isTransient: false`)**: HTTP `400`, `401`, `403`, `404`, `409`, `422` (client/validation error). Optimistic graph updates are **rolled back** and the `RepoError` is returned.

### Custom Transient Classification (`isTransientError`)

Pass a custom callback globally in `ValidRepo` options or per-entity in `RepoEntityConfig` to decide whether an error is transient:

- **`isTransientError?: (error: RepoError) => boolean`**: Receives the `RepoError` object. Inspect normalized fields (`err.status`, `err.code`, `err.message`) or the raw response (`err.raw`). Return `true` for transient errors, `false` for non-transient errors.

```typescript
const repo: ValidRepo<AppGraphDef> = {
  // Global classification
  isTransientError: (err) => {
    return err.raw?.headers?.["x-retry-after"] !== undefined || err.status === 503;
  },
  
  // Entity-level override (takes precedence over global classification)
  transaction: {
    isTransientError: (err) => err.raw?.entitySpecificRetry === true,
    update: async (data) => updateTransaction(data),
  },
};
```

```typescript
export type RepoError = {
    message: string;
    code?: string | number;
    status?: number;
    isTransient?: boolean;
    raw?: any;
};
```

---

## Node & List Methods

### Lazy Loading Single Nodes with Chaining (`.load()`)
If a node is missing from local graph state, calling `.load()` fetches it using the configured `read` handler and returns the loaded `RepoNode` for chaining:

```typescript
const txNode = await graph.transaction("tx123").load();
console.log(txNode.value()?.item);
```

### Loading & Caching Lists with Chaining (`.load()`)
Calling `.load()` on a node list populates local graph state using the configured `list` handler, caches query results, and returns the loaded `RepoNodeList`:

```typescript
// Fetch transactions from backend and sync into graph
const txList = await graph.transactionNodes().load();

// Force re-fetch from backend (bypasses cache)
const freshList = await graph.transactionNodes().load({ force: true });
```

---

## Offline Delta Queue & Explicit `RepoError` Passing

```typescript
// Explicit error passing without throwing exceptions
// `update()` resolves to the updated entity / void (whatever your handler returned) or a RepoError
const res = await graph.transaction("tx123").update((tx) => ({ ...tx, amount: 999 }));

if (isRepoError(res)) {
  console.log("Error status:", res.status, "Transient:", res.isTransient);
}

// Check pending deltas
console.log(graph.meta.pendingChanges()); 

// Flush queued deltas once backend connectivity is restored
const { synced, failed } = await graph.meta.flushPending();

// Clear queue manually if needed
graph.meta.clearPending();
```

---

## Root-Level Factory & Update Helpers

`RepoGraph` exposes auto-generated root helpers for each entity type:

```typescript
// Create new entity via backend create handler
const newTxNode = await graph.createTransaction({
  item: "Coffee",
  amount: 4.5,
  subcategoryId: "sub1",
});

// Update entity via root update helper
await graph.updateTransaction({
  id: "tx123",
  item: "Espresso",
  amount: 5.0,
  subcategoryId: "sub1",
});
```

---

## Swapping Repositories (REST ↔ local storage)

The graph only talks to the handlers you pass as `repo`, so the same schema and edges can be bound to different repositories — REST handlers, a local-storage adapter, a mock — and the application does not need to know which one it got:

```typescript
const restGraph = createGraph<RepoGraphDef<Schema, typeof edges, typeof restRepo>>({ edges, repo: restRepo });
const localGraph = createGraph<RepoGraphDef<Schema, typeof edges, typeof localRepo>>({ edges, repo: localRepo });

// Write the application against one concrete graph type ...
type AppGraph = typeof restGraph;

// ... and choose the repository at runtime (feature flag, offline mode, tests, ...)
const graph: AppGraph = useLocalData ? localGraph : restGraph;
```

What makes this work, and what you have to keep in line:

- Node results do not depend on what a handler returns. `node.update()` resolves to `E | void | RepoError` and `node.delete()` to `void | RepoError`, so a REST `update` that returns the saved entity and a local `update` that returns nothing are interchangeable. Narrow results with `isRepoError`.
- The handler **inputs** and the custom `actions` are the contract. Graph-level helpers such as `createTransaction(data)` take the data type of your `create` handler, so give both repositories the same parameter types and the same `actions`; the compiler then accepts either graph wherever `AppGraph` is expected.
- A graph typed against the generic `RepoGraph<GraphDef<Schema, typeof edges>>` is not a supported target for concrete graphs yet; type the application against one of the concrete graph types as shown above.
- The contract is covered by `tests/repo/repoSwap.test.ts` (same scenarios run against a fake REST server and a fake `localStorage` adapter) and `tests/repo/repoSwap.test-d.ts` (compile-time assignability).

---

## Custom Actions

You can register custom actions for individual entity nodes or root-level operations:

```typescript
const repo: ValidRepo<AppGraphDef> = {
  transaction: {
    actions: {
      archive: async (node) => {
        await node.update((tx) => ({ ...tx, archived: true }));
        return { ok: true };
      },
    },
  },
  actions: {
    batchImport: async (graph, items: Transaction[]) => {
      graph.sync({ transaction: items }, { mode: "merge" });
      return { count: items.length };
    },
  },
};

// Execute node action
await graph.transaction("tx123").actions.archive();

// Execute root action
await graph.meta.actions.batchImport([...]);
```

---

## State Serialization & Snapshot (`snapshot()` & `restore()`)

`graph.meta.snapshot()` returns an `RepoGraphSnapshot` containing both in-memory entity data and all queued `pendingDeltas`. Passing this snapshot to `graph.meta.restore()` restores both entity state and offline queue state:

```typescript
// Export complete state (entities + offline queue)
const snapshot = graph.meta.snapshot();
// snapshot: { entities: { ... }, pendingDeltas: [ ... ] }

// Persist to storage or transfer across sessions
const jsonString = JSON.stringify(snapshot);

// Restore full graph state + offline queue
graph.meta.restore(JSON.parse(jsonString));
```
