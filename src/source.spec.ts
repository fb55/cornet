import { Readable } from "node:stream";
import { runInNewContext } from "node:vm";

import type { Element } from "domhandler";
import { textContent } from "domutils";
import { describe, expect, it, vi } from "vitest";

import { select, selectOne, type Source } from "./index.js";

/**
 * @returns The items of an endless list, and how many of them were read.
 */
function endless(): { chunks: Generator<string>; read: () => number } {
    let count = 0;
    function* list(): Generator<string> {
        yield "<ul>";
        while (true) yield `<li>${++count}</li>`;
    }
    return { chunks: list(), read: () => count };
}

/**
 * @param last - The name of an element.
 * @returns A function that matches all elements, and throws for that one.
 */
function matchBefore(last: string): (element: Element) => boolean {
    return ({ name }) => {
        if (name === last) throw new Error("too far");
        return true;
    };
}

/**
 * @param source - The page.
 * @param selector - The selector.
 * @returns The text of the matching elements.
 */
async function texts(source: Source, selector: string): Promise<string[]> {
    const found: string[] = [];
    for await (const element of select(source, selector)) {
        found.push(textContent(element));
    }
    return found;
}

describe("select", () => {
    it("reads text, bytes, iterables and streams", async () => {
        expect.assertions(6);

        const html = "<p>ä</p><p>ö</p>";
        const bytes = new TextEncoder().encode(html);
        const halves = [bytes.subarray(0, 4), bytes.subarray(4)];
        const sources = [
            html,
            bytes,
            [html],
            halves,
            Readable.from(halves),
            new Blob([html]).stream(),
        ];

        for (const source of sources) {
            // oxlint-disable-next-line no-await-in-loop
            await expect(texts(source, "p")).resolves.toStrictEqual(["ä", "ö"]);
        }
    });

    it("yields elements before the page is complete, and reads no further", async () => {
        expect.assertions(3);

        const { chunks, read } = endless();
        const elements = select(chunks, "li:nth-child(2n)");

        await expect(elements.next()).resolves.toMatchObject({
            value: { next: null, prev: { name: "li" } },
        });
        expect(read()).toBe(2);

        await elements.return();

        expect(chunks.next().done).toBe(true);
    });

    it("yields what the end of the page completes", async () => {
        expect.assertions(1);

        await expect(texts(["<p>a", "<p>b"], "p")).resolves.toStrictEqual([
            "a",
            "b",
        ]);
    });

    it("yields what only the end of the page settles once, after the rest", async () => {
        expect.assertions(3);

        const chunks = ["<p><b>1</b>", "<i></i></p>", "<p><b>2</b></p><b>3"];

        await expect(texts(chunks, "p:has(i) b")).resolves.toStrictEqual(["1"]);
        await expect(texts(chunks, "b:last-child")).resolves.toStrictEqual([
            "2",
            "3",
        ]);
        await expect(
            texts(chunks, "b, p:not(:first-child) > b"),
        ).resolves.toStrictEqual(["1", "2", "3"]);
    });

    it("can be left while elements of the end are waiting", async () => {
        expect.assertions(3);

        const close = vi.fn<() => void>();
        function* chunks(): Generator<string> {
            try {
                yield "<ul><li>1</li><li>2</li>";
                yield "<li>3</li></ul>";
            } finally {
                close();
            }
        }
        const found: string[] = [];
        for await (const element of select(chunks(), "ul:has(li) *")) {
            found.push(textContent(element));
            break;
        }

        expect(found).toStrictEqual(["1"]);
        expect(close).toHaveBeenCalledOnce();
        await expect(
            selectOne(chunks(), "li:not(:first-child)"),
        ).resolves.toMatchObject({ children: [{ data: "2" }] });
    });

    it("reads bytes and text in turns", async () => {
        expect.assertions(1);

        const bytes = new TextEncoder().encode("é");

        await expect(
            texts(["<p>", bytes, "<p>", bytes.subarray(0, 1), "B"], "p"),
        ).resolves.toStrictEqual(["é", "\uFFFDB"]);
    });

    it("reads bytes of another realm, as in Jest", async () => {
        expect.assertions(1);

        // The value of the source below, which TypeScript can't check.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const bytes = runInNewContext(
            "Uint8Array.of(60, 112, 62, 120)",
        ) as Uint8Array;

        await expect(texts(bytes, "p")).resolves.toStrictEqual(["x"]);
    });

    it("parses only up to the element that is taken", async () => {
        expect.assertions(3);

        const elements = select("<i></i><b></b>", matchBefore("b"));

        await expect(elements.next()).resolves.toMatchObject({
            value: { name: "i", next: null },
        });
        await expect(elements.next()).rejects.toThrow("too far");
        await expect(elements.next()).resolves.toMatchObject({ done: true });
    });

    it("passes on errors of the source", async () => {
        expect.assertions(1);

        const source = new Readable({ read: vi.fn<() => void>() });
        source.destroy(new Error("connection lost"));

        await expect(texts(source, "p")).rejects.toThrow("connection lost");
    });

    it("throws right away for a selector it can't read", () => {
        expect(() => select("", ":foo")).toThrow("Unknown pseudo-class :foo");
    });

    it("passes its options to the parser and the selector", async () => {
        expect.assertions(1);

        await expect(
            selectOne("<Item><title/>1</Item>", "Item:has(title)", {
                xmlMode: true,
            }),
        ).resolves.toMatchObject({ children: [{ name: "title" }, {}] });
    });
});

describe("selectOne", () => {
    it("returns the first match and closes the source", async () => {
        expect.assertions(3);

        const { chunks, read } = endless();

        await expect(selectOne(chunks, "li + li")).resolves.toMatchObject({
            children: [{ data: "2" }],
        });
        expect(read()).toBe(2);
        expect(chunks.next().done).toBe(true);
    });

    it("returns null without a match", async () => {
        expect.assertions(1);

        await expect(selectOne("<p>", "b")).resolves.toBeNull();
    });
});
