import { describe, it, expect } from "vitest";
import { createGraph, createNonProxyGraph, GraphDef, GraphEdges, ValidSchema } from "../../src";
import { baseEntities } from "../shared";
import { CustomGraph, edges } from "../types";

// Numeric ids that collide across entity types (cat 1 / tx 1) used to corrupt the reverse index on delete and
// made cascade deletes and orphan detection compare strings with numbers.
type NumSchema = ValidSchema<{
    cat: { id: number; name: string };
    sub: { id: number; catId: number };
    tx: { id: number; subId: number };
}>;

const numEdges = {
    sub: { cat: { bidirectional: true, resolve: (s) => s.catId } },
    tx: { sub: { bidirectional: true, resolve: (t) => t.subId } },
} as const satisfies GraphEdges<NumSchema>;

type NumGraph = GraphDef<NumSchema, typeof numEdges>;

const numEntities = () => ({
    cat: [
        { id: 1, name: "one" },
        { id: 2, name: "two" },
    ],
    sub: [
        { id: 1, catId: 2 },
        { id: 2, catId: 2 },
        { id: 3, catId: 1 },
    ],
    tx: [
        { id: 1, subId: 2 },
        { id: 2, subId: 2 },
        { id: 3, subId: 3 },
    ],
});

describe("numeric ids across entity types", () => {
    describe("proxy graph", () => {
        it("deleting an entity does not remove same-numbered entities of other types from reverse lookups", () => {
            const g = createGraph<NumGraph>({ entities: numEntities(), edges: numEdges });
            expect(g.cat(2).subNodes().ids()).toEqual([1, 2]);

            g.cat(1).delete();

            expect(g.cat(2).subNodes().ids()).toEqual([1, 2]);
            expect(g.sub(2).txNodes().ids()).toEqual([1, 2]);
        });

        it("deleting a source entity removes it from the reverse lookup of its target only", () => {
            const g = createGraph<NumGraph>({ entities: numEntities(), edges: numEdges });
            g.sub(1).delete();
            expect(g.cat(2).subNodes().ids()).toEqual([2]);
            expect(g.cat(1).subNodes().ids()).toEqual([3]);
        });

        it("re-creating a deleted entity restores reverse lookups from entities that still point at it", () => {
            const g = createGraph<NumGraph>({ entities: numEntities(), edges: numEdges });
            g.cat(2).delete();
            expect(g.cat(2).subNodes().ids()).toEqual([]);
            g.createCat({ id: 2, name: "two again" });
            expect(g.cat(2).subNodes().ids()).toEqual([1, 2]);
        });

        it("deleteCascade follows numeric foreign keys through multiple levels", () => {
            const g = createGraph<NumGraph>({ entities: numEntities(), edges: numEdges });
            g.cat(2).deleteCascade();

            expect(g.cat(2).exists()).toBe(false);
            expect(g.sub(1).exists()).toBe(false);
            expect(g.sub(2).exists()).toBe(false);
            expect(g.tx(1).exists()).toBe(false);
            expect(g.tx(2).exists()).toBe(false);
            // unrelated branch survives
            expect(g.cat(1).exists()).toBe(true);
            expect(g.sub(3).exists()).toBe(true);
            expect(g.tx(3).exists()).toBe(true);
        });

        it("info() only reports really unreferenced entities as orphans when ids are numeric", () => {
            const g = createGraph<NumGraph>({ entities: numEntities(), edges: numEdges });
            const info = g.meta.info();
            // sub 1 is the only entity nothing points at; every cat and the other subs are referenced
            expect(info.orphanEntities).toEqual({ sub: ["1"] });
            expect(info.missingEntities).toEqual([]);

            g.createCat({ id: 9, name: "lonely" });
            expect(g.meta.info().orphanEntities).toEqual({ sub: ["1"], cat: ["9"] });
        });
    });

    describe("non-proxy graph", () => {
        const make = () => createNonProxyGraph<NumGraph>({ entities: numEntities(), edges: numEdges }) as any;

        it("deleting an entity does not remove same-numbered entities of other types from reverse lookups", () => {
            const g = make();
            expect(g.to("cat", 2).to("subNodes").ids()).toEqual([1, 2]);
            g.to("cat", 1).delete();
            expect(g.to("cat", 2).to("subNodes").ids()).toEqual([1, 2]);
            expect(g.to("sub", 2).to("txNodes").ids()).toEqual([1, 2]);
        });

        it("deleteCascade follows numeric foreign keys", () => {
            const g = make();
            g.to("cat", 2).deleteCascade();
            expect(g.to("cat", 2).exists()).toBe(false);
            expect(g.to("sub", 1).exists()).toBe(false);
            expect(g.to("tx", 2).exists()).toBe(false);
            expect(g.to("cat", 1).exists()).toBe(true);
            expect(g.to("tx", 3).exists()).toBe(true);
        });

        it("info() only reports really unreferenced entities as orphans when ids are numeric", () => {
            const g = make();
            expect(g.meta.info().orphanEntities).toEqual({ sub: ["1"] });
        });
    });
});

describe("transactions only apply what they changed", () => {
    const makeProxy = () => createGraph<CustomGraph>({ entities: structuredClone(baseEntities), edges });
    const makeNonProxy = () => createNonProxyGraph<CustomGraph>({ entities: structuredClone(baseEntities), edges });

    it("proxy: commit keeps changes made to the live graph after the transaction began", () => {
        const g = makeProxy();
        const tx = g.meta.beginTransaction();

        tx.transaction("tx1").update((t) => ({ ...t, amount: 1 }));
        // unrelated live change while the transaction is open
        g.transaction("tx2").update((t) => ({ ...t, amount: 22 }));
        g.createTransaction({ id: "tx9", subcategoryId: "sub1" });
        g.transaction("tx3").delete();

        tx.commit();

        expect(g.transaction("tx1").value()?.amount).toBe(1);
        expect(g.transaction("tx2").value()?.amount).toBe(22);
        expect(g.transaction("tx9").exists()).toBe(true);
        expect(g.transaction("tx3").exists()).toBe(false);
    });

    it("proxy: commit applies updates, creates and deletes made inside the transaction", () => {
        const g = makeProxy();
        const tx = g.meta.beginTransaction();

        tx.transaction("tx1").update((t) => ({ ...t, amount: 5 }));
        tx.createTransaction({ id: "txNew", subcategoryId: "sub2" });
        tx.transaction("tx2").delete();

        // nothing visible before commit
        expect(g.transaction("tx1").value()?.amount).toBeUndefined();
        expect(g.transaction("txNew").exists()).toBe(false);
        expect(g.transaction("tx2").exists()).toBe(true);

        tx.commit();

        expect(g.transaction("tx1").value()?.amount).toBe(5);
        expect(g.transaction("txNew").exists()).toBe(true);
        expect(g.transaction("tx2").exists()).toBe(false);
        // reverse index was kept consistent
        expect(g.subcategory("sub2").transactionNodes().ids()).toEqual(["txNew"]);
        expect(g.subcategory("sub1").transactionNodes().ids().sort()).toEqual(["tx1", "tx3"]);
    });

    it("proxy: rollback leaves the live graph untouched", () => {
        const g = makeProxy();
        const tx = g.meta.beginTransaction();
        tx.transaction("tx1").update((t) => ({ ...t, amount: 5 }));
        g.transaction("tx2").update((t) => ({ ...t, amount: 22 }));
        tx.rollback();
        tx.commit(); // no-op after rollback
        expect(g.transaction("tx1").value()?.amount).toBeUndefined();
        expect(g.transaction("tx2").value()?.amount).toBe(22);
    });

    it("proxy: two overlapping transactions on different entities both survive", () => {
        const g = makeProxy();
        const a = g.meta.beginTransaction();
        const b = g.meta.beginTransaction();
        a.transaction("tx1").update((t) => ({ ...t, amount: 1 }));
        b.transaction("tx2").update((t) => ({ ...t, amount: 2 }));
        a.commit();
        b.commit();
        expect(g.transaction("tx1").value()?.amount).toBe(1);
        expect(g.transaction("tx2").value()?.amount).toBe(2);
    });

    it("proxy: when both touch the same entity the committing transaction wins", () => {
        const g = makeProxy();
        const tx = g.meta.beginTransaction();
        tx.transaction("tx1").update((t) => ({ ...t, amount: 1 }));
        g.transaction("tx1").update((t) => ({ ...t, amount: 2 }));
        tx.commit();
        expect(g.transaction("tx1").value()?.amount).toBe(1);
    });

    it("non-proxy: commit keeps changes made to the live graph after the transaction began", () => {
        const g = makeNonProxy();
        const tx = g.meta.beginTransaction();

        tx.to("transaction", "tx1").update((t: any) => ({ ...t, amount: 1 }));
        g.to("transaction", "tx2").update((t: any) => ({ ...t, amount: 22 }));
        g.create("transaction", { id: "tx9", subcategoryId: "sub1" });
        g.to("transaction", "tx3").delete();

        tx.commit();

        expect(g.to("transaction", "tx1").value()?.amount).toBe(1);
        expect(g.to("transaction", "tx2").value()?.amount).toBe(22);
        expect(g.to("transaction", "tx9").exists()).toBe(true);
        expect(g.to("transaction", "tx3").exists()).toBe(false);
    });

    it("non-proxy: rollback leaves the live graph untouched", () => {
        const g = makeNonProxy();
        const tx = g.meta.beginTransaction();
        tx.to("transaction", "tx1").update((t: any) => ({ ...t, amount: 5 }));
        tx.rollback();
        tx.commit();
        expect(g.to("transaction", "tx1").value()?.amount).toBeUndefined();
    });
});
