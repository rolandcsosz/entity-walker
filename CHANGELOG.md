# Changelog

## 3.0.0 (unreleased)

### Changed (breaking)

- **`api` renamed to `repo` everywhere.** The handlers you pass (`list` / `read` / `create` / `update` / `delete`, ...) are a repository, and it can sit on top of REST, local storage, IndexedDB or a mock, not only HTTP.
    - `ValidApi` → `ValidRepo`, `ApiGraphDef` → `RepoGraphDef`, `ApiGraph` → `RepoGraph`, `ApiNode` / `ApiNodeList` → `RepoNode` / `RepoNodeList`, `ApiTransactionGraph` → `RepoTransactionGraph`, `ApiError` / `isApiError` → `RepoError` / `isRepoError`, `createApiGraph` → `createRepoGraph`, `emptyApiNode` / `emptyApiNodeList` → `emptyRepoNode` / `emptyRepoNodeList`; every other `Api*` type is now `Repo*`.
    - The `api` option of `createGraph` is now `repo`; the node/graph `api` property for custom actions is now **`actions`** (`node.actions.archive()`, `graph.meta.actions.batchImport()`).
    - Package subpath `entity-walker/api` → `entity-walker/repo`.
- **Faster type-checking and autocomplete on large schemas** (about 150 entities: whole-file check 4.4s → 0.6s). Public type signatures are unchanged.

- **Smaller public type surface.** Internal helper types are no longer exported from the package entry points: `ReverseKeys`, `AllIncomingSourceKeys`, `KeyOf`, `RepoNodeOf`, `RepoNodeListOf`, `RepoCustomNode`, `RepoCustomNodeList`, `RepoCustomGraphMeta`, `RepoGraphOptions` (use `ValidRepo`), `RepoGraphEventDetails` and `RepoEntityHandlers`, plus the internal `buildGraphCore`. Error, config, hook, event and snapshot types remain public.

- **Node results no longer depend on handler return types** (breaking at the type level). `node.update()` now resolves to `E | void | RepoError` and `node.delete()` to `void | RepoError` regardless of what your repository handlers return (before, the type followed the handler, and omitted `RepoError`). Graphs for the same schema and edges that are bound to different repositories (e.g. REST and local storage) are therefore assignable to each other, and `meta.addHook`, `meta.subscribe` and `meta.snapshot` no longer tie a graph's type to its repository. Narrow results with `isRepoError`.

### Fixed

- `update()` and `delete()` on a graph created without initial `entities` (for example a repo graph whose data arrives through `load()`) threw `Cannot read properties of undefined`. The core graph now always uses its own entity arrays.

### Added

- Tests for swapping repositories (`tests/repo/repoSwap.test.ts`, `tests/repo/repoSwap.test-d.ts`); `vitest` now type-checks `*.test-d.ts` files, and `npm run check:types` covers `tests/` as well.

### Removed

- **`createNonProxyGraph`** and the `EntityNodeNoProxy` / `EntityNodeListNoProxy` / `EntityGraphNoProxy` / `TransactionGraphNoProxy` types, `emptyNodeNoProxy` and `emptyNodeListNoProxy`. Use `createGraph` (requires `Proxy`, available in all current browsers and Node.js).

## 2.2.0

### Added

- **`emptyNode` and `emptyNodeList` init options** — Safe proxy-based initialization for traversing without throwing initial errors.
- **`scoped()`** — Snapshots current entities during a traversal chain so filters from earlier steps stick through complex path jumps.
- **`whereNode()`** — Filter node lists by examining node properties natively.
- **`intersect()`** — Combine node lists, arrays of IDs, or entities by calculating the intersecting graph state.
- **`with(fn)`** — Wrapper method seamlessly closing scopes to return scalar values or encapsulated intersections from traversal chains.

### Changed

- **Removed `where` argument on relation getters** — Replaced cleanly with chainable `.where(...)` API.

## 2.1.0

- **`node.update(fn)`** — update entity fields via a callback on any node. The callback receives the full entity and returns the updated version. The `id` is always preserved (any `id` in the return value is silently ignored). A no-op on non-existing nodes.
- **`list.findNode(predicate)`** — like `findEntity()` but returns the node instead of the entity value, allowing further traversal from the result.

### Changed

- **`insert` removed from public API** — `graph.insertX()` methods have been removed. Use `graph.updateX()` instead, which upserts (inserts if the id is not found, updates if it is).

### Fixed

- `ForbiddenKeys` type no longer includes `insert${string}`, matching the removed API surface.

## 2.0.0

Updated the API to be more consistent, ergonomic, and performant, with better support for non-`Proxy` environments.
