import { describe, it, expect } from "vitest";
import { createGraph, RepoGraphDef, ValidRepo } from "../../src";
import { baseEntities } from "../shared";
import { CustomGraph, Schema, Transaction, edges } from "../types";

function makeGraph<A extends ValidRepo<CustomGraph>>(repo: A) {
    type Def = RepoGraphDef<Schema, typeof edges, A>;
    return createGraph<Def>({ entities: structuredClone(baseEntities), edges, repo });
}

const plainGraph = () => makeGraph({});

describe("repo node", () => {
    it("valueOrThrow returns the entity", () => {
        expect(plainGraph().transaction("tx1").valueOrThrow()).toEqual({ id: "tx1", subcategoryId: "sub1" });
    });

    it("valueOrThrow throws a descriptive error for a missing entity", () => {
        expect(() => plainGraph().transaction("nope").valueOrThrow()).toThrow(/does not exist/);
    });

    it("valueOrThrow throws for a traversal that led to nothing", () => {
        expect(() => plainGraph().mainCategory("cat3").expenseType().valueOrThrow()).toThrow(/missing entity/);
    });

    it("exposes path() and info()", () => {
        const node = plainGraph().transaction("tx1").subcategory().mainCategory();
        expect(node.path()).toEqual(["transaction(tx1)", "subcategory(sub1)", "mainCategory(cat1)"]);
        expect(node.info()).toMatchObject({ type: "mainCategory", id: "cat1", exists: true });
    });

    it("does not pretend that unknown properties are relations", () => {
        const node: any = plainGraph().transaction("tx1");
        expect(node.bogus).toBeUndefined();
        expect(typeof node.subcategory).toBe("function");
    });

    it("traverses forward relations as repo nodes", () => {
        const node = plainGraph().transaction("tx1").subcategory();
        expect(node.value()?.name).toBe("sub1");
        expect(typeof node.update).toBe("function");
        expect(typeof node.load).toBe("function");
    });
});

describe("repo node list", () => {
    it("where filters by entity", () => {
        const list = plainGraph()
            .transactionNodes()
            .where((t) => t.subcategoryId === "sub1");
        expect(list.ids()).toEqual(["tx1", "tx3"]);
        expect(list.map((n) => n.value()?.id)).toEqual(["tx1", "tx3"]);
    });

    it("where returns an repo list whose items are repo nodes", async () => {
        let updated: Transaction | undefined;
        const g = makeGraph({
            transaction: {
                update: async (data: Transaction) => {
                    updated = data;
                    return data;
                },
            },
        });
        const [first] = g.transactionNodes().where((t) => t.id === "tx2");
        await first.update((t) => ({ ...t, amount: 5 }));
        expect(updated).toMatchObject({ id: "tx2", amount: 5 });
    });

    it("whereNode hands repo nodes to the predicate", () => {
        const list = plainGraph()
            .transactionNodes()
            .whereNode((n) => n.subcategory().value()?.name === "sub2");
        expect(list.ids()).toEqual(["tx2"]);
    });

    it("select, first, findEntity and findNode", () => {
        const list = plainGraph().transactionNodes();
        expect(list.select((t) => t.id)).toEqual(["tx1", "tx2", "tx3"]);
        expect(list.first()?.id).toBe("tx1");
        expect(list.findEntity((t) => t.id === "tx3")?.subcategoryId).toBe("sub1");
        const found = list.findNode((t) => t.id === "tx2");
        expect(found?.value()?.id).toBe("tx2");
        expect(typeof found?.update).toBe("function");
        expect(list.findNode((t) => t.id === "missing")).toBeUndefined();
    });

    it("isEmpty / isNotEmpty reflect filtering", () => {
        const list = plainGraph().transactionNodes();
        expect(list.isNotEmpty()).toBe(true);
        expect(list.where(() => false).isEmpty()).toBe(true);
        expect(list.where(() => false).isNotEmpty()).toBe(false);
    });

    it("intersect accepts ids, entities and other repo lists", () => {
        const g = plainGraph();
        expect(g.transactionNodes().intersect(["tx1", "tx2"]).ids()).toEqual(["tx1", "tx2"]);
        expect(
            g
                .transactionNodes()
                .intersect([{ id: "tx3", subcategoryId: "sub1" }])
                .ids(),
        ).toEqual(["tx3"]);
        const other = g.transactionNodes().where((t) => t.subcategoryId === "sub2");
        expect(g.transactionNodes().intersect(other).ids()).toEqual(["tx2"]);
    });

    it("unique removes duplicates produced by traversal", () => {
        const g = plainGraph();
        const subs = g.transactionNodes().subcategoryNodes();
        expect(subs.ids()).toEqual(["sub1", "sub2", "sub1"]);
        expect(subs.unique().ids()).toEqual(["sub1", "sub2"]);
    });

    it("with passes the repo list and returns the callback's value", () => {
        const g = plainGraph();
        const count = g.transactionNodes().with((l) => l.ids().length);
        expect(count).toBe(3);
        const filtered = g.transactionNodes().with((l) => l.where((t) => t.id === "tx1"));
        expect(typeof filtered.load).toBe("function");
    });

    it("traverses forward relations across a list", () => {
        const g = plainGraph();
        expect(g.transactionNodes().subcategoryNodes().mainCategoryNodes().unique().ids()).toEqual(["cat1"]);
    });

    it("traverses reverse relations across a list", () => {
        const g = plainGraph();
        const txs = g
            .mainCategoryNodes()
            .where((c) => c.id === "cat1")
            .subcategoryNodes()
            .transactionNodes();
        expect(txs.ids().sort()).toEqual(["tx1", "tx2", "tx3"]);
    });

    it("list traversal results are repo lists (they can load)", () => {
        const subs = plainGraph().transactionNodes().subcategoryNodes();
        expect(typeof subs.load).toBe("function");
        expect(typeof subs[0].update).toBe("function");
    });

    it("scoped and resetScope keep working through the repo list", () => {
        const g = plainGraph();
        const scoped = g
            .transactionNodes()
            .where((t) => t.id === "tx1")
            .scoped();
        // traversing back down only yields the scoped transactions
        const back = scoped.subcategoryNodes().transactionNodes();
        expect(back.ids().sort()).toEqual(["tx1"]);
        expect(back.resetScope().ids().length).toBeGreaterThan(0);
        expect(scoped.info().scope).toEqual({ transaction: ["tx1"] });
    });

    it("loading a list returns a list that supports the full API", async () => {
        const g = makeGraph({
            transaction: {
                list: async () => [
                    { id: "tx10", subcategoryId: "sub1", amount: 1 },
                    { id: "tx11", subcategoryId: "sub2", amount: 2 },
                ],
            },
        });
        const loaded = await g.transactionNodes().load();
        expect("message" in loaded).toBe(false);
        const big = loaded.where((t) => (t.amount ?? 0) > 1);
        expect(big.ids()).toEqual(["tx11"]);
        expect(big.subcategoryNodes().ids()).toEqual(["sub2"]);
    });

    it("loading a cached list again still returns a full repo list", async () => {
        let calls = 0;
        const g = makeGraph({
            transaction: {
                list: async () => {
                    calls++;
                    return [{ id: "tx10", subcategoryId: "sub1" }];
                },
            },
        });
        await g.transactionNodes().load();
        const again = await g.transactionNodes().load();
        expect(calls).toBe(1);
        expect(again.where((t) => t.id === "tx10").ids()).toEqual(["tx10"]);
    });
});
