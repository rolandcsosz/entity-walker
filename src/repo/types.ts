import {
    GraphDef,
    EntityBase,
    Entities,
    KeyOf,
    ReverseKeys,
    EntityMap,
    GraphEdges,
    NodeDebugInfo,
    ListDebugInfo,
} from "../core/types";

export type RepoError = {
    message: string;
    code?: string | number;
    status?: number;
    isTransient?: boolean;
    raw?: any;
};

const API_ERROR_KEYS: ReadonlySet<string> = new Set<keyof RepoError>([
    "message",
    "code",
    "status",
    "isTransient",
    "raw",
]);

export function isRepoError(value: unknown): value is RepoError {
    if (typeof value !== "object" || value === null) return false;
    const obj = value as Record<string, unknown>;
    if (typeof obj["message"] !== "string") return false;
    return Object.keys(obj).every((k) => API_ERROR_KEYS.has(k));
}

export type PendingDelta = {
    id: string;
    transactionId?: string;
    entityType: string;
    op: "create" | "update" | "delete";
    entityId?: string | number;
    data?: any;
    timestamp: number;
    error?: RepoError;
};

export type RepoGraphEventDetails<D extends GraphDef<any, any>> = {
    [K in keyof D["entityModel"] & string]: {
        op?:
            | "create"
            | "update"
            | "delete"
            | "read"
            | "list"
            | "sync"
            | "commit"
            | "rollback"
            | "restore"
            | "flush"
            | string;
        entityType?: K;
        entityId?: D["entityModel"][K]["id"];
        data?: D["entityModel"][K];
    };
}[keyof D["entityModel"] & string];

export type RepoGraphEvent<D extends GraphDef<any, any> = GraphDef<any, any>> =
    | ({ type: "change"; entities?: Partial<Entities<D["entityModel"]>> } & Partial<RepoGraphEventDetails<D>>)
    | ({ type: "error"; error: RepoError } & Partial<RepoGraphEventDetails<D>>)
    | ({ type: "rollback"; error?: RepoError } & Partial<RepoGraphEventDetails<D>>)
    | ({ type: "offline"; error: RepoError } & Partial<RepoGraphEventDetails<D>>)
    | { type: "online" }
    | { type: "flush"; synced: PendingDelta[]; failed: { delta: PendingDelta; error: RepoError }[] };

export type RepoGraphSubscriber<D extends GraphDef<any, any> = GraphDef<any, any>> = (event: RepoGraphEvent<D>) => void;

export type AutoFlushOptions = {
    intervalMs?: number;
    onOnline?: boolean;
};

export type IsTransientFn = (error: RepoError) => boolean;

export type RepoHandlerResult<T = void> = Promise<T | void | RepoError> | T | void | RepoError;

export type RepoCallContext<D extends GraphDef<any, any> = GraphDef<any, any>> = {
    op: "create" | "update" | "delete" | "read" | "list" | undefined;
    entityType?: keyof D["entityModel"] & string;
    entityId?: string | number;
    data?: any;
};

export type RepoEntityCallContext<
    D extends GraphDef<any, any>,
    K extends keyof D["entityModel"] & string = keyof D["entityModel"] & string,
> = {
    op: "create" | "update" | "delete" | "read" | "list" | undefined;
    entityType: K;
    entityId?: string | number;
    data?: any;
};

export type BeforeRepoCallResult = void | boolean | { cancel?: boolean; data?: any };

export type RepoHooks<D extends GraphDef<any, any> = GraphDef<any, any>> = {
    beforeCall?: (context: RepoCallContext<D>) => Promise<BeforeRepoCallResult> | BeforeRepoCallResult;
    afterCall?: (context: RepoCallContext<D> & { result: any }) => Promise<any> | any;
    onError?: (context: RepoCallContext<D> & { error: RepoError }) => Promise<void | RepoError> | void | RepoError;
    onFinally?: (context: RepoCallContext<D> & { result?: any; error?: RepoError }) => Promise<void> | void;
};

export type RepoEntityHooks<
    D extends GraphDef<any, any>,
    K extends keyof D["entityModel"] & string = keyof D["entityModel"] & string,
> = {
    beforeCall?: (context: RepoEntityCallContext<D, K>) => Promise<BeforeRepoCallResult> | BeforeRepoCallResult;
    afterCall?: (context: RepoEntityCallContext<D, K> & { result: any }) => Promise<any> | any;
    onError?: (
        context: RepoEntityCallContext<D, K> & { error: RepoError },
    ) => Promise<void | RepoError> | void | RepoError;
    onFinally?: (context: RepoEntityCallContext<D, K> & { result?: any; error?: RepoError }) => Promise<void> | void;
};

export interface RepoEntityHandlers<E extends EntityBase> {
    create?(data: unknown, node?: any): RepoHandlerResult<E>;
    read?(id: E["id"], node?: any): RepoHandlerResult<E>;
    update?(data: unknown, node?: any): RepoHandlerResult<E>;
    delete?(id: E["id"], node?: any): RepoHandlerResult<void>;
    list?(params: any, nodeList?: any): RepoHandlerResult<E[]>;
}

export interface RepoEntityConfig<E extends EntityBase> extends RepoEntityHandlers<E> {
    isTransientError?: IsTransientFn;
}

export interface RepoEntityGraphConfig<
    D extends GraphDef<any, any>,
    E extends D["entityModel"][keyof D["entityModel"]] = D["entityModel"][keyof D["entityModel"]],
    K extends PropertyKey = KeyOf<D, E>,
> extends RepoEntityConfig<E> {
    create?(data: unknown, node?: RepoNodeOf<D, E, K>): RepoHandlerResult<E>;
    read?(id: E["id"], node?: RepoNodeOf<D, E, K>): RepoHandlerResult<E>;
    update?(data: unknown, node?: RepoNodeOf<D, E, K>): RepoHandlerResult<E>;
    delete?(id: E["id"], node?: RepoNodeOf<D, E, K>): RepoHandlerResult<void>;
    list?(params: any, nodeList?: RepoNodeListOf<D, E, K>): RepoHandlerResult<E[]>;
    actions?: Record<string, (node: RepoNodeOf<D, E, K>, ...args: any[]) => Promise<any>>;
    hooks?: RepoEntityHooks<D, K & keyof D["entityModel"] & string>;
}

export type NewIdFormatter = (entity: string, index: number, data?: any) => string | number;

export type ValidRepo<D extends GraphDef<any, any>> = {
    isTransientError?: IsTransientFn;
    idFormat?: NewIdFormatter;
    hooks?: RepoHooks<D>;
    actions?: Record<string, (graph: any, ...args: any[]) => Promise<any>>;
    autoLoadReferences?: boolean;
} & {
    [K in keyof D["entityModel"]]?: RepoEntityGraphConfig<D, D["entityModel"][K], K>;
};

export type RepoGraphOptions<D extends GraphDef<any, any>> = ValidRepo<D>;

/** Bundles schema, edges and repo into a single definition for use with `createGraph<RepoGraphDef>`. */
export interface RepoGraphDef<
    EM extends EntityMap = EntityMap,
    E extends GraphEdges<EM> = GraphEdges<EM>,
    Repo extends ValidRepo<GraphDef<EM, E>> = ValidRepo<GraphDef<EM, E>>,
> extends GraphDef<EM, E> {
    repo: Repo;
}

type RepoGraphBase<D extends GraphDef<any, any>> = GraphDef<D["entityModel"], D["edges"]>;

type RepoOptions<D extends GraphDef<any, any>> = D extends { repo: infer Repo }
    ? Repo extends ValidRepo<RepoGraphBase<D>>
        ? Repo
        : ValidRepo<RepoGraphBase<D>>
    : ValidRepo<RepoGraphBase<D>>;

type RepoEntityOptions<
    D extends GraphDef<any, any>,
    E extends EntityBase,
    K extends PropertyKey = KeyOf<D, E>,
> = RepoOptions<D>[K & keyof RepoOptions<D>];

type RepoListLoad<D extends GraphDef<any, any>, E extends EntityBase, K extends PropertyKey = KeyOf<D, E>> =
    RepoEntityOptions<D, E, K> extends {
        readonly list: (...args: infer P) => any;
    }
        ? P extends []
            ? (options?: { force?: boolean }) => Promise<RepoNodeList<D, E>>
            : [] extends P
              ? (params?: P[0], options?: { force?: boolean }) => Promise<RepoNodeList<D, E>>
              : (params: P[0], options?: { force?: boolean }) => Promise<RepoNodeList<D, E>>
        : (options?: { force?: boolean }) => Promise<RepoNodeList<D, E>>;

export type RepoNodeOf<D extends GraphDef<any, any>, E extends EntityBase, K extends PropertyKey> = {
    value(): E | undefined;
    valueOrThrow(): E;
    exists(): boolean;
    path(): string[];
    info(): NodeDebugInfo;
    load(): Promise<RepoNode<D, E>>;
    /**
     * Resolves to `void`, or to a `RepoError` when the repository call failed. The type does not depend on what the
     * repository handler returns, so graphs backed by different repositories stay interchangeable.
     */
    delete(): Promise<void | RepoError>;
    /**
     * Resolves to the updated entity or `void` (whatever the repository handler returned), or to a `RepoError` when
     * the repository call failed. The type does not depend on the handler's return type, so graphs backed by
     * different repositories (e.g. REST and local storage) stay interchangeable.
     */
    update(fn: (entity: E) => Partial<E> | E): Promise<E | void | RepoError>;
    actions: [0] extends [1 & RepoEntityOptions<D, E, K>]
        ? {}
        : RepoEntityOptions<D, E, K> extends { readonly actions: infer Actions }
          ? [0] extends [1 & Actions]
              ? {}
              : {
                    [K in keyof Actions]: Actions[K] extends (node: any, ...args: infer P) => infer R
                        ? (...args: P) => Promise<Awaited<R>>
                        : never;
                }
          : {};
} & {
    [
        Rel in [0] extends [1 & D["edges"][K & keyof D["edges"]]]
            ? never
            : keyof D["edges"][K & keyof D["edges"]] & keyof D["entityModel"]
    ]: () => RepoNode<D, D["entityModel"][Rel & keyof D["entityModel"]]>;
} & {
    [SourceEntity in ReverseKeys<D, K & keyof D["entityModel"]> as `${string & SourceEntity}Nodes`]: () => RepoNodeList<
        D,
        D["entityModel"][SourceEntity & keyof D["entityModel"]]
    >;
};

export type RepoNode<D extends GraphDef<any, any>, E extends EntityBase> = RepoNodeOf<D, E, KeyOf<D, E>>;

export type RepoCustomNode<D extends GraphDef<any, any>, E extends EntityBase> = RepoNode<D, E>;

export type RepoNodeListOf<D extends GraphDef<any, any>, E extends EntityBase, K extends PropertyKey> = RepoNode<
    D,
    E
>[] & {
    entities(): E[];
    select<R>(fn: (entity: E) => R): R[];
    ids(): (string | number)[];
    first(): E | undefined;
    findEntity(predicate: (entity: E) => boolean): E | undefined;
    findNode(predicate: (entity: E) => boolean): RepoNode<D, E> | undefined;
    isEmpty(): boolean;
    isNotEmpty(): boolean;
    unique(): RepoNodeList<D, E>;
    where(where: (entity: E) => boolean): RepoNodeList<D, E>;
    whereNode(where: (node: RepoNode<D, E>) => boolean): RepoNodeList<D, E>;
    intersect(other: RepoNodeList<D, E> | E[] | (string | number)[]): RepoNodeList<D, E>;
    with<T>(fn: (self: RepoNodeList<D, E>) => T): T;
    scoped(): RepoNodeList<D, E>;
    resetScope(): RepoNodeList<D, E>;
    info(): ListDebugInfo;
    load: RepoListLoad<D, E, K>;
} & {
    [
        Rel in [0] extends [1 & D["edges"][K & keyof D["edges"]]]
            ? never
            : keyof D["edges"][K & keyof D["edges"]] & keyof D["entityModel"] as `${string & Rel}Nodes`
    ]: () => RepoNodeList<D, D["entityModel"][Rel & keyof D["entityModel"]]>;
} & {
    [SourceEntity in ReverseKeys<D, K & keyof D["entityModel"]> as `${string & SourceEntity}Nodes`]: () => RepoNodeList<
        D,
        D["entityModel"][SourceEntity & keyof D["entityModel"]]
    >;
};

export type RepoNodeList<D extends GraphDef<any, any>, E extends EntityBase> = RepoNodeListOf<D, E, KeyOf<D, E>>;

export type RepoCustomNodeList<D extends GraphDef<any, any>, E extends EntityBase> = RepoNodeList<D, E>;

export type RepoGraphSnapshot<D extends GraphDef<any, any>> = {
    entities: Entities<D["entityModel"]>;
    pendingDeltas: PendingDelta[];
    idMappings?: Record<string | number, string | number>;
};

type WrapRepoGraphMeta<D extends GraphDef<any, any>> = [0] extends [1 & RepoOptions<D>]
    ? RepoGraphMeta<D>
    : RepoOptions<D> extends { actions: infer Actions }
      ? [keyof Actions] extends [never]
          ? RepoGraphMeta<D>
          : RepoCustomGraphMeta<D>
      : RepoGraphMeta<D>;

/**
 * The part of `D` that hooks, events and snapshots depend on. Using it (instead of `D`) keeps graphs that differ only
 * in their repository (REST vs local storage, ...) assignable to each other.
 */
type ModelOf<D extends GraphDef<any, any>> = GraphDef<D["entityModel"], any>;

export interface RepoGraphMeta<D extends GraphDef<any, any>> {
    sync(fresh: Partial<Entities<D["entityModel"]>>, options?: { mode?: "merge" | "replace" }): void;
    snapshot(): RepoGraphSnapshot<ModelOf<D>>;
    restore(snapshot: RepoGraphSnapshot<ModelOf<D>> | Entities<D["entityModel"]>): void;
    pendingChanges(): PendingDelta[];
    flushPending(): Promise<{ synced: PendingDelta[]; failed: { delta: PendingDelta; error: RepoError }[] }>;
    clearPending(): void;
    beginTransaction(): RepoTransactionGraph<D>;
    subscribe(subscriber: RepoGraphSubscriber<ModelOf<D>>): () => void;
    startAutoFlush(options?: AutoFlushOptions): () => void;
    resolveId(id: string | number): string | number;
    getOriginalId(id: string | number): string | number;
    setIdFormat(formatter: NewIdFormatter): void;
    setAutoLoadReferences(enabled: boolean): void;
    isAutoLoadReferencesEnabled(): boolean;
    addHook(hooks: RepoHooks<ModelOf<D>>): () => void;
    actions: {};
}

export type RepoCustomGraphMeta<D extends GraphDef<any, any>> = RepoGraphMeta<D> & {
    actions: [0] extends [1 & RepoOptions<D>]
        ? {}
        : RepoOptions<D> extends { actions: infer Actions }
          ? [0] extends [1 & Actions]
              ? {}
              : {
                    [K in keyof Actions]: Actions[K] extends (graph: any, ...args: infer P) => infer R
                        ? (...args: P) => Promise<Awaited<R>>
                        : never;
                }
          : {};
};

export type RepoTransactionGraph<D extends GraphDef<any, any>> = RepoGraph<D> & {
    commit(): Promise<{ success: boolean; error?: RepoError }>;
    rollback(): void;
};

export type RepoGraph<D extends GraphDef<any, any>> = {
    [K in keyof D["entityModel"]]: (id: D["entityModel"][K]["id"]) => RepoNode<D, D["entityModel"][K]>;
} & {
    [K in keyof D["entityModel"] as `${string & K}Nodes`]: () => RepoNodeList<D, D["entityModel"][K]>;
} & {
    [K in keyof D["entityModel"] as `create${Capitalize<string & K>}`]: RepoOptions<D>[K] extends {
        create: infer Create;
    }
        ? Create extends (data: infer P) => any
            ? (data: P) => Promise<RepoNode<D, D["entityModel"][K]>>
            : (
                  data: Omit<D["entityModel"][K], "id"> & { id?: D["entityModel"][K]["id"] },
              ) => Promise<RepoNode<D, D["entityModel"][K]>>
        : (
              data: Omit<D["entityModel"][K], "id"> & { id?: D["entityModel"][K]["id"] },
          ) => Promise<RepoNode<D, D["entityModel"][K]>>;
} & {
    meta: WrapRepoGraphMeta<D>;
};
