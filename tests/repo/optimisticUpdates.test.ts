import { describe, it, expect } from "vitest";
import { createGraph, RepoError, RepoGraphDef, RepoGraphEvent, ValidRepo } from "../../src";
import { baseEntities } from "../shared";
import { CustomGraph, Schema, Transaction, edges } from "../types";

function makeGraph<A extends ValidRepo<CustomGraph>>(repo: A) {
    type Def = RepoGraphDef<Schema, typeof edges, A>;
    return createGraph<Def>({ entities: structuredClone(baseEntities), edges, repo });
}

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("optimistic update", () => {
    it("is visible in the graph before the server answers", async () => {
        const gate = deferred();
        const g = makeGraph({
            transaction: {
                update: async (data: Transaction) => {
                    await gate.promise;
                    return data;
                },
            },
        });

        const pending = g.transaction("tx1").update((t) => ({ ...t, amount: 42 }));
        await tick();
        expect(g.transaction("tx1").value()?.amount).toBe(42);

        gate.resolve();
        await pending;
        expect(g.transaction("tx1").value()?.amount).toBe(42);
    });

    it("updates reverse lookups immediately", async () => {
        const gate = deferred();
        const g = makeGraph({
            transaction: {
                update: async (data: Transaction) => {
                    await gate.promise;
                    return data;
                },
            },
        });

        const pending = g.transaction("tx1").update((t) => ({ ...t, subcategoryId: "sub2" }));
        await tick();
        expect(g.subcategory("sub2").transactionNodes().ids().sort()).toEqual(["tx1", "tx2"]);
        expect(g.subcategory("sub1").transactionNodes().ids()).toEqual(["tx3"]);
        gate.resolve();
        await pending;
    });

    it("rolls back only that entity when the server rejects it permanently", async () => {
        const gate = deferred();
        const g = makeGraph({
            transaction: {
                update: async () => {
                    await gate.promise;
                    return { message: "Validation error", status: 422 } as RepoError;
                },
            },
        });
        const events: RepoGraphEvent[] = [];
        g.meta.subscribe((e) => events.push(e));

        const pending = g.transaction("tx1").update((t) => ({ ...t, amount: 42 }));
        await tick();
        expect(g.transaction("tx1").value()?.amount).toBe(42);

        gate.resolve();
        const err = (await pending) as RepoError;

        expect(err.status).toBe(422);
        expect(g.transaction("tx1").value()?.amount).toBeUndefined();
        expect(g.meta.pendingChanges()).toHaveLength(0);
        expect(events.some((e) => e.type === "rollback")).toBe(true);
        // listeners that only watch "change" are told the graph changed back
        expect(events[events.length - 1]).toMatchObject({ type: "change", op: "rollback" });
    });

    it("keeps the change and queues it when the failure is transient", async () => {
        const g = makeGraph({
            transaction: { update: async () => ({ message: "Offline", isTransient: true }) as RepoError },
        });
        await g.transaction("tx1").update((t) => ({ ...t, amount: 7 }));
        expect(g.transaction("tx1").value()?.amount).toBe(7);
        expect(g.meta.pendingChanges()).toHaveLength(1);
    });

    it("does not undo a newer edit when an older request fails", async () => {
        const gate = deferred();
        let calls = 0;
        const g = makeGraph({
            transaction: {
                update: async (data: Transaction) => {
                    calls++;
                    if (calls === 1) {
                        await gate.promise;
                        return { message: "Rejected", status: 400 } as RepoError;
                    }
                    return data;
                },
            },
        });

        const first = g.transaction("tx1").update((t) => ({ ...t, amount: 1 }));
        await tick();
        await g.transaction("tx1").update((t) => ({ ...t, amount: 2 }));
        gate.resolve();
        await first;

        expect(g.transaction("tx1").value()?.amount).toBe(2);
    });

    it("accepts a partial entity from the callback and keeps the other fields", async () => {
        const g = makeGraph({ transaction: { update: async (data: Transaction) => data } });
        await g.transaction("tx1").update(() => ({ amount: 9 }));
        expect(g.transaction("tx1").value()).toEqual({ id: "tx1", subcategoryId: "sub1", amount: 9 });
    });

    it("never changes the id", async () => {
        const g = makeGraph({ transaction: { update: async (data: Transaction) => data } });
        await g.transaction("tx1").update((t) => ({ ...t, id: "other", amount: 3 }));
        expect(g.transaction("tx1").value()?.amount).toBe(3);
        expect(g.transaction("other").exists()).toBe(false);
    });

    it("applies the server's version of the entity when it differs", async () => {
        const g = makeGraph({
            transaction: { update: async (data: Transaction) => ({ ...data, amount: (data.amount ?? 0) + 1000 }) },
        });
        const res = await g.transaction("tx1").update((t) => ({ ...t, amount: 1 }));
        expect(res).toMatchObject({ amount: 1001 });
        expect(g.transaction("tx1").value()?.amount).toBe(1001);
    });

    it("returns an error for a missing node without calling the server", async () => {
        let called = false;
        const g = makeGraph({
            transaction: {
                update: async (data: Transaction) => {
                    called = true;
                    return data;
                },
            },
        });
        const res = (await g.transaction("nope").update((t) => t)) as unknown as RepoError;
        expect(res.message).toContain("does not exist");
        expect(called).toBe(false);
    });
});

describe("optimistic delete", () => {
    it("removes the entity before the server answers", async () => {
        const gate = deferred();
        const g = makeGraph({
            transaction: {
                delete: async () => {
                    await gate.promise;
                },
            },
        });
        const pending = g.transaction("tx2").delete();
        await tick();
        expect(g.transaction("tx2").exists()).toBe(false);
        expect(g.subcategory("sub2").transactionNodes().ids()).toEqual([]);
        gate.resolve();
        await pending;
        expect(g.transaction("tx2").exists()).toBe(false);
    });

    it("restores the entity when the server rejects the delete permanently", async () => {
        const gate = deferred();
        const g = makeGraph({
            transaction: {
                delete: async () => {
                    await gate.promise;
                    return { message: "Forbidden", status: 403 } as RepoError;
                },
            },
        });
        const pending = g.transaction("tx2").delete();
        await tick();
        expect(g.transaction("tx2").exists()).toBe(false);

        gate.resolve();
        const err = (await pending) as RepoError;
        expect(err.status).toBe(403);
        expect(g.transaction("tx2").value()).toEqual({ id: "tx2", subcategoryId: "sub2" });
        expect(g.subcategory("sub2").transactionNodes().ids()).toEqual(["tx2"]);
        expect(g.meta.pendingChanges()).toHaveLength(0);
    });

    it("keeps the entity deleted and queues the delete when the failure is transient", async () => {
        const g = makeGraph({
            transaction: { delete: async () => ({ message: "Offline", isTransient: true }) as RepoError },
        });
        await g.transaction("tx2").delete();
        expect(g.transaction("tx2").exists()).toBe(false);
        expect(g.meta.pendingChanges()).toMatchObject([{ op: "delete", entityType: "transaction", entityId: "tx2" }]);
    });
});

describe("concurrent operations do not overwrite each other", () => {
    it("two overlapping updates of different entities both persist (slow first)", async () => {
        const gates = { tx1: deferred(), tx2: deferred() };
        const g = makeGraph({
            transaction: {
                update: async (data: Transaction) => {
                    await gates[data.id as "tx1" | "tx2"].promise;
                    return data;
                },
            },
        });
        const a = g.transaction("tx1").update((t) => ({ ...t, amount: 1 }));
        const b = g.transaction("tx2").update((t) => ({ ...t, amount: 2 }));
        await tick();

        gates.tx2.resolve();
        await b;
        gates.tx1.resolve();
        await a;

        expect(g.transaction("tx1").value()?.amount).toBe(1);
        expect(g.transaction("tx2").value()?.amount).toBe(2);
    });

    it("two overlapping updates of different entities both persist (fast first)", async () => {
        const gates = { tx1: deferred(), tx2: deferred() };
        const g = makeGraph({
            transaction: {
                update: async (data: Transaction) => {
                    await gates[data.id as "tx1" | "tx2"].promise;
                    return data;
                },
            },
        });
        const a = g.transaction("tx1").update((t) => ({ ...t, amount: 1 }));
        const b = g.transaction("tx2").update((t) => ({ ...t, amount: 2 }));
        await tick();

        gates.tx1.resolve();
        await a;
        gates.tx2.resolve();
        await b;

        expect(g.transaction("tx1").value()?.amount).toBe(1);
        expect(g.transaction("tx2").value()?.amount).toBe(2);
    });

    it("a failed update does not revert a successful concurrent update of another entity", async () => {
        const gates = { tx1: deferred(), tx2: deferred() };
        const g = makeGraph({
            transaction: {
                update: async (data: Transaction) => {
                    await gates[data.id as "tx1" | "tx2"].promise;
                    return data.id === "tx1" ? ({ message: "Rejected", status: 400 } as RepoError) : data;
                },
            },
        });
        const a = g.transaction("tx1").update((t) => ({ ...t, amount: 1 }));
        const b = g.transaction("tx2").update((t) => ({ ...t, amount: 2 }));
        await tick();
        gates.tx2.resolve();
        await b;
        gates.tx1.resolve();
        await a;

        expect(g.transaction("tx1").value()?.amount).toBeUndefined();
        expect(g.transaction("tx2").value()?.amount).toBe(2);
    });

    it("data synced while an update is in flight is not overwritten when the update finishes", async () => {
        const gate = deferred();
        const g = makeGraph({
            transaction: {
                update: async (data: Transaction) => {
                    await gate.promise;
                    return data;
                },
            },
        });
        const pending = g.transaction("tx1").update((t) => ({ ...t, amount: 1 }));
        await tick();

        g.meta.sync(
            {
                mainCategory: [{ id: "cat1", name: "Renamed", expenseTypeId: "et1", incomeTypeId: "it1" }],
                transaction: [{ id: "tx4", subcategoryId: "sub1" }],
            },
            { mode: "merge" },
        );
        gate.resolve();
        await pending;

        expect(g.mainCategory("cat1").value()?.name).toBe("Renamed");
        expect(g.transaction("tx4").exists()).toBe(true);
        expect(g.transaction("tx1").value()?.amount).toBe(1);
    });

    it("an explicit repo transaction commit keeps unrelated changes made in the meantime", async () => {
        const g = makeGraph({
            transaction: { update: async (data: Transaction) => data },
        });
        const tx = g.meta.beginTransaction();
        await tx.transaction("tx1").update((t) => ({ ...t, amount: 1 }));

        await g.transaction("tx2").update((t) => ({ ...t, amount: 2 }));
        g.meta.sync({ mainCategory: [{ id: "cat3", name: "Changed" }] }, { mode: "merge" });

        const res = await tx.commit();
        expect(res.success).toBe(true);
        expect(g.transaction("tx1").value()?.amount).toBe(1);
        expect(g.transaction("tx2").value()?.amount).toBe(2);
        expect(g.mainCategory("cat3").value()?.name).toBe("Changed");
    });
});
