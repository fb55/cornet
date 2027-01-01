/* oxlint-disable import/no-nodejs-modules -- The tests read the readme in Node.js. */

import { readFile } from "node:fs/promises";
import { runInThisContext } from "node:vm";

import { afterEach, describe, expect, it, vi } from "vitest";

/** The modules the examples import, as Vite resolves them. */
const modules: Record<string, () => Promise<unknown>> = {
    cornet: async () => import("./index.js"),
    "dom-serializer": async () => import("dom-serializer"),
    domutils: async () => import("domutils"),
    htmlparser2: async () => import("htmlparser2"),
};

const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
const examples = Array.from(
    readme.matchAll(/^```js\n(?<code>.+?)^```$/gmsu),
    ({ groups }) => groups?.["code"] ?? "",
);

/**
 * Runs an example.
 *
 * @param code - An ES module.
 */
async function run(code: string): Promise<void> {
    const body = code.replaceAll(
        /^import (?<names>.+) from "(?<module>.+)";$/gmu,
        (_match, names: string, module: string) =>
            `const ${names.startsWith("{") ? names : `{ default: ${names} }`} = await modules["${module}"]();`,
    );
    // The value of the source below, which TypeScript can't check.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const example = runInThisContext(`async (modules) => {${body}}`) as (
        imports: typeof modules,
    ) => Promise<void>;

    await example(modules);
}

describe("the examples in the readme", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each(examples.map((code, index) => [index + 1, code] as const))(
        "example %i prints what its comments say",
        async (_index, code) => {
            expect.assertions(2);

            const log = vi.spyOn(console, "log").mockReturnValue();
            await run(code);

            const expected = Array.from(
                code.matchAll(/\/\/=> (?<line>.+)$/gmu),
                ({ groups }) => groups?.["line"],
            );

            expect(expected).not.toHaveLength(0);
            expect(log.mock.calls.map((line) => line.join(" "))).toStrictEqual(
                expected,
            );
        },
    );
});
