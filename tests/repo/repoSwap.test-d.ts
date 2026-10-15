import { describe, expectTypeOf, test } from "vitest";
import type { RepoError } from "../../src";
import type { Transaction } from "../types";
import type { LocalGraph, RestGraph } from "./swapFixtures";

/**
 * Compile-time half of the "replaceable repository" contract (checked by `vitest` typecheck mode, so a regression
 * fails `npm test`): graphs for the same schema and edges, bound to different repositories, are interchangeable.
 */
describe("graphs bound to different repositories", () => {
    test("are assignable to each other (REST <-> local storage)", () => {
        expectTypeOf<LocalGraph>().toExtend<RestGraph>();
        expectTypeOf<RestGraph>().toExtend<LocalGraph>();
    });

    test("expose the same node results even though the handlers return different things", () => {
        type Update<G extends RestGraph | LocalGraph> = Awaited<ReturnType<ReturnType<G["transaction"]>["update"]>>;
        type Delete<G extends RestGraph | LocalGraph> = Awaited<ReturnType<ReturnType<G["transaction"]>["delete"]>>;

        // REST `update` handler returns the entity, the local one returns nothing: the node API must not care
        expectTypeOf<Update<RestGraph>>().toEqualTypeOf<Update<LocalGraph>>();
        expectTypeOf<Update<RestGraph>>().toEqualTypeOf<Transaction | void | RepoError>();
        expectTypeOf<Delete<RestGraph>>().toEqualTypeOf<Delete<LocalGraph>>();
        expectTypeOf<Delete<RestGraph>>().toEqualTypeOf<void | RepoError>();
    });

    test("expose the same custom node actions", () => {
        type Actions<G extends RestGraph | LocalGraph> = ReturnType<G["transaction"]>["actions"];
        expectTypeOf<Actions<LocalGraph>>().toEqualTypeOf<Actions<RestGraph>>();
        expectTypeOf<Actions<RestGraph>["archive"]>().toEqualTypeOf<() => Promise<boolean>>();
    });

    test("expose the same graph-level creation helpers", () => {
        expectTypeOf<LocalGraph["createTransaction"]>().toEqualTypeOf<RestGraph["createTransaction"]>();
    });
});
