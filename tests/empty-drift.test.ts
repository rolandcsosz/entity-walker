import { describe, it, expect } from "vitest";
import { createGraph } from "../src/index";
import { CustomGraph, Transaction, Subcategory, edges } from "./types";
import { baseEntities } from "./shared";
import { emptyNode, emptyNodeList } from "../src/core/helpers";
import { emptyRepoNode, emptyRepoNodeList } from "../src/repo/helpers";

function relationNames(edgesConfig: typeof edges): Set<string> {
    const names = new Set<string>();
    for (const [fromType, targets] of Object.entries(edgesConfig)) {
        for (const toType of Object.keys(targets)) {
            names.add(toType);
            names.add(`${fromType}Nodes`);
        }
    }
    return names;
}

const RELATIONS = relationNames(edges as any);

function ownMethods(obj: any): string[] {
    return Object.getOwnPropertyNames(obj).filter((k) => typeof obj[k] === "function");
}

const ARRAY_PROTOS = new Set([
    "length",
    "toString",
    "toLocaleString",
    "pop",
    "push",
    "concat",
    "join",
    "reverse",
    "shift",
    "slice",
    "sort",
    "splice",
    "unshift",
    "indexOf",
    "lastIndexOf",
    "every",
    "some",
    "forEach",
    "map",
    "filter",
    "reduce",
    "reduceRight",
    "find",
    "findIndex",
    "fill",
    "copyWithin",
    "entries",
    "keys",
    "values",
    "includes",
    "flatMap",
    "flat",
    "at",
    "toReversed",
    "toSorted",
    "toSpliced",
    "with",
    "findLast",
    "findLastIndex",
]);

function assertNoDrift(realInstance: any, emptyInstance: any, options: { skipKeys?: Set<string> } = {}) {
    const skip = options.skipKeys ?? new Set();

    const realBase = ownMethods(realInstance).filter((k) => !RELATIONS.has(k) && !ARRAY_PROTOS.has(k) && !skip.has(k));
    const emptyBase = ownMethods(emptyInstance).filter(
        (k) => !RELATIONS.has(k) && !ARRAY_PROTOS.has(k) && !skip.has(k),
    );

    const emptySet = new Set(emptyBase);
    const realSet = new Set(realBase);

    for (const key of realBase) {
        expect(emptySet.has(key), `emptyHelper is missing '${key}' that exists on the real instance`).toBe(true);
    }

    for (const key of emptyBase) {
        expect(
            realSet.has(key) || typeof realInstance[key] === "function",
            `emptyHelper has '${key}' but real instance does not expose it`,
        ).toBe(true);
    }
}

function proxyGraph() {
    return createGraph<CustomGraph>({ entities: structuredClone(baseEntities), edges });
}

function repoGraph() {
    return createGraph<CustomGraph>({ entities: structuredClone(baseEntities), edges });
}

describe("emptyNode drift detection — EntityNode", () => {
    it("transaction node (no incoming edges, no deleteCascade)", () => {
        const realNode = proxyGraph().transaction("tx1");
        assertNoDrift(realNode, emptyNode<CustomGraph, Transaction>());
    });

    it("subcategory node (has incoming edges → deleteCascade present)", () => {
        const realNode = proxyGraph().subcategory("sub1");
        assertNoDrift(realNode, emptyNode<CustomGraph, Subcategory>());
    });
});

describe("emptyNodeList drift detection — EntityNodeList", () => {
    it("transactionNodes() list", () => {
        const realList = proxyGraph().transactionNodes();
        assertNoDrift(realList, emptyNodeList<CustomGraph, Transaction>());
    });

    it("subcategoryNodes() list (via reverse edge)", () => {
        const realList = proxyGraph().subcategoryNodes();
        assertNoDrift(realList, emptyNodeList<CustomGraph, Transaction>());
    });
});

describe("emptyRepoNode drift detection — RepoNode", () => {
    it("transaction repo node", () => {
        const realNode = repoGraph().transaction("tx1");
        assertNoDrift(realNode, emptyRepoNode<CustomGraph, Transaction>(), {
            skipKeys: new Set(["actions", "graph"]),
        });
    });

    it("subcategory repo node (has reverse edge)", () => {
        const realNode = repoGraph().subcategory("sub1");
        assertNoDrift(realNode, emptyRepoNode<CustomGraph, Subcategory>(), {
            skipKeys: new Set(["actions", "graph"]),
        });
    });
});

describe("emptyRepoNodeList drift detection — RepoNodeList", () => {
    it("transactionNodes() repo list", () => {
        const realList = repoGraph().transactionNodes();
        assertNoDrift(realList, emptyRepoNodeList<CustomGraph, Transaction>());
    });
});
