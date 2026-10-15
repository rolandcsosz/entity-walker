import { describe, it, expect } from "vitest";
import { createGraph, RepoGraphDef, RepoError, ValidRepo } from "../../src";
import { edges, Transaction, CustomGraph, Schema } from "../types";
import { baseEntities } from "../shared";

describe("Offline Delta Queue & RepoError Handling", () => {
    it("allows chaining node.load() to return the loaded node", async () => {
        const repo = {
            transaction: {
                read: async (id: string) => {
                    return { id, subcategoryId: "sub_loaded" } as Transaction;
                },
            },
        } as const satisfies ValidRepo<CustomGraph>;

        type CustomRepoGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;
        const repoGraph = createGraph<CustomRepoGraphDef>({
            entities: structuredClone(baseEntities),
            edges,
            repo,
        });

        const ghostNode = repoGraph.transaction("tx_ghost");
        expect(ghostNode.exists()).toBe(false);

        const loadedNode = await ghostNode.load();
        expect(loadedNode.exists()).toBe(true);
        expect(loadedNode.value()?.subcategoryId).toBe("sub_loaded");
        expect(loadedNode.value()?.id).toBe("tx_ghost");
    });

    it("allows chaining list.load() to return the loaded list", async () => {
        const repo = {
            transaction: {
                list: async () => {
                    return [
                        { id: "tx_10", subcategoryId: "sub1" },
                        { id: "tx_11", subcategoryId: "sub2" },
                    ] as Transaction[];
                },
            },
        } as const satisfies ValidRepo<CustomGraph>;

        type CustomRepoGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;
        const repoGraph = createGraph<CustomRepoGraphDef>({
            entities: { ...structuredClone(baseEntities), transaction: [] },
            edges,
            repo,
        });

        const list = await repoGraph.transactionNodes().load();
        expect(list.ids()).toEqual(["tx_10", "tx_11"]);
        expect(list.entities().length).toBe(2);
    });

    it("retains local optimistic update and queues pending delta when handler returns explicit RepoError", async () => {
        let attempts = 0;
        const repo = {
            transaction: {
                update: async (data: Transaction) => {
                    attempts++;
                    if (attempts === 1) {
                        return { message: "Network unavailable", code: 503 } as RepoError;
                    }
                    return data;
                },
            },
        } as const satisfies ValidRepo<CustomGraph>;

        type CustomRepoGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;
        const repoGraph = createGraph<CustomRepoGraphDef>({
            entities: structuredClone(baseEntities),
            edges,
            repo,
        });

        const err = await repoGraph.transaction("tx1").update((tx) => ({ ...tx, amount: 999 }));
        expect((err as RepoError).message).toBe("Network unavailable");

        // Local state should retain optimistic update
        expect(repoGraph.transaction("tx1").value()?.amount).toBe(999);

        // Pending queue should contain delta
        const pending = repoGraph.meta.pendingChanges();
        expect(pending.length).toBe(1);
        expect(pending[0].op).toBe("update");
        expect(pending[0].entityType).toBe("transaction");
        expect(pending[0].data.amount).toBe(999);

        // Flush pending deltas once network recovers
        const flushResult = await repoGraph.meta.flushPending();
        expect(flushResult.synced.length).toBe(1);
        expect(flushResult.failed.length).toBe(0);
        expect(repoGraph.meta.pendingChanges().length).toBe(0);
    });

    it("retains local optimistic delete and queues pending delta when handler returns explicit RepoError", async () => {
        let attempts = 0;
        const repo = {
            transaction: {
                delete: async (id: string) => {
                    attempts++;
                    if (attempts === 1) {
                        return { message: "Server offline", code: 500 } as RepoError;
                    }
                },
            },
        } as const satisfies ValidRepo<CustomGraph>;

        type CustomRepoGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;
        const repoGraph = createGraph<CustomRepoGraphDef>({
            entities: structuredClone(baseEntities),
            edges,
            repo,
        });

        expect(repoGraph.transaction("tx1").exists()).toBe(true);
        const err = await repoGraph.transaction("tx1").delete();
        expect((err as RepoError).message).toBe("Server offline");

        expect(repoGraph.transaction("tx1").exists()).toBe(false);

        expect(repoGraph.meta.pendingChanges().length).toBe(1);
        expect(repoGraph.meta.pendingChanges()[0].op).toBe("delete");

        // Flush resolves delete on server
        const flushResult = await repoGraph.meta.flushPending();
        expect(flushResult.synced.length).toBe(1);
        expect(repoGraph.meta.pendingChanges().length).toBe(0);
    });

    it("supports optimistic create with temporary ID when handler returns RepoError", async () => {
        let attempts = 0;
        const repo = {
            transaction: {
                create: async (data: Omit<Transaction, "id">) => {
                    attempts++;
                    if (attempts === 1) {
                        return { message: "Offline create", isTransient: true } as RepoError;
                    }
                    return { id: "tx_server_99", ...data } as Transaction;
                },
            },
        } as const satisfies ValidRepo<CustomGraph>;

        type CustomRepoGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;
        const repoGraph = createGraph<CustomRepoGraphDef>({
            entities: structuredClone(baseEntities),
            edges,
            repo,
        });

        const node = await repoGraph.createTransaction({ subcategoryId: "sub1", amount: 50 });
        const tempId = node.value()?.id;
        expect(tempId).toBeDefined();
        expect(tempId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
        expect(repoGraph.transaction(tempId!).exists()).toBe(true);

        expect(repoGraph.meta.pendingChanges().length).toBe(1);
        expect(repoGraph.meta.pendingChanges()[0].op).toBe("create");

        const flushResult = await repoGraph.meta.flushPending();
        expect(flushResult.synced.length).toBe(1);
        expect(repoGraph.meta.pendingChanges().length).toBe(0);
        expect(repoGraph.transaction("tx_server_99").exists()).toBe(true);
    });

    it("rolls back local changes when non-transient error (isTransient: false) occurs", async () => {
        const repo = {
            transaction: {
                update: async () => {
                    return { message: "Validation error: invalid amount", isTransient: false } as RepoError;
                },
            },
        } as const satisfies ValidRepo<CustomGraph>;

        type CustomRepoGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;
        const repoGraph = createGraph<CustomRepoGraphDef>({
            entities: structuredClone(baseEntities),
            edges,
            repo,
        });

        const initialAmount = repoGraph.transaction("tx1").value()?.amount;
        const err = (await repoGraph.transaction("tx1").update((tx) => ({ ...tx, amount: -500 }))) as RepoError;
        expect(err.message).toBe("Validation error: invalid amount");

        expect(repoGraph.transaction("tx1").value()?.amount).toBe(initialAmount);
        expect(repoGraph.meta.pendingChanges().length).toBe(0);
    });

    it("supports clearPending() to clear queued deltas", async () => {
        const repo = {
            transaction: {
                delete: async () => {
                    return { message: "Offline", isTransient: true } as RepoError;
                },
            },
        } as const satisfies ValidRepo<CustomGraph>;

        type CustomRepoGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;
        const repoGraph = createGraph<CustomRepoGraphDef>({
            entities: structuredClone(baseEntities),
            edges,
            repo,
        });

        await repoGraph.transaction("tx1").delete();
        expect(repoGraph.meta.pendingChanges().length).toBe(1);

        repoGraph.meta.clearPending();
        expect(repoGraph.meta.pendingChanges().length).toBe(0);
    });

    it("automatically classifies HTTP 4xx as non-transient (rollback) and HTTP 5xx / 0 as transient (queued)", async () => {
        const repo = {
            transaction: {
                update: async (data: Transaction) => {
                    if (data.amount === 404) {
                        return { message: "Not found", status: 404 } as RepoError;
                    }
                    if (data.amount === 503) {
                        return { message: "Service unavailable", status: 503 } as RepoError;
                    }
                    return data;
                },
            },
        } as const satisfies ValidRepo<CustomGraph>;

        type CustomRepoGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;
        const repoGraph = createGraph<CustomRepoGraphDef>({
            entities: structuredClone(baseEntities),
            edges,
            repo,
        });

        // 404 -> non-transient -> rollback & return error
        const err404 = (await repoGraph.transaction("tx1").update((tx) => ({ ...tx, amount: 404 }))) as RepoError;
        expect(err404.status).toBe(404);
        expect(err404.isTransient).toBe(false);
        expect(repoGraph.meta.pendingChanges().length).toBe(0);

        // 503 -> transient -> queue & return error
        const err503 = (await repoGraph.transaction("tx1").update((tx) => ({ ...tx, amount: 503 }))) as RepoError;
        expect(err503.status).toBe(503);
        expect(err503.isTransient).toBe(true);
        expect(repoGraph.meta.pendingChanges().length).toBe(1);
    });

    it("supports custom isTransientError predicate in ValidRepo options", async () => {
        const repo = {
            isTransientError: (err: RepoError) => err.code === "RETRY_ME",
            transaction: {
                update: async (data: Transaction) => {
                    return { message: "Custom failure", code: "RETRY_ME" } as RepoError;
                },
            },
        } as const satisfies ValidRepo<CustomGraph>;

        type CustomRepoGraphDef = RepoGraphDef<Schema, typeof edges, typeof repo>;
        const repoGraph = createGraph<CustomRepoGraphDef>({
            entities: structuredClone(baseEntities),
            edges,
            repo,
        });

        const err = (await repoGraph.transaction("tx1").update((tx) => ({ ...tx, amount: 777 }))) as RepoError;
        expect(err.isTransient).toBe(true);
        expect(repoGraph.meta.pendingChanges().length).toBe(1);
    });
});
