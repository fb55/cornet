import { Parser } from "htmlparser2";
import { describe, expect, it, vi } from "vitest";

import Cornet from "./index.js";

/** Parses a page and returns the names (and ids) of what a selector reports. */
function select(selector, html, options) {
    const cornet = new Cornet(options);
    const found = [];
    cornet.select(selector, (element) => found.push(name(element)));
    new Parser(cornet, options).end(html);
    return found;
}

function name(element) {
    const { id } = element.attribs;
    return id ? `${element.name}#${id}` : element.name;
}

describe("cornet", () => {
    it("reports an element when its closing tag was read", () => {
        const cornet = new Cornet();
        const callback = vi.fn();
        cornet.select("p", callback);
        const parser = new Parser(cornet);

        parser.write("<div><p>one <b>two</b>");
        expect(callback).not.toHaveBeenCalled();
        parser.write("</p>");
        expect(callback).toHaveBeenCalledOnce();

        const [[element]] = callback.mock.calls;
        expect(element.children).toHaveLength(2);
        expect(element.parent.name).toBe("div");
    });

    it("reports inner elements before outer ones", () => {
        expect(
            select("i, b, p", "<p><b id=1><i></i></b><b id=2></b></p>")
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
        expect(() => cornet.select("a:foo", () => {})).toThrow(
            "Unknown pseudo-class :foo"
        );
    });

    it("accepts a function in place of a selector", () => {
        expect(
            select(({ attribs }) => attribs.id > 1, "<p id=1><p id=2><p id=3>")
        ).toStrictEqual(["p#2", "p#3"]);
    });

    it("removes elements", () => {
        const cornet = new Cornet();
        cornet.remove("script");
        new Parser(cornet).end("<p>a<script></script>b</p><script></script>");

        // An element without a parent stays in `dom`.
        expect(cornet.dom).toHaveLength(2);
        expect(cornet.dom[0].children).toMatchObject([
            { type: "text", data: "ab" },
        ]);
    });

    it("returns the listener, so that a selector can be stopped", () => {
        const cornet = new Cornet();
        const callback = vi.fn();
        const listener = cornet.select("p", callback);
        const parser = new Parser(cornet);

        parser.write("<p></p>");
        cornet.removeListener("element", listener);
        parser.write("<p></p>");
        expect(callback).toHaveBeenCalledOnce();
    });

    it("reports every element and the document as events", () => {
        const cornet = new Cornet();
        const elements = [];
        const documents = vi.fn();
        cornet.on("element", (element) => elements.push(name(element)));
        cornet.on("dom", documents);
        new Parser(cornet).end("<p><b></b></p>");

        expect(elements).toStrictEqual(["b", "p"]);
        expect(documents).toHaveBeenCalledExactlyOnceWith(cornet.dom);
    });

    it("tests only elements that close after `select()` was called", () => {
        const cornet = new Cornet();
        const found = [];
        const parser = new Parser(cornet);
        parser.write("<p id=1></p><p id=2>");
        cornet.select("p", (element) => found.push(name(element)));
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
            ["an ancestor", "ul:has(#\\33 ) > li", ["li#3"]],
        ])("matches %s too early", (_title, selector, expected) => {
            expect(select(selector, list)).toStrictEqual(expected);
        });

        it("matches the document as callbacks left it", () => {
            const cornet = new Cornet();
            const found = [];
            cornet.remove("script");
            cornet.select("script + p", (element) => found.push(element));
            new Parser(cornet).end("<div><script></script><p></p></div>");
            expect(found).toStrictEqual([]);
        });
    });
});
