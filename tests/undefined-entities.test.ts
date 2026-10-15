import { describe, it, expect } from "vitest";
import { createGraph } from "../src/index";
import { createRepoGraph } from "../src/repo";
import { CustomGraph, edges } from "./types";
import { baseEntities } from "./shared";

describe("Undefined Entities Support", () => {
    describe("Proxy Graph (createGraph)", () => {
        it("allows omitting entities in config", () => {
            const graph = createGraph<CustomGraph>({ edges });

            const txNodes = graph.transactionNodes();
            expect(txNodes.isEmpty()).toBe(true);
            expect(txNodes.entities()).toEqual([]);
            expect(txNodes.length).toBe(0);

            const txNode = graph.transaction("tx1");
            expect(txNode.exists()).toBe(false);
            expect(txNode.value()).toBeUndefined();
        });

        it("allows passing entities as undefined", () => {
            const graph = createGraph<CustomGraph>({ entities: undefined, edges });

            expect(graph.transactionNodes().isEmpty()).toBe(true);
            expect(graph.subcategoryNodes().isEmpty()).toBe(true);

            expect(graph.transaction("tx1").exists()).toBe(false);
        });

        it("supports update and delete on entities that arrived via sync when no entities were given", () => {
            const graph = createGraph<CustomGraph>({ edges });

            // data that did not exist at construction time (e.g. loaded from a repository later)
            graph.meta.sync({ transaction: [{ id: "tx1", subcategoryId: "sub1", amount: 1 }] }, { mode: "merge" });

            graph.transaction("tx1").update((t) => ({ ...t, amount: 2 }));
            expect(graph.transaction("tx1").value()?.amount).toBe(2);
            expect(graph.transactionNodes().entities()).toEqual([{ id: "tx1", subcategoryId: "sub1", amount: 2 }]);

            graph.transaction("tx1").delete();
            expect(graph.transaction("tx1").exists()).toBe(false);
            expect(graph.transactionNodes().isEmpty()).toBe(true);
        });

        it("supports update and delete on entities created when no entities were given", () => {
            const graph = createGraph<CustomGraph>({ edges });

            const node = graph.createTransaction({ id: "tx9", subcategoryId: "sub1" });
            node.update((t) => ({ ...t, amount: 5 }));
            expect(graph.transaction("tx9").value()?.amount).toBe(5);

            graph.transaction("tx9").delete();
            expect(graph.transaction("tx9").exists()).toBe(false);
        });

        it("allows partial entities mapping (some entity keys omitted/undefined)", () => {
            const graph = createGraph<CustomGraph>({
                entities: {
                    subcategory: structuredClone(baseEntities.subcategory),
                },
                edges,
            });

            expect(graph.subcategoryNodes().length).toBe(baseEntities.subcategory.length);
            expect(graph.transactionNodes().isEmpty()).toBe(true);
            expect(graph.transactionNodes().entities()).toEqual([]);

            const subNode = graph.subcategory("sub1");
            expect(subNode.exists()).toBe(true);
            expect(subNode.transactionNodes().isEmpty()).toBe(true);
            expect(subNode.transactionNodes().entities()).toEqual([]);
        });

        it("allows explicit undefined value for entity key in entities map", () => {
            const graph = createGraph<CustomGraph>({
                entities: {
                    subcategory: structuredClone(baseEntities.subcategory),
                    transaction: undefined,
                },
                edges,
            });

            expect(graph.transactionNodes().isEmpty()).toBe(true);
            expect(graph.transactionNodes().entities()).toEqual([]);
        });

        it("supports creating new entities when entities was undefined", async () => {
            const graph = createGraph<CustomGraph>({ edges });

            const newTx = await graph.createTransaction({ subcategoryId: "sub1" });
            expect(newTx.exists()).toBe(true);
            expect(newTx.value()?.subcategoryId).toBe("sub1");

            expect(graph.transactionNodes().length).toBe(1);
            expect(graph.transactionNodes().entities().length).toBe(1);
        });
    });

    describe("Repo-bound Graph Wrapper (createRepoGraph / createGraph({ repo }))", () => {
        it("allows omitting entities in repo graph config", () => {
            const graph = createRepoGraph<CustomGraph>({
                edges,
                repo: {},
            });

            const txNodes = graph.transactionNodes();
            expect(txNodes.isEmpty()).toBe(true);
            expect(txNodes.entities()).toEqual([]);

            const txNode = graph.transaction("tx1");
            expect(txNode.exists()).toBe(false);
        });

        it("allows partial entities mapping in repo graph", () => {
            const graph = createRepoGraph<CustomGraph>({
                entities: {
                    subcategory: structuredClone(baseEntities.subcategory),
                },
                edges,
                repo: {},
            });

            expect(graph.subcategoryNodes().length).toBe(baseEntities.subcategory.length);
            expect(graph.transactionNodes().isEmpty()).toBe(true);
        });
    });
});
