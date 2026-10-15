export type EntityBase = { id: string | number };

type ForbiddenKeys = "to" | "info" | "schema" | "meta" | `${string}Nodes` | `create${string}`;
type InvalidKeys<T> = {
    [K in keyof T as K extends ForbiddenKeys ? K : never]: never;
};

export type ValidSchema<T extends EntityMap> = keyof InvalidKeys<T> extends never
    ? T
    : "❌ Schema contains forbidden keys";

export type EntityMap = {
    [key: string]: EntityBase;
};

type Where<T> = (entity: T) => boolean;

export type Entities<T> = {
    [K in keyof T]: T[K][];
};

export type EdgeDef<Source> = {
    bidirectional?: boolean;
    autoLoad?: boolean;
    resolve: (entity: Source) => string | number | undefined;
};

export type GraphEdges<EM extends EntityMap> = {
    [K in keyof EM]?: {
        [Rel in Exclude<keyof EM, K>]?: EdgeDef<EM[K]>;
    };
};

export interface GraphDef<EM extends EntityMap = EntityMap, E extends GraphEdges<EM> = GraphEdges<EM>> {
    entityModel: EM;
    edges: E;
}

type BidirectionalPairs<EM, Ed> = {
    [SourceKey in keyof Ed & keyof EM]: {
        [RelName in keyof Ed[SourceKey] & keyof EM]: [0] extends [1 & Ed[SourceKey][RelName]]
            ? never
            : Ed[SourceKey][RelName] extends { bidirectional: true }
              ? { s: SourceKey; t: RelName }
              : never;
    }[keyof Ed[SourceKey] & keyof EM];
}[keyof Ed & keyof EM];

type SourcesOf<Pair, TargetKey> = Pair extends { s: infer S; t: infer T } ? (T extends TargetKey ? S : never) : never;

type ReverseKeysOf<EM, Ed, TargetKey> = SourcesOf<BidirectionalPairs<EM, Ed>, TargetKey>;

export type ReverseKeys<D extends GraphDef<any, any>, TargetKey extends keyof D["entityModel"]> = ReverseKeysOf<
    D["entityModel"],
    D["edges"],
    TargetKey
>;

export type AllIncomingSourceKeys<D extends GraphDef<any, any>, TargetKey extends keyof D["entityModel"]> = {
    [SourceKey in keyof D["edges"] & keyof D["entityModel"]]: TargetKey extends keyof D["edges"][SourceKey]
        ? [0] extends [1 & D["edges"][SourceKey]]
            ? never
            : SourceKey
        : never;
}[keyof D["edges"] & keyof D["entityModel"]];

type IsEqual<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;

type KeyOfEntity<EM, E> = {
    [K in keyof EM]: IsEqual<EM[K], E> extends true ? K : never;
}[keyof EM];

export type KeyOf<D extends GraphDef<any, any>, E> = KeyOfEntity<D["entityModel"], E>;

export type EntityNodeList<D extends GraphDef<any, any>, E extends EntityBase> = EntityNode<D, E>[] & {
    entities(): E[];
    select<R>(fn: (entity: E) => R): R[];
    ids(): (string | number)[];
    first(): E | undefined;
    findEntity(predicate: (entity: E) => boolean): E | undefined;
    findNode(predicate: (entity: E) => boolean): EntityNode<D, E> | undefined;
    isEmpty(): boolean;
    isNotEmpty(): boolean;
    unique(): EntityNodeList<D, E>;
    where(where: Where<E>): EntityNodeList<D, E>;
    whereNode(where: (node: EntityNode<D, E>) => boolean): EntityNodeList<D, E>;
    intersect(other: EntityNodeList<D, E> | E[] | (string | number)[]): EntityNodeList<D, E>;
    with<T>(fn: (self: EntityNodeList<D, E>) => T): T;
    scoped(): EntityNodeList<D, E>;
    resetScope(): EntityNodeList<D, E>;
    info(): ListDebugInfo;
} & {
    [
        Rel in [0] extends [1 & D["edges"][KeyOf<D, E>]]
            ? never
            : keyof D["edges"][KeyOf<D, E>] & keyof D["entityModel"] as `${string & Rel}Nodes`
    ]: () => EntityNodeList<D, D["entityModel"][Rel & keyof D["entityModel"]]>;
} & {
    [SourceEntity in ReverseKeys<D, KeyOf<D, E>> as `${string & SourceEntity}Nodes`]: () => EntityNodeList<
        D,
        D["entityModel"][SourceEntity & keyof D["entityModel"]]
    >;
};

export type GraphEdgeSummary = {
    from: string;
    to: string;
    bidirectional: boolean;
};

export type GraphSchema = {
    entities: string[];
    edges: GraphEdgeSummary[];
};

export type MissingEntityRef = { type: string; id: string | number };

export type GraphDebugInfo = {
    entityCounts: Record<string, number>;
    cache: { nodeCount: number };
    missingEntities: MissingEntityRef[];
    orphanEntities: Record<string, string[]>;
};

export type NodeDebugInfo = {
    type: string;
    id: string | number | null;
    exists: boolean;
    path: string[];
    value: any;
};

export type ListDebugInfo = {
    type: string;
    length: number;
    scope: Record<string, (string | number)[]> | null;
};

export type EntityNode<D extends GraphDef<any, any>, E extends EntityBase> = {
    value(): E | undefined;
    valueOrThrow(): E;
    exists(): boolean;
    path(): string[];
    info(): NodeDebugInfo;
    delete(): void;
    update(fn: (entity: E) => E): void;
} & ([AllIncomingSourceKeys<D, KeyOf<D, E>>] extends [never] ? {} : { deleteCascade(): void }) & {
        [
            Rel in [0] extends [1 & D["edges"][KeyOf<D, E>]]
                ? never
                : keyof D["edges"][KeyOf<D, E>] & keyof D["entityModel"]
        ]: () => EntityNode<D, D["entityModel"][Rel & keyof D["entityModel"]]>;
    } & {
        [SourceEntity in ReverseKeys<D, KeyOf<D, E>> as `${string & SourceEntity}Nodes`]: () => EntityNodeList<
            D,
            D["entityModel"][SourceEntity & keyof D["entityModel"]]
        >;
    };

export type EntityGraphMeta<D extends GraphDef<any, any>, Tx = TransactionGraph<D>> = {
    info(): GraphDebugInfo;
    schema(): GraphSchema;
    snapshot(): Entities<D["entityModel"]>;
    restore(snapshot: Entities<D["entityModel"]>): void;
    sync(fresh: Partial<Entities<D["entityModel"]>>, options?: { mode?: "merge" | "replace" }): void;
    beginTransaction(): Tx;
};

export type EntityGraph<D extends GraphDef<any, any>> = {
    [K in keyof D["entityModel"]]: (id: D["entityModel"][K]["id"]) => EntityNode<D, D["entityModel"][K]>;
} & {
    [K in keyof D["entityModel"] as `${string & K}Nodes`]: () => EntityNodeList<D, D["entityModel"][K]>;
} & {
    meta: EntityGraphMeta<D>;
} & {
    [K in keyof D["entityModel"] as `create${Capitalize<string & K>}`]: (
        data: Omit<D["entityModel"][K], "id"> & { id?: D["entityModel"][K]["id"] },
    ) => EntityNode<D, D["entityModel"][K]>;
};

export type TransactionGraph<D extends GraphDef<any, any>> = EntityGraph<D> & {
    commit(): void;
    rollback(): void;
};
