import { createGraph as createCoreGraph } from "./core/graph";
import { createRepoGraph } from "./repo/graph";
import { GraphDef, EntityMap, GraphEdges, EntityGraph } from "./core/types";
import { RepoGraph, RepoGraphDef } from "./repo/types";

export type {
    EntityBase,
    EntityMap,
    ValidSchema,
    Entities,
    EdgeDef,
    GraphEdges,
    GraphDef,
    EntityGraph,
    EntityNode,
    EntityNodeList,
    EntityGraphMeta,
    TransactionGraph,
    GraphSchema,
    GraphEdgeSummary,
    GraphDebugInfo,
    NodeDebugInfo,
    ListDebugInfo,
    MissingEntityRef,
} from "./core/types";
export { emptyNode, emptyNodeList } from "./core/helpers";

export type {
    RepoGraph,
    RepoGraphDef,
    RepoNode,
    RepoNodeList,
    RepoGraphMeta,
    RepoTransactionGraph,
    RepoGraphSnapshot,
    RepoGraphEvent,
    RepoGraphSubscriber,
    ValidRepo,
    RepoEntityConfig,
    RepoEntityGraphConfig,
    RepoHandlerResult,
    RepoHooks,
    RepoEntityHooks,
    RepoCallContext,
    RepoEntityCallContext,
    BeforeRepoCallResult,
    RepoError,
    PendingDelta,
    AutoFlushOptions,
    IsTransientFn,
    NewIdFormatter,
} from "./repo/types";
export { isRepoError } from "./repo/types";
export { emptyRepoNode, emptyRepoNodeList } from "./repo/helpers";

export function createGraph<D extends GraphDef<any, any>>(config: {
    entities?: Partial<{ [K in keyof D["entityModel"]]: D["entityModel"][K][] }>;
    edges: D["edges"];
}): EntityGraph<D>;

export function createGraph<D extends RepoGraphDef<any, any, any>>(config: {
    entities?: Partial<{ [K in keyof D["entityModel"]]: D["entityModel"][K][] }>;
    edges: D["edges"];
    repo: D["repo"];
}): RepoGraph<D>;

export function createGraph(config: any): any {
    if (config?.repo) {
        return createRepoGraph(config);
    }
    return createCoreGraph(config);
}
