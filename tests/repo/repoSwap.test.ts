import { describe, it, expect } from "vitest";
import { isRepoError, type RepoError } from "../../src";
import { Transaction } from "../types";
import {
    createFakeServer,
    createFakeStorage,
    createLocalGraph,
    createRestGraph,
    seedLocalStorage,
    seedTransactions,
    type RestGraph,
} from "./swapFixtures";

type AppGraph = RestGraph;

type Backend = {
    graph: AppGraph;
    stored: () => Transaction[];
    failNextCall: (error: RepoError) => void;
};

function restBackend(): Backend {
    const server = createFakeServer();
    return {
        graph: createRestGraph(server),
        stored: () => [...server.transactions.values()],
        failNextCall: (error) => server.failNext(error),
    };
}

function localStorageBackend(): Backend {
    const storage = createFakeStorage();
    seedLocalStorage(storage);
    const failNext: { current?: RepoError } = {};
    return {
        // compile-time check: the local graph is usable wherever the REST graph type is expected
        graph: createLocalGraph(storage, { failNext }),
        stored: () => JSON.parse(storage.getItem("transaction") ?? "[]"),
        failNextCall: (error) => {
            failNext.current = error;
        },
    };
}

/** Picks the backend at runtime, e.g. from a feature flag. The app only ever sees `AppGraph`. */
function createAppGraph(mode: "rest" | "local"): Backend {
    return mode === "rest" ? restBackend() : localStorageBackend();
}

/** Application code written once against `AppGraph`. */
async function runApp(graph: AppGraph) {
    const loadedIds = (await graph.transactionNodes().load()).ids();
    await graph.subcategoryNodes().load();

    const categoryOfTx1 = graph.transaction("tx1").subcategory().value()?.name;

    const created = await graph.createTransaction({ subcategoryId: "sub1", amount: 5 });
    const createdId = created.value()!.id;

    const updateResult = await graph.transaction("tx1").update((t) => ({ ...t, amount: 11 }));
    const deleteResult = await graph.transaction("tx2").delete();

    return {
        loadedIds,
        categoryOfTx1,
        createdAmount: graph.transaction(createdId).value()?.amount,
        tx1Amount: graph.transaction("tx1").value()?.amount,
        tx2Exists: graph.transaction("tx2").exists(),
        updateFailed: isRepoError(updateResult),
        deleteFailed: isRepoError(deleteResult),
        createdId,
    };
}

const backends: Array<{ name: string; mode: "rest" | "local" }> = [
    { name: "REST repository", mode: "rest" },
    { name: "local storage repository", mode: "local" },
];

describe.each(backends)("replaceable repository: $name", ({ mode }) => {
    it("loads entities and traversal works across loaded types", async () => {
        const { graph } = createAppGraph(mode);

        const list = await graph.transactionNodes().load();
        expect(list.ids()).toEqual(seedTransactions.map((t) => t.id));

        await graph.subcategoryNodes().load();
        expect(graph.transaction("tx2").subcategory().value()?.name).toBe("Rent");
        expect(graph.subcategory("sub1").transactionNodes().ids()).toEqual(["tx1"]);
    });

    it("creates through the repository and keeps the id it handed out", async () => {
        const { graph, stored } = createAppGraph(mode);
        await graph.transactionNodes().load();

        const node = await graph.createTransaction({ subcategoryId: "sub1", amount: 7 });

        const id = node.value()!.id;
        expect(node.exists()).toBe(true);
        expect(stored().find((t) => t.id === id)?.amount).toBe(7);
    });

    it("updates optimistically and persists through the repository", async () => {
        const { graph, stored } = createAppGraph(mode);
        await graph.transactionNodes().load();

        const pending = graph.transaction("tx1").update((t) => ({ ...t, amount: 99 }));
        expect(graph.transaction("tx1").value()?.amount).toBe(99); // optimistic, before the repository answered

        const result = await pending;
        expect(isRepoError(result)).toBe(false);
        expect(stored().find((t) => t.id === "tx1")?.amount).toBe(99);
    });

    it("deletes through the repository", async () => {
        const { graph, stored } = createAppGraph(mode);
        await graph.transactionNodes().load();

        const result = await graph.transaction("tx2").delete();

        expect(isRepoError(result)).toBe(false);
        expect(graph.transaction("tx2").exists()).toBe(false);
        expect(stored().map((t) => t.id)).toEqual(["tx1"]);
    });

    it("runs the custom node action both repositories implement", async () => {
        const { graph, stored } = createAppGraph(mode);
        await graph.transactionNodes().load();

        const ok = await graph.transaction("tx1").actions.archive();

        expect(ok).toBe(true);
        expect(graph.transaction("tx1").value()?.archived).toBe(true);
        expect(stored().find((t) => t.id === "tx1")?.archived).toBe(true);
    });

    it("rolls the optimistic update back and returns the RepoError when the repository fails", async () => {
        const { graph, stored, failNextCall } = createAppGraph(mode);
        await graph.transactionNodes().load();
        const before = graph.transaction("tx1").value()?.amount;

        failNextCall({ message: "rejected", status: 400 });
        const result = await graph.transaction("tx1").update((t) => ({ ...t, amount: 1234 }));

        expect(isRepoError(result)).toBe(true);
        expect((result as RepoError).status).toBe(400);
        expect(graph.transaction("tx1").value()?.amount).toBe(before);
        expect(stored().find((t) => t.id === "tx1")?.amount).toBe(before);
    });

    it("restores a deleted node when the repository rejects the delete", async () => {
        const { graph, failNextCall } = createAppGraph(mode);
        await graph.transactionNodes().load();

        failNextCall({ message: "forbidden", status: 403 });
        const result = await graph.transaction("tx2").delete();

        expect(isRepoError(result)).toBe(true);
        expect(graph.transaction("tx2").exists()).toBe(true);
    });
});

describe("replaceable repository: swapping the backend changes nothing for the app", () => {
    it("the same application flow yields the same observable result on both backends", async () => {
        const rest = await runApp(createAppGraph("rest").graph);
        const local = await runApp(createAppGraph("local").graph);

        // only the generated id differs: it is the repository's business
        const { createdId: restId, ...restRest } = rest;
        const { createdId: localId, ...localRest } = local;
        expect(restId).toMatch(/^srv-/);
        expect(localId).toMatch(/^local-/);
        expect(localRest).toEqual(restRest);

        expect(restRest).toEqual({
            loadedIds: ["tx1", "tx2"],
            categoryOfTx1: "Groceries",
            createdAmount: 5,
            tx1Amount: 11,
            tx2Exists: false,
            updateFailed: false,
            deleteFailed: false,
        });
    });

    it("two graphs with different repositories can be used side by side, e.g. local-first with a REST mirror", async () => {
        const local = createAppGraph("local");
        const rest = createAppGraph("rest");

        await local.graph.transactionNodes().load();
        await rest.graph.transactionNodes().load();

        // read from the REST graph and write into the local one, through the same node API
        const remote = rest.graph.transaction("tx1").value()!;
        await local.graph.transaction("tx1").update((t) => ({ ...t, amount: remote.amount! + 1 }));

        expect(local.stored().find((t) => t.id === "tx1")?.amount).toBe(remote.amount! + 1);
        expect(rest.stored().find((t) => t.id === "tx1")?.amount).toBe(remote.amount);
    });
});
