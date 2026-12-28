import { describe, expect, it } from "vitest";

import { Cornet } from "../src/index.js";
import { check } from "./check.ts";

describe("random selectors and documents", () => {
    it("reports what css-select finds in the finished document", () => {
        const results = Array.from({ length: 3000 }, (_, seed) =>
            check(Cornet, seed),
        );

        expect(results.flatMap(({ failures }) => failures)).toStrictEqual([]);
        expect(
            results.filter(({ matches }) => matches > 0).length,
        ).toBeGreaterThan(1000);
    });
});
