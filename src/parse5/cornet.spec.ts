import { selectAll } from "css-select";
import { render } from "dom-serializer";
import { type AnyNode, type Element, isText, Text } from "domhandler";
import {
    filter,
    getElementsByTagName,
    removeElement,
    append,
    appendChild,
    textContent,
} from "domutils";
import { parse } from "parse5";
import { adapter as treeAdapter } from "parse5-htmlparser2-tree-adapter";
import { describe, expect, it, vi } from "vitest";

import { Cornet, type CornetOptions } from "./index.js";

/**
 * Parses a page part by part.
 *
 * @param selector - A selector.
 * @param parts - The page.
 * @param options - Settings.
 * @returns The parts, each followed by the elements reported after it.
 */
function trace(
    selector: string,
    parts: readonly string[],
    options?: CornetOptions,
): string[] {
    const cornet = new Cornet(options);
    let found: string[] = [];
    cornet.select(selector, ({ attribs, name }) => {
        found.push(attribs["id"] ?? name);
    });
    const lines = parts.map((part) => {
        cornet.write(part);
        const line = [part, ...found].join(" → ");
        found = [];
        return line;
    });
    cornet.end();
    return [...lines, ["end", ...found].join(" → ")];
}

/** Pages and selectors with which random tests have found mistakes. */
const FOUND: readonly [page: string, selector: string][] = [
    ["<i><a><div><table><a></table></i>", "a table"],
    ["<a><i><div><table><a></table></i>", "a table"],
    ["<a><i><div><table><a></table></i>", "table:not(a *)"],
    ["<a><i><div><p></p><table><a></table></i>", "a p"],
    ["<form><b><div><p></p></form></b>", "form p"],
    ["<b><form><div><p></p></form></b>", "p:not(form *)"],
    ["<em></em>A", ":nth-last-child(3n+1 of :not(#i)) > em"],
    ["A", ":nth-child(2n+1 of :not([x])) > head"],
    ["A", ":nth-last-child(2 of :nth-child(n+0 of [x!=1]))"],
];

describe("parse5: Cornet", () => {
    it("builds the document that browsers do", () => {
        const cornet = new Cornet();
        cornet.write("<!doctype html><title>A</ti");
        cornet.write("tle><p>one<p>two");
        cornet.end("</body> three");

        expect(render(cornet.root)).toBe(
            "<!DOCTYPE html><html><head><title>A</title></head><body><p>one</p><p>two three</p></body></html>",
        );
    });

    it("reports most elements with their closing tag, also if that is implied", () => {
        expect(
            trace("ul > li", ["<ul><li id=a>", "<li id=b>", "</ul>"]),
        ).toStrictEqual(["<ul><li id=a>", "<li id=b> → a", "</ul> → b", "end"]);
    });

    it("reports what an ancestor settles once that is closed", () => {
        expect(
            trace("li:last-child a, i", ["x<ul><li><a id=a></a>", "</ul>"]),
        ).toStrictEqual(["x<ul><li><a id=a></a>", "</ul>", "end → a"]);
        expect(
            trace("li:last-child a", ["x<ul><li><a id=a></a>", "</ul>"]),
        ).toStrictEqual(["x<ul><li><a id=a></a>", "</ul> → a", "end"]);
        expect(
            trace(":not(.dark) p", ["x<div><p id=a></p>", "</div>"]),
        ).toStrictEqual(["x<div><p id=a></p>", "</div> → a", "end"]);
        // Others can still go before this table.
        expect(
            trace(":first-child td", [
                "<div><table><td id=a></td>",
                "</table>",
            ]),
        ).toStrictEqual(["<div><table><td id=a></td>", "</table> → a", "end"]);
    });

    it("reports after a part of the page, in the order of the closing tags", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        cornet.select("p, i", ({ name }) => {
            found.push(`${name} of ${textContent(cornet.root)}`);
        });
        cornet.write("<p>1<i>2</i>3</p>4<br>");

        expect(found).toStrictEqual(["i of 1234", "p of 1234"]);
    });

    it("reports elements without a closing tag at once", () => {
        expect(trace("img", ["x<p>", "<img id=a>", "</p>"])).toStrictEqual([
            "x<p>",
            "<img id=a> → a",
            "</p>",
            "end",
        ]);
    });

    it("waits until a table is closed where others can still go before it", () => {
        expect(
            trace("table:first-child, p:first-child", [
                "<div><table id=t><tr><td>",
                "</td></tr>",
                "<p id=p>",
                "</p>",
                "</table>",
                "</div>",
            ]),
        ).toStrictEqual([
            "<div><table id=t><tr><td>",
            "</td></tr>",
            "<p id=p>",
            "</p> → p",
            "</table>",
            "</div>",
            "end",
        ]);
        expect(
            trace("td", ["<table><tr><td id=a>", "</td>", "<b>x"]),
        ).toStrictEqual(["<table><tr><td id=a>", "</td> → a", "<b>x", "end"]);
    });

    it("waits until an end tag can't move an element any more", () => {
        // The `</b>` puts a copy of `<b>` between `<div>` and `<p>`.
        expect(
            trace("div > p", ["x<b><div><p id=a>", "</p>", "</b>", "</div>"]),
        ).toStrictEqual(["x<b><div><p id=a>", "</p>", "</b>", "</div>", "end"]);
        // Without it, the `<p>` stays where it is.
        expect(
            trace("div > p", ["x<b><div><p id=a>", "</p>", "</div>", "</b>"]),
        ).toStrictEqual([
            "x<b><div><p id=a>",
            "</p>",
            "</div> → a",
            "</b>",
            "end",
        ]);
        // This isn't looked into: it is in some `<b>` and in the `<div>` anyway.
        expect(
            trace("b p, div p", ["x<b><div><p id=a>", "</p>", "</b>"]),
        ).toStrictEqual(["x<b><div><p id=a>", "</p>", "</b> → a", "end"]);
    });

    it("knows which ancestors an element can lose", () => {
        // Of what is between `<i>` and `<div>`, only the three innermost
        // formatting elements are copied: neither `<span>` nor `<a>`.
        expect(
            trace("span p, a p", [
                "x<i><a><span><b><em><u><div><p id=a>",
                "</p>",
                "</i>",
                "</div>",
            ]),
        ).toStrictEqual([
            "x<i><a><span><b><em><u><div><p id=a>",
            "</p>",
            "</i>",
            "</div>",
            "end",
        ]);
        // No end tag in a table cell has an effect on what is around the table.
        expect(
            trace("div > p", [
                "x<b><table><tr><td><div><p id=a>",
                "</p>",
                "</b>",
            ]),
        ).toStrictEqual([
            "x<b><table><tr><td><div><p id=a>",
            "</p> → a",
            "</b>",
            "end",
        ]);
    });

    it("knows that a form can be closed before what is in it", () => {
        // The `</b>` takes the `<div>` out of the form if that is closed.
        expect(
            trace("form p", ["x<form><b><div><p id=a>", "</p>", "</div>"]),
        ).toStrictEqual([
            "x<form><b><div><p id=a>",
            "</p>",
            "</div> → a",
            "end",
        ]);
        expect(
            trace("form p", ["x<form><div><p id=a>", "</p>", "</form>"]),
        ).toStrictEqual(["x<form><div><p id=a>", "</p> → a", "</form>", "end"]);
        // The `<i>` is still added to it.
        expect(
            trace("form:not(:has(i))", ["x<form><div>", "</form>", "<i></i>"]),
        ).toStrictEqual(["x<form><div>", "</form>", "<i></i>", "end"]);
    });

    it.each(FOUND)("agrees with css-select on %s and %s", (page, selector) => {
        const cornet = new Cornet();
        const found: unknown[] = [];
        cornet.select(selector, (element) => {
            found.push(element);
        });
        cornet.end(page);
        const all = getElementsByTagName("*", cornet.root);
        const document = parse(page, { treeAdapter });
        const expected = selectAll<AnyNode, Element>(selector, document);

        expect(
            all
                .filter((element) => found.includes(element))
                .map(({ name }) => name),
        ).toStrictEqual(expected.map(({ name }) => name));
        expect(found).toHaveLength(expected.length);
        expect(render(cornet.root)).toBe(render(document));
    });

    it("waits for attributes that later tags can add to html and body", () => {
        const parts = ["<p id=a>x</p>", "<body class=x>", "</body>"];

        expect(trace(".x p", parts)).toStrictEqual([
            "<p id=a>x</p>",
            "<body class=x>",
            "</body>",
            "end → a",
        ]);
        expect(trace(":not(.x) > p", parts)).toStrictEqual([...parts, "end"]);
        expect(trace("body:not(.x) p", parts)).toStrictEqual([...parts, "end"]);

        const languages = ["<html lang=de><p id=a>x</p>", "<body lang=en>"];

        expect(trace("p:lang(de)", languages)).toStrictEqual([
            ...languages,
            "end",
        ]);
        // Attributes that are there already stay as they are.
        expect(
            trace(".y p", [
                "<body class=y>x",
                "<p id=a></p>",
                "<body class=z>",
            ]),
        ).toStrictEqual([
            "<body class=y>x",
            "<p id=a></p> → a",
            "<body class=z>",
            "end",
        ]);
    });

    it("waits until no frameset can replace the body", () => {
        expect(trace("p", ["<p id=a></p>", "<div>", "x<br>"])).toStrictEqual([
            "<p id=a></p>",
            "<div>",
            "x<br> → a",
            "end",
        ]);
        expect(
            trace("*", ["<p id=a></p>", "<frameset id=f>", "</frameset>"]),
        ).toStrictEqual([
            "<p id=a></p>",
            "<frameset id=f>",
            "</frameset>",
            "end → html → head → f",
        ]);
    });

    it("reports the head once nothing can be added to it", () => {
        expect(
            trace("head, title", [
                "<title>x</title>",
                "</head>",
                "<meta>",
                "x<p>",
            ]),
        ).toStrictEqual([
            "<title>x</title> → title",
            "</head>",
            "<meta>",
            "x<p> → head",
            "end",
        ]);
    });

    it("waits for the place of an ancestor only if that can be a table", () => {
        const row = "x<table><tr><td id=a>1</td></tr>";

        expect(trace("tr:first-child td", [row])).toStrictEqual([
            `${row} → a`,
            "end",
        ]);
        expect(
            trace("p + * > * > * > td", [row, "<p>", "</table>"]),
        ).toStrictEqual([row, "<p>", "</table> → a", "end"]);
    });

    it("doesn't report what is inside of a template", () => {
        expect(
            trace("p, template", [
                "<template id=t><p id=a></p></template>x<br>",
            ]),
        ).toStrictEqual([
            "<template id=t><p id=a></p></template>x<br> → t",
            "end",
        ]);
    });

    it("reports elements of SVG", () => {
        expect(
            trace("svg > a", ["x<br><svg><a id=a>", "</a>", "<p>"]),
        ).toStrictEqual(["x<br><svg><a id=a>", "</a> → a", "<p>", "end"]);
    });

    it("tests selectors on the document as it was parsed", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        cornet.remove("script");
        cornet.select("script + p", (element) => {
            found.push(textContent(element));
        });
        cornet.write("x<script></script>");
        cornet.end("<p>a</p>");

        expect(found).toStrictEqual(["a"]);
        expect(render(cornet.root)).toBe(
            "<html><head></head><body>x<p>a</p></body></html>",
        );
    });

    it("doesn't move what a callback has removed", () => {
        const cornet = new Cornet();
        cornet.select("i", () => {
            for (const block of getElementsByTagName("div", cornet.root)) {
                removeElement(block);
            }
        });
        // The `</b>` would move the `<div>` out of the `<b>`.
        cornet.write("x<b><div><i>1</i>");
        cornet.end("2</b>3</div>4");

        expect(render(cornet.root)).toBe(
            "<html><head></head><body>x<b></b>4</body></html>",
        );
    });

    it("keeps the text after some that a callback has removed", () => {
        const cornet = new Cornet();
        cornet.select("i", () => {
            for (const text of filter(isText, cornet.root)) removeElement(text);
        });
        cornet.write("<div><i></i>A</b>");
        cornet.write("B<br>");

        expect(textContent(cornet.root)).toBe("B");

        // This is the same for text that goes before a table.
        cornet.write("<table><i></i>C<tr>");
        cornet.end("D</table></div>");

        expect(textContent(cornet.root)).toBe("D");
    });

    it("keeps siblings together if a callback puts a table after them", () => {
        const cornet = new Cornet();
        const callback = vi.fn<() => void>();
        const { root } = cornet;
        cornet.select("u", () => {
            for (const table of getElementsByTagName("table", root)) {
                for (const section of getElementsByTagName("section", root)) {
                    appendChild(section, table);
                }
            }
        });
        cornet.select("i", vi.fn<() => void>());
        // (`:lang()` waits for the end.)
        cornet.select("i + b:not(:lang(de))", callback);
        cornet.write("x<section><i></i><b></b></section><table><u></u>");
        cornet.end("<p></p></table>");

        expect(callback).toHaveBeenCalledOnce();
    });

    it("doesn't look at all open elements after each part of a page", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        const look = vi.fn<() => void>();
        cornet.write(`x<section>${"<div>".repeat(200)}`);
        const sections = getElementsByTagName("section", cornet.root);

        expect(sections).toHaveLength(1);

        for (const section of sections) {
            const { parent } = section;
            Object.defineProperty(section, "parent", {
                get() {
                    look();
                    return parent;
                },
            });
        }
        cornet.select("img", ({ name }) => {
            found.push(name);
        });
        for (let index = 0; index < 100; index++) cornet.write("<img>");

        expect(look.mock.calls.length).toBeLessThan(10);
        // (Others than the last few don't wait for the end.)
        expect(found.length).toBeGreaterThan(50);

        cornet.end();

        expect(found).toHaveLength(100);
    });

    it("reads its options", () => {
        const [first] = trace(
            "p:big",
            ["<noscript><p id=a></p></noscript>x<br>"],
            {
                pseudos: { big: "[id]" },
                scriptingEnabled: false,
            },
        );

        expect(first).toMatch(/→ a$/u);
    });

    it.each(["div", "table"])(
        "adds text of a %s after that of a callback",
        (name) => {
            const cornet = new Cornet();
            cornet.select("i", () => {
                for (const text of filter(isText, cornet.root)) {
                    append(text, new Text("X"));
                }
            });
            cornet.write(`<${name}><i></i>A</b>`);
            cornet.end(`B</${name}>`);

            expect(textContent(cornet.root)).toBe("AXB");
        },
    );

    it("keeps the place of what a callback has removed", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        cornet.remove("i");
        cornet.select("i + table, div:contains(12a34)", ({ name }) => {
            found.push(name);
        });
        cornet.write("x<div>1<i>2</i>");
        cornet.write("a<table>3<i>4</i>");
        cornet.end("</table></div>");

        expect(found).toStrictEqual(["table", "div"]);
        expect(render(cornet.root)).toBe(
            "<html><head></head><body>x<div>1a3<table></table></div></body></html>",
        );
    });

    it("asks a function with `once` until it accepts an element, also at the end", () => {
        const cornet = new Cornet();
        const asked: string[] = [];
        const callback = vi.fn<() => void>();
        cornet.select(
            ({ name }) => {
                asked.push(name);
                return name === "body";
            },
            callback,
            { once: true },
        );
        cornet.end("x");

        expect(asked).toStrictEqual(["html", "head", "body"]);
        expect(callback).toHaveBeenCalledOnce();
    });

    it("asks a function once for each element", () => {
        const cornet = new Cornet();
        const asked: string[] = [];
        cornet.select(
            ({ name }) => {
                asked.push(name);
                return false;
            },
            () => {
                asked.push("reported");
            },
        );
        cornet.write("x<p><i></i>");
        cornet.end("</p><template><b></b></template>");

        expect(asked).toStrictEqual([
            "head",
            "i",
            "p",
            "template",
            "html",
            "body",
        ]);
    });

    it("starts a later selector with the next element that is closed", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        cornet.select("i", () => {
            for (const selector of ["*", "p:has(b) *"]) {
                cornet.select(selector, ({ name }) => {
                    found.push(`${selector} ${name}`);
                });
            }
        });
        cornet.write("x<p><b></b><i></i><s></s>");
        cornet.end("<u></u></p>");

        expect(found).toStrictEqual([
            "* u",
            "* p",
            "p:has(b) * u",
            "* html",
            "* body",
        ]);
    });

    it("doesn't report to a later selector what was closed but had to wait", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        // As long as there is only this, a `<frameset>` could replace it.
        cornet.write("<div><p id=old></p><svg><a id=old /></svg>");
        cornet.select("p, a", ({ attribs }) => {
            found.push(`id=${attribs["id"]}`);
        });
        cornet.write("<img><p id=new></p></div>");
        cornet.end();

        expect(found).toStrictEqual(["id=new"]);
    });

    it("stops with a signal", () => {
        const cornet = new Cornet();
        const controller = new AbortController();
        const found: string[] = [];
        cornet.select(
            "p",
            (element) => {
                found.push(textContent(element));
            },
            { signal: controller.signal },
        );
        cornet.write("x<p>a</p>");
        controller.abort();
        cornet.end("<p>b</p>");

        expect(found).toStrictEqual(["a"]);
    });
});
