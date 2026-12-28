import { describe, expect, it } from "vitest";

import { Cornet } from "../src/index.js";
import { Cornet as TreeCornet } from "../src/parse5/index.js";
import { checkTree } from "./check-tree.ts";
import { check } from "./check.ts";

describe("random selectors and documents", () => {
    it.each([
        ["htmlparser2", (seed: number) => check(Cornet, seed)],
        ["parse5", (seed: number) => checkTree(TreeCornet, seed)],
    ])("reports what css-select finds in the end, with %s", (_name, run) => {
        const results = Array.from({ length: 3000 }, (_, seed) => run(seed));

        expect(results.flatMap(({ failures }) => failures)).toStrictEqual([]);
        expect(
            results.filter(({ matches }) => matches > 0).length,
        ).toBeGreaterThan(1000);
    });
});
