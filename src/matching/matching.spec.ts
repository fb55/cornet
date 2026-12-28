import assert from "node:assert/strict";

import { selectAll } from "css-select";
import { render } from "dom-serializer";
import { type AnyNode, Element } from "domhandler";
import {
    appendChild,
    getElementsByTagName,
    removeElement,
    replaceElement,
} from "domutils";
import { Parser } from "htmlparser2";
import { describe, expect, it, type Mock, vi } from "vitest";

import {
    Cornet,
    type CornetOptions,
    type ElementSelector,
    type SelectOptions,
} from "../index.js";

/**
 * Parses a page in parts.
 *
 * @param selector - The selector.
 * @param parts - The page.
 * @param options - Settings for the handler and the parser.
 * @returns The parts, each followed by the ids (or names) reported after it.
 */
function trace(
    selector: ElementSelector,
    parts: readonly string[],
    options?: CornetOptions,
): string[] {
    const cornet = new Cornet(options);
    let found: string[] = [];
    cornet.select(selector, ({ attribs, name }) => {
        found.push(attribs["id"] ?? name);
    });
    const parser = new Parser(cornet, options);
    return [...parts, "end"].map((part) => {
        found = [];
        if (part === "end") parser.end();
        else parser.write(part);
        return [part, ...found].join(" → ");
    });
}

/**
 * @param parts - The parts of a page.
 * @param found - What is reported after them.
 * @returns What `trace()` returns for this.
 */
function withFound(
    parts: readonly string[],
    found: readonly string[],
): string[] {
    return parts.map((part, index) =>
        [part, found[index] ?? ""].filter(Boolean).join(" → "),
    );
}

/** A list in a section, and what follows it. */
const PAGE = [
    "<section><ul><li id=1 class=a><b>x</b></li>",
    "<li id=2></li>",
    "</ul>",
    "<p id=p></p>",
    "</section>",
    "<p id=q></p>",
];

describe("when an element is reported", () => {
    it.each([
        ["ul > li.a", ["1"]],
        ["section li:not(.a)", ["", "2"]],
        ["li:first-child", ["1"]],
        ["li + li", ["", "2"]],
        ["li:first-child b", ["b"]],
        ["li:has(b)", ["1"]],
        ["li:has(> :last-child)", ["1"]],
        ["ul:contains(x)", ["", "", "ul"]],
        ["li:has(b) + li", ["", "2"]],
        ["ul:not(:has(i)) + p", ["", "", "", "p"]],
        [":is([x], li):not(:empty)", ["1"]],
        ["li:not(p:disabled).a", ["1"]],
    ])("reports %s at its closing tag", (selector, found) => {
        expect(trace(selector, PAGE)).toStrictEqual(
            withFound([...PAGE, "end"], found),
        );
    });

    it.each([
        ["li:last-child", "2"],
        ["li:not(:last-child)", "1"],
        ["li:nth-last-child(2)", "1"],
        ["li:only-of-type, li:has(+ li)", "1"],
        ["ul:has(b) > li", "1 → 2"],
        ["li:has(~ :last-child)", "1"],
        ["li:not(p:checked).a", "1"],
    ])("reports %s at the closing tag of its parent", (selector, found) => {
        const parts = [...PAGE, "end"];
        parts[2] += ` → ${found}`;

        expect(trace(selector, PAGE)).toStrictEqual(parts);
    });

    it.each([
        ["li:last-child b, li:not(:last-child) b", 6, "b"],
        ["li:not(:last-child) b", 2, "b"],
        ["section:has(p) li", 4, "1 → 2"],
        ["section:has(p) li:last-child", 4, "2"],
    ])("reports %s with the ancestor", (selector, part, found) => {
        const parts = [...PAGE, "end"];
        parts[part] += ` → ${found}`;

        expect(trace(selector, PAGE)).toStrictEqual(parts);
    });

    it("reports the rest at the end in the order of the document", () => {
        const page = "<p><b id=1></b></p><b id=2></b>";

        expect(trace("b, li:last-child > em", [page])).toStrictEqual([
            page,
            "end → 1 → 2",
        ]);
    });

    it("reports what is in nested ancestors once", () => {
        const page = "<g id=1><g id=2><g id=3></g><i></i></g><b></b></g>";

        expect(trace("g:has(i) *", [page])).toStrictEqual([
            `${page} → 3 → i → 2 → b`,
            "end",
        ]);
        expect(trace("g:last-of-type *", [page])).toStrictEqual([
            `${page} → 3 → i`,
            "end → 2 → b",
        ]);
    });

    it("reports what is left of an inner list with the outer one", () => {
        const inner = "<ul><li><b id=1></b></li><li><b id=2></b></li></ul>";
        const parts = [`<ul><li>${inner}</li>`, "</ul>"];

        expect(trace("li:last-child b", parts)).toStrictEqual([
            `${parts[0]} → 2`,
            "</ul> → 1",
            "end",
        ]);
    });

    it("knows that an earlier sibling is closed", () => {
        const page = "<h2><a></a></h2><p><b></b>";

        expect(trace("h2:has(a) + p > b", [page])).toStrictEqual([
            `${page} → b`,
            "end",
        ]);
    });

    it.each(["div:has(img) p", "div:has(img):last-child p"])(
        "asks an ancestor only if there is something left in it: %s",
        (selector) => {
            const cornet = new Cornet();
            const found: string[] = [];
            let asked = 0;
            cornet.select("img", (image) => {
                Object.defineProperty(image, "name", {
                    get: () => {
                        asked++;
                        return "img";
                    },
                });
            });
            cornet.select(selector, ({ name }) => {
                found.push(name);
            });
            new Parser(cornet).end(
                `<p></p>${"<div>".repeat(100)}<img><p></p>${"</div>".repeat(100)}`,
            );

            expect(found).toStrictEqual(["p"]);
            expect(asked).toBeLessThan(10);
        },
    );

    it("asks ancestors that are too close to the top at the end", () => {
        const page = ["<div><p><b id=b>", "</b></p></div>"];
        const selector = ":is(div, li:last-child > i) b";

        expect(trace(selector, page).at(-1)).toBe("end → b");
    });

    it("counts further levels in the same way", () => {
        const parts = [...PAGE, "end"];
        parts[4] += " → b";

        expect(trace("ul:not(:last-child) > li > b", PAGE)).toStrictEqual(
            parts,
        );
    });

    it.each([
        ["section:has(p) ul > li", "1 → 2"],
        ["body > p, p:last-child", "q"],
        ["li:last-child ~ li, li:big", "1 → 2"],
        ["li:nth-child(2 of li)", "2"],
        ["p:lang('')", "p → q"],
        ["li:has(b:scope, :scope > b)", "1"],
        // The list isn't the last child, but looks like it when it is closed.
        ["li:has(+ li) b:not(ul:last-child b)", "b"],
    ])("reports %s at the end of the document", (selector, found) => {
        const options = { pseudos: { big: () => true } };

        expect(trace(selector, PAGE, options).at(-1)).toBe(`end → ${found}`);
    });

    it("reports nothing that is still uncertain if the end is missing", () => {
        const cornet = new Cornet();
        const callback = vi.fn<() => void>();
        cornet.select("p:last-child", callback);
        new Parser(cornet).write("<p></p>");

        expect(callback).not.toHaveBeenCalled();
    });

    it("reports in the order of closing tags, then of `select()` calls", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        for (const selector of ["i:first-child", "main *"]) {
            cornet.select(selector, ({ name }) => {
                found.push(`${selector} ${name}`);
            });
        }
        new Parser(cornet).end("<main><b><i></i></b></main>");

        expect(found).toStrictEqual([
            "i:first-child i",
            "main * i",
            "main * b",
        ]);
    });
});

/**
 * @param limit - How often it can be asked: in a circle, that would never end.
 * @returns A pseudo-class that matches nothing.
 */
function createCounter(limit: number): Mock<(element: Element) => boolean> {
    const asked = vi.fn<(element: Element) => boolean>(() => {
        assert.ok(asked.mock.calls.length < limit, "There is a circle");
        return false;
    });
    return asked;
}

describe("the document as it was parsed", () => {
    const list = "<ul><li id=1></li>a<li id=2></li>b<li id=3></li></ul>";

    it.each([
        ["li:first-child", ["2", "3"]],
        ["li + li", ["1"]],
        ["li:nth-child(2n + 1)", ["2"]],
        ["li:not(:last-child)", ["3"]],
        ["li:nth-last-child(2)", ["1", "3"]],
        ["ul:contains(ab) > li:has(+ li)", ["3"]],
        ["li:only-of-type", ["1", "2", "3"]],
    ])("lets `remove(%j)` take the right ones", (selector, left) => {
        const cornet = new Cornet();
        cornet.remove(selector);
        new Parser(cornet).end(list);
        const elements = selectAll<AnyNode, Element>("li", cornet.root);

        expect(elements.map(({ attribs }) => attribs["id"])).toStrictEqual(
            left,
        );
    });

    it("has the elements that callbacks have removed or wrapped", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        cornet.remove("script");
        cornet.select("b", (element) => {
            const wrapper = new Element("div", {});
            replaceElement(element, wrapper);
            appendChild(wrapper, element);
        });
        for (const selector of [
            "script + p:not(:has(div))",
            "p > b:last-child",
            "main:contains(xy)",
        ]) {
            cornet.select(selector, ({ name }) => {
                found.push(name);
            });
        }
        new Parser(cornet).end(
            "<main><script>x</script><p>y<br><b></b></p></main>",
        );

        expect(found).toStrictEqual(["p", "b", "main"]);
        expect(render(cornet.root)).toBe(
            "<main><p>y<br><div><b></b></div></p></main>",
        );
    });

    it.each([
        ["div:has(:asked)", "h2", "<div><h2><b></b><a></a></h2></div>"],
        ["div:has(:asked)", "b", "<div><h2><b><a></a></b></h2></div>"],
        [":asked b", "b", "<div><h2><b><a></a></b></h2></div>"],
    ])("has no circle for %j if an <a> goes into its <%s>", (...args) => {
        const [selector, place, expected] = args;
        const asked = createCounter(20);
        const cornet = new Cornet({ pseudos: { asked } });
        cornet.select("a > h2", (heading) => {
            const [link] = getElementsByTagName("a", cornet.root);
            const [target] = getElementsByTagName(place, cornet.root);
            assert.ok(link);
            assert.ok(target);
            removeElement(heading);
            replaceElement(link, heading);
            appendChild(target, link);
        });
        cornet.select(selector, vi.fn<() => void>());
        new Parser(cornet).end("<div><a><h2><b></b></h2></a></div>");

        expect(asked.mock.calls.map(([{ name }]) => name)).toContain("a");
        expect(render(cornet.root)).toBe(expected);
    });

    it("has no circle if an ancestor was removed before", () => {
        const asked = createCounter(20);
        const cornet = new Cornet({ pseudos: { asked } });
        const parser = new Parser(cornet);
        cornet.select("i", () => {
            assert.ok(section);
            const [bold] = getElementsByTagName("b", section);
            assert.ok(bold);
            removeElement(bold);
            appendChild(bold, section);
            appendChild(cornet.root, bold);
        });
        cornet.select(":asked b", vi.fn<() => void>());
        parser.write("<section><b>");
        const [section] = getElementsByTagName("section", cornet.root);
        assert.ok(section);
        removeElement(section);
        parser.end("<i></i></b></section>");

        expect(asked.mock.calls.map(([{ name }]) => name)).toContain("section");
        expect(render(cornet.root)).toBe("<b><i></i><section></section></b>");
    });

    it("leaves out what is in a template, like css-select", () => {
        const html = "<template><p id=1></p></template><p id=2></p>";

        expect(trace("p", [html])).toStrictEqual([`${html} → 2`, "end"]);
        expect(trace(() => true, [html])).toStrictEqual([
            `${html} → template → 2`,
            "end",
        ]);
        expect(trace("p", [html], { xmlMode: true })).toStrictEqual([
            `${html} → 1 → 2`,
            "end",
        ]);
    });
});

describe("unusual selectors", () => {
    const html =
        "<b><c><a x></a></c></b><a><b></b><c>a</c></a><c><b></b></c><a></a>";

    it("counts siblings of any kind", () => {
        const page =
            "<select><option>A</option><hr><option selected>B</option></select>";

        expect(
            trace("hr:nth-child(2 of :is(hr, :checked))", [page]),
        ).toStrictEqual([page, "end"]);
    });

    it("knows that css-select's pseudo-classes use those of the user", () => {
        const page = "<ul><li id=1></li><li id=2></li></ul>";
        const pseudos = { selected: ":last-child" };
        const inherited = {};
        Object.setPrototypeOf(inherited, pseudos);

        for (const options of [{ pseudos }, { pseudos: inherited }]) {
            expect(trace("li:checked", [page], options)).toStrictEqual([
                page,
                "end → 2",
            ]);
        }
    });

    // Found by the fuzzer, here or in an earlier version.
    it.each([
        ":has(~ a, :not(:scope:visited))",
        ":has(+ a, :not(:nth-child(0):scope))",
        ":has(+ a, :not(b > :nth-last-of-type(0) > :scope))",
        ":has(+ a, :not(:scope:nth-child(3)))",
        ":has(+ a, :not(*, :scope))",
        ":has(> a, :not(:scope:visited))",
        "a, :scope + c",
        "+ a, b",
        "> b",
        "a < c",
        "b:has(a < c)",
    ])("%s finds what css-select finds", (selector) => {
        const cornet = new Cornet();
        const found: Element[] = [];
        cornet.select(selector, (element) => {
            found.push(element);
        });
        new Parser(cornet).end(html);
        const expected = selectAll<AnyNode, Element>(selector, cornet.root, {
            cacheResults: false,
        });

        expect(new Set(found)).toStrictEqual(new Set(expected));
        expect(found).toHaveLength(expected.length);
    });
});

describe("a selector that is added or stopped by a callback", () => {
    it.each(["b", "b, p:last-child", "p:has(b) b"])(
        "finds with %s only what is closed later",
        (selector) => {
            const cornet = new Cornet();
            const found: unknown[] = [];
            cornet.select("#2, #5", () => {
                cornet.select(selector, ({ attribs }) => {
                    found.push(attribs["id"]);
                });
            });
            new Parser(cornet).end(
                "<p><b id=1></b><b id=2></b><b id=3></b></p><p><b id=4></b></p><i id=5></i>",
            );

            expect(found).toStrictEqual(["3", "4"]);
        },
    );

    it.each(["p:has(b) b", "b:has(+ b)", "b"])(
        "is called once for %s with `once`",
        (selector) => {
            const cornet = new Cornet();
            const callback = vi.fn<(element: Element) => void>();
            cornet.select(selector, callback, { once: true });
            new Parser(cornet).end("<p><b id=1></b><b></b><b></b></p>");

            expect(callback).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ attribs: { id: "1" } }),
            );
        },
    );

    it("asks functions no more than it has to", () => {
        const calls: unknown[] = [];
        const controller = new AbortController();
        const { signal } = controller;
        const pseudos = {
            abort: () => {
                controller.abort();
                return true;
            },
            log: ({ attribs }: Element) => calls.push(attribs["id"]) > 0,
        };
        function run(selector: string, options: SelectOptions): unknown[] {
            const cornet = new Cornet({ pseudos });
            cornet.select(
                selector,
                ({ name }) => {
                    calls.push(name);
                },
                options,
            );
            new Parser(cornet).end("<i id=1></i><i id=2></i>");
            return calls.splice(0);
        }

        expect(run("i:log", { once: true })).toStrictEqual(["1", "i"]);
        expect(run("i:abort:log", { signal })).toStrictEqual(["1"]);
        expect(run("i:log", { signal })).toStrictEqual([]);
    });

    it.each([
        ["i.a + b", "<b></b>"],
        ["i.a:last-child", ""],
    ])("skips %s after its signal is aborted", (selector, suffix) => {
        const cornet = new Cornet();
        const controller = new AbortController();
        const callback = vi.fn<() => void>();
        const read = vi.fn<() => string>(() => "a");
        cornet.select("i", ({ attribs }) => {
            Object.defineProperty(attribs, "class", { get: read });
            controller.abort();
        });
        cornet.select(selector, callback, { signal: controller.signal });
        new Parser(cornet).end(`<i></i>${suffix}`);

        expect(read).not.toHaveBeenCalled();
        expect(callback).not.toHaveBeenCalled();
    });

    it("isn't tested if a function adds it at the end", () => {
        const add = vi.fn<() => boolean>(() => true);
        const cornet = new Cornet({ pseudos: { add } });
        add.mockImplementationOnce(() => {
            cornet.remove(":add");
            return true;
        });
        cornet.remove(":add");
        new Parser(cornet).end("<i></i>");

        expect(add).toHaveBeenCalledOnce();
        expect(render(cornet.root)).toBe("");
    });

    it("isn't called for others that were settled by the same tag", () => {
        const cornet = new Cornet();
        const found: unknown[] = [];
        cornet.select(
            "b:nth-last-child(n + 2)",
            (element) => {
                found.push(element.attribs["id"]);
                removeElement(element);
            },
            { once: true },
        );
        new Parser(cornet).end("<b id=1></b><b id=2></b><b></b>");

        expect(found).toStrictEqual(["1"]);
    });

    it("doesn't change what others find at the end, also with `once`", () => {
        const pseudos = { end: () => true };
        const cornet = new Cornet({ pseudos });
        const found: unknown[] = [];
        cornet.select(
            "p:end",
            ({ attribs }) => {
                found.push("first");
                delete attribs["class"];
            },
            { once: true },
        );
        cornet.select(".x:end", ({ attribs }) => {
            found.push(attribs["id"]);
        });
        new Parser(cornet).end("<p id=1 class=x></p><p id=2 class=x></p>");

        expect(found).toStrictEqual(["first", "1", "2"]);
    });
});

describe("a parser that is reset", () => {
    it("forgets the elements that were waiting", () => {
        const cornet = new Cornet();
        const found: unknown[] = [];
        const parser = new Parser(cornet);
        cornet.select("p:last-child", ({ attribs: { id } }) => {
            found.push(id);
        });
        cornet.select("b", ({ name }) => {
            found.push(name);
            parser.reset();
        });
        parser.write("<p id=1></p>");
        parser.reset();
        parser.end("<p id=2></p>");

        expect(found).toStrictEqual(["2"]);

        parser.parseComplete("<p id=3></p><i><b></b></i>");

        expect(found).toStrictEqual(["2", "b"]);
    });
});
