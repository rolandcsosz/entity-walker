import { describe, it, expect } from "vitest";
import { createGraph, RepoError, RepoGraphDef, GraphEdges, ValidRepo, ValidSchema, GraphDef } from "../../src";
import { baseEntities } from "../shared";
import { CustomGraph, Schema, edges } from "../types";

type ErrSchema = ValidSchema<{
    coupon: { id: string; code: string; pct: number };
    chat: { id: string; message: string };
    job: { id: string; status: number; error?: string };
}>;
const noEdges = {} as const satisfies GraphEdges<ErrSchema>;
type ErrGraph = GraphDef<ErrSchema, typeof noEdges>;

function makeErrGraph<A extends ValidRepo<ErrGraph>>(repo: A) {
    type Def = RepoGraphDef<ErrSchema, typeof noEdges, A>;
    return createGraph<Def>({ entities: {}, edges: noEdges, repo });
}

function makeTxGraph<A extends ValidRepo<CustomGraph>>(repo: A) {
    type Def = RepoGraphDef<Schema, typeof edges, A>;
    return createGraph<Def>({ entities: structuredClone(baseEntities), edges, repo });
}

describe("successful payloads are never mistaken for errors", () => {
    it("loads an entity that has a `code` field", async () => {
        const g = makeErrGraph({
            coupon: { read: async (id: string) => ({ id, code: "SAVE10", pct: 10 }) },
        });
        const node = await g.coupon("c1").load();
        expect("message" in node).toBe(false);
        expect(g.coupon("c1").value()).toEqual({ id: "c1", code: "SAVE10", pct: 10 });
    });

    it("loads an entity that has a `message` field", async () => {
        const g = makeErrGraph({
            chat: { read: async (id: string) => ({ id, message: "hello" }) },
        });
        await g.chat("m1").load();
        expect(g.chat("m1").value()).toEqual({ id: "m1", message: "hello" });
    });

    it("loads an entity that has numeric `status` and an `error` field", async () => {
        const g = makeErrGraph({
            job: { read: async (id: string) => ({ id, status: 500, error: "job failed on the worker" }) },
        });
        await g.job("j1").load();
        expect(g.job("j1").value()).toEqual({ id: "j1", status: 500, error: "job failed on the worker" });
    });

    it("creates an entity that has a `message` field", async () => {
        const g = makeErrGraph({
            chat: { create: async (data: any) => ({ id: "srv1", message: data.message }) },
        });
        const node = await g.createChat({ message: "hi" });
        expect(node.value()).toEqual({ id: "srv1", message: "hi" });
        expect(g.meta.pendingChanges()).toHaveLength(0);
    });

    it("updates an entity that has a `code` field and keeps the server response", async () => {
        const g = makeErrGraph({
            coupon: { update: async (data: any) => ({ ...data, pct: 99 }) },
        });
        g.meta.sync({ coupon: [{ id: "c1", code: "A", pct: 1 }] });
        const res = await g.coupon("c1").update((c) => ({ ...c, code: "B" }));
        expect(res).toEqual({ id: "c1", code: "B", pct: 99 });
        expect(g.coupon("c1").value()).toEqual({ id: "c1", code: "B", pct: 99 });
        expect(g.meta.pendingChanges()).toHaveLength(0);
    });

    it("loads lists of such entities", async () => {
        const g = makeErrGraph({
            chat: {
                list: async () => [
                    { id: "m1", message: "a" },
                    { id: "m2", message: "b" },
                ],
            },
        });
        const list = await g.chatNodes().load();
        expect("message" in list).toBe(false);
        expect(list.ids()).toEqual(["m1", "m2"]);
    });
});

describe("error-shaped results are still errors", () => {
    it("returned { message, status: 4xx } is a non-transient error that rolls back", async () => {
        const g = makeTxGraph({
            transaction: { update: async () => ({ message: "Not found", status: 404 }) as RepoError },
        });
        const err = (await g.transaction("tx1").update((t) => ({ ...t, amount: 1 }))) as RepoError;
        expect(err.status).toBe(404);
        expect(err.isTransient).toBe(false);
        expect(g.transaction("tx1").value()?.amount).toBeUndefined();
        expect(g.meta.pendingChanges()).toHaveLength(0);
    });

    it("returned status-only object is an error", async () => {
        const g = makeTxGraph({
            transaction: { update: async () => ({ status: 503 }) as RepoError },
        });
        const err = (await g.transaction("tx1").update((t) => ({ ...t, amount: 1 }))) as RepoError;
        expect(err.isTransient).toBe(true);
        expect(g.meta.pendingChanges()).toHaveLength(1);
    });

    it("returned error object with extra custom fields is exposed through err.raw", async () => {
        const g = makeTxGraph({
            isTransientError: (err) => err.raw?.retryable === true,
            transaction: { update: async () => ({ message: "busy", retryable: true }) as unknown as RepoError },
        });
        const err = (await g.transaction("tx1").update((t) => ({ ...t, amount: 1 }))) as RepoError;
        expect(err.isTransient).toBe(true);
    });

    it("a returned Error instance is an error", async () => {
        const g = makeTxGraph({
            transaction: { update: async () => new Error("nope") as unknown as RepoError },
        });
        const err = (await g.transaction("tx1").update((t) => ({ ...t, amount: 1 }))) as RepoError;
        expect(err.message).toBe("nope");
    });
});

describe("thrown errors without a status are not transient by default", () => {
    it("a plain thrown Error rolls back and is not queued for retry", async () => {
        const g = makeTxGraph({
            transaction: {
                update: async () => {
                    throw new Error("validation failed: amount must be negative");
                },
            },
        });
        const err = (await g.transaction("tx1").update((t) => ({ ...t, amount: 5 }))) as RepoError;
        expect(err.message).toContain("validation failed");
        expect(err.isTransient).toBe(false);
        expect(g.meta.pendingChanges()).toHaveLength(0);
        expect(g.transaction("tx1").value()?.amount).toBeUndefined();
    });

    it("a plain thrown Error on create is returned and nothing is queued", async () => {
        const g = makeTxGraph({
            transaction: {
                create: async () => {
                    throw new Error("duplicate key");
                },
            },
        });
        const res = await g.createTransaction({ subcategoryId: "sub1" });
        expect((res as unknown as RepoError).isTransient).toBe(false);
        expect(g.meta.pendingChanges()).toHaveLength(0);
    });

    it("network-looking thrown errors are still transient and queued", async () => {
        const g = makeTxGraph({
            transaction: {
                update: async () => {
                    throw new TypeError("Failed to fetch");
                },
            },
        });
        const err = (await g.transaction("tx1").update((t) => ({ ...t, amount: 5 }))) as RepoError;
        expect(err.isTransient).toBe(true);
        expect(g.meta.pendingChanges()).toHaveLength(1);
        expect(g.transaction("tx1").value()?.amount).toBe(5);
    });

    it("thrown errors carrying a 5xx status are transient, 4xx are not", async () => {
        const fail = (status: number) => () => {
            throw Object.assign(new Error("request failed"), { status });
        };
        const g503 = makeTxGraph({ transaction: { update: async () => fail(503)() } });
        const g422 = makeTxGraph({ transaction: { update: async () => fail(422)() } });
        const e503 = (await g503.transaction("tx1").update((t) => ({ ...t, amount: 1 }))) as RepoError;
        const e422 = (await g422.transaction("tx1").update((t) => ({ ...t, amount: 1 }))) as RepoError;
        expect(e503.isTransient).toBe(true);
        expect(e422.isTransient).toBe(false);
    });

    it("an explicit isTransient on a thrown error is respected", async () => {
        const g = makeTxGraph({
            transaction: {
                update: async () => {
                    throw Object.assign(new Error("try again later"), { isTransient: true });
                },
            },
        });
        const err = (await g.transaction("tx1").update((t) => ({ ...t, amount: 1 }))) as RepoError;
        expect(err.isTransient).toBe(true);
    });
});
