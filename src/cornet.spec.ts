import { render } from "dom-serializer";
import type { Element } from "domhandler";
import { Parser } from "htmlparser2";
import { describe, expect, it, vi } from "vitest";

import { Cornet, type CornetOptions, type ElementSelector } from "./index.js";

/**
 * Parses a page.
 *
 * @param selector - The selector.
 * @param html - The page.
 * @param options - Settings for the handler.
 * @returns The names (and ids) of what the selector reports.
 */
function select(
    selector: ElementSelector,
    html: string,
    options?: CornetOptions,
): string[] {
    const cornet = new Cornet(options);
    const found: string[] = [];
    cornet.select(selector, (element) => {
        found.push(name(element));
    });
    new Parser(cornet, options).end(html);
    return found;
}

/**
 * @param element - An element.
 * @returns Its name, and its id if it has one.
 */
function name(element: Element): string {
    const { id } = element.attribs;
    return id ? `${element.name}#${id}` : element.name;
}

// oxlint-disable-next-line max-lines-per-function, max-statements -- The tests of one class.
describe("cornet", () => {
    it("reports an element when its closing tag was read", () => {
        const cornet = new Cornet();
        const callback = vi.fn<(element: Element) => void>();
        cornet.select("p", callback);
        const parser = new Parser(cornet);

        parser.write("<div><p>one <b>two</b>");

        expect(callback).not.toHaveBeenCalled();

        parser.write("</p>");

        expect(callback).toHaveBeenCalledOnce();

        const [[element] = []] = callback.mock.calls;

        expect(element).toMatchObject({
            children: [{ data: "one " }, { name: "b" }],
            parent: { name: "div" },
        });
    });

    it("reports inner elements before outer ones", () => {
        expect(
            select("i, b, p", "<p><b id=1><i></i></b><b id=2></b></p>"),
        ).toStrictEqual(["i", "b#1", "b#2", "p"]);
    });

    it("uses the selectors of css-select", () => {
        const html =
            "<ul class=a><li id=1><li id=2 title=x><li id=3><b></b></ul>";

        expect(select(".a > li + li", html)).toStrictEqual(["li#2", "li#3"]);
        expect(select("li[title^=x]", html)).toStrictEqual(["li#2"]);
        expect(select("li:first-child", html)).toStrictEqual(["li#1"]);
        expect(select("li:has(b)", html)).toStrictEqual(["li#3"]);
        expect(select("li:not(:has(b))", html)).toStrictEqual(["li#1", "li#2"]);
    });

    it("throws for a selector css-select can't read", () => {
        const cornet = new Cornet();

        expect(() => cornet.select("a:foo", vi.fn<() => void>())).toThrow(
            "Unknown pseudo-class :foo",
        );
    });

    it("accepts a function in place of a selector", () => {
        expect(
            select(
                ({ attribs: { id } }) => id !== "1",
                "<p id=1><p id=2><p id=3>",
            ),
        ).toStrictEqual(["p#2", "p#3"]);
    });

    it("removes elements", () => {
        const cornet = new Cornet();
        cornet.remove("script");
        new Parser(cornet).end("<p>a<script></script>b</p><script></script>");

        expect(cornet.dom).toMatchObject([
            { children: [{ data: "a" }, { data: "b" }] },
        ]);
    });

    it("removes elements while they are being reported", () => {
        const cornet = new Cornet();
        const found: string[] = [];

        cornet.remove("i");
        cornet.select("i", (element) => {
            found.push(name(element));
        });
        new Parser(cornet).end("<p><i id=1></i><i id=2></i></p>");

        expect(found).toStrictEqual(["i#1", "i#2"]);
        expect(render(cornet.root)).toBe("<p></p>");
    });

    // oxlint-disable-next-line max-lines-per-function -- The ways to stop a selector.
    describe("stopping a selector", () => {
        const html = "<p id=1></p><p id=2></p><p id=3></p>";

        it("stops when the returned function is called", () => {
            const cornet = new Cornet();
            const found: string[] = [];
            const stop = cornet.select("p", (element) => {
                found.push(name(element));
                stop();
            });
            new Parser(cornet).end(html);

            expect(found).toStrictEqual(["p#1"]);
        });

        it("stops after the first match with `once`", () => {
            const cornet = new Cornet();
            const found: string[] = [];

            cornet.remove("p", { once: true });
            cornet.select(
                "p",
                (element) => {
                    found.push(name(element));
                },
                { once: true },
            );
            new Parser(cornet).end(html);

            expect(found).toStrictEqual(["p#1"]);
            expect(cornet.dom).toHaveLength(2);
        });

        it("stops when a signal is aborted", () => {
            const cornet = new Cornet();
            const controller = new AbortController();
            const found: string[] = [];
            const { signal } = controller;

            cornet.select(
                "p",
                (element) => {
                    found.push(name(element));
                    controller.abort();
                },
                { signal },
            );
            new Parser(cornet).end(html);

            expect(found).toStrictEqual(["p#1"]);
        });

        it("doesn't call back if the signal is aborted by the function that tests", () => {
            const cornet = new Cornet();
            const controller = new AbortController();
            const callback = vi.fn<() => void>();
            const test = vi.fn<() => boolean>(() => {
                controller.abort();
                return true;
            });

            cornet.select(test, callback, { signal: controller.signal });
            new Parser(cornet).end(html);

            expect(test).toHaveBeenCalledOnce();
            expect(callback).not.toHaveBeenCalled();
        });

        it("doesn't test an element if another callback has just stopped it", () => {
            const cornet = new Cornet();
            const test = vi.fn<() => boolean>();

            cornet.select("p", () => {
                stop();
            });
            const stop = cornet.select(test, vi.fn<() => void>());
            new Parser(cornet).end(html);

            expect(test).not.toHaveBeenCalled();
        });
    });

    it("tests a selector added by a callback from the next element on", () => {
        const cornet = new Cornet();
        const found: [first: string, second: string][] = [];

        cornet.select("p", (first) => {
            cornet.select("p", (second) => {
                found.push([name(first), name(second)]);
            });
        });
        new Parser(cornet).end("<p id=1></p><p id=2></p>");

        expect(found).toStrictEqual([["p#1", "p#2"]]);
    });

    it("reads selectors with the options of the handler", () => {
        const xml = "<Feed><Item Id='1'/><item Id='2'/></Feed>";

        expect(select("Item[Id]", xml, { xmlMode: true })).toStrictEqual([
            "Item",
        ]);
        expect(select("Item", xml)).toStrictEqual(["item#2", "item#1"]);
        expect(
            select(":titled", "<p title=x id=1><p id=2>", {
                pseudos: { titled: "[title]" },
            }),
        ).toStrictEqual(["p#1"]);
    });

    it("starts again when the parser is reset", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        cornet.select("p > b", (element) => {
            found.push(name(element));
        });
        const parser = new Parser(cornet);

        parser.write("<p><b id=1></b><b id=2>");
        parser.reset();
        parser.end("<b id=3></b><p><b id=4></b>");

        expect(found).toStrictEqual(["b#1", "b#4"]);
    });

    it("tests only elements that close after `select()` was called", () => {
        const cornet = new Cornet();
        const found: string[] = [];
        const parser = new Parser(cornet);
        parser.write("<p id=1></p><p id=2>");
        cornet.select("p", (element) => {
            found.push(name(element));
        });
        parser.end("</p><p id=3></p>");

        expect(found).toStrictEqual(["p#2", "p#3"]);
    });

    /*
     * An element is tested when it closes, and nothing after it is known
     * then. These are wrong, and stay so until matches wait until they are
     * certain.
     */
    describe("selectors that depend on later content", () => {
        const list = "<ul><li id=1></li><li id=2></li><li id=3></li></ul>";

        it.each([
            [":last-child", "li:last-child", ["li#1", "li#2", "li#3"]],
            [":only-child", "li:only-child", ["li#1"]],
            [":nth-last-child()", "li:nth-last-child(2)", []],
            [":not(:last-child)", "li:not(:last-child)", []],
            [":has(+ li)", "li:has(+ li)", []],
            ["an ancestor", "ul:has([id='3']) > li", ["li#3"]],
        ])("matches %s too early", (_title, selector, expected) => {
            expect(select(selector, list)).toStrictEqual(expected);
        });

        it("matches the document as callbacks left it", () => {
            const cornet = new Cornet();
            const found: string[] = [];
            cornet.remove("script");
            cornet.select("script + p", (element) => {
                found.push(name(element));
            });
            new Parser(cornet).end("<div><script></script><p></p></div>");

            expect(found).toStrictEqual([]);
        });
    });
});
