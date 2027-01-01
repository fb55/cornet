import assert from "node:assert/strict";

import { render } from "dom-serializer";
import type { Element } from "domhandler";
import {
    append,
    appendChild,
    getElementsByTagName,
    removeElement,
    replaceElement,
    textContent,
} from "domutils";
import { describe, expect, it, vi } from "vitest";

import { Cornet } from "./index.js";

describe("parse5 reporting", () => {
    it("keeps a match when parse5 detaches a paragraph moved next to it", () => {
        const cornet = new Cornet();
        const seen = vi.fn<(element: Element) => void>();
        const found = vi.fn<(element: Element) => void>();
        cornet.select("span", seen);
        cornet.select("span:lang(en)", found);
        cornet.write("<html lang=en><section><span>News</span></section>");
        cornet.write("<b><p>Summary");
        const label = seen.mock.calls[0]?.[0];
        const [summary] = getElementsByTagName("p", cornet.root);
        assert.ok(label);
        assert.ok(summary);
        append(label, summary);
        cornet.end("</b></p>");

        expect(found).toHaveBeenCalledOnce();
        expect(found.mock.calls[0]?.[0]).toBe(label);
    });

    it("reports settled list items in closing order before the final scan", () => {
        const cornet = new Cornet();
        const first: (string | undefined)[] = [];
        cornet.select(
            "li",
            ({ attribs }) => {
                first.push(attribs["id"]);
            },
            { once: true },
        );
        cornet.write(
            `<main>${"<div>".repeat(80)}<ul><li id=outer><ul><li id=inner>x<br>`,
        );
        cornet.write("</li></ul></li>");
        cornet.end();

        expect(first).toStrictEqual(["inner"]);
    });

    it("has no circle if parse5 moves an element that got its new parent", () => {
        const cornet = new Cornet();
        cornet.write("<body>x<div><b><p>y");
        const [outer] = getElementsByTagName("div", cornet.root);
        const [inner] = getElementsByTagName("p", cornet.root);
        assert.ok(outer);
        assert.ok(inner);
        removeElement(inner);
        replaceElement(outer, inner);
        appendChild(inner, outer);
        // This moves the `<p>` from the `<b>` to the `<div>`, which is in it now.
        cornet.write("</b>");

        expect(render(cornet.root)).toBe(
            "<html><head></head><body>x<p><b><div><b></b></div>y</b></p></body></html>",
        );

        cornet.end("z");

        expect(textContent(cornet.root)).toBe("xyz");
    });

    it("doesn't put a removed element into one that is in it", () => {
        const cornet = new Cornet();
        cornet.write("<body>x<div><b><p>y");
        const [outer] = getElementsByTagName("div", cornet.root);
        const [inner] = getElementsByTagName("p", cornet.root);
        assert.ok(outer);
        assert.ok(inner);
        removeElement(inner);
        appendChild(inner, outer);
        cornet.write("</b>");

        expect(inner.parent).toBeNull();

        cornet.end("z");

        expect(textContent(inner)).toBe("yz");
        expect(textContent(cornet.root)).toBe("x");
    });

    it("doesn't put an element into itself if it got the table next to it", () => {
        const cornet = new Cornet();
        cornet.write("<body>x<table><b><p>y");
        const [table] = getElementsByTagName("table", cornet.root);
        const [paragraph] = getElementsByTagName("p", cornet.root);
        assert.ok(table);
        assert.ok(paragraph);
        appendChild(paragraph, table);
        // This moves the `<p>` from the `<b>` to before the `<table>`.
        cornet.write("</b>");

        expect(render(cornet.root)).toBe(
            "<html><head></head><body>x<b><p><b><table></table>y</b></p></b></body></html>",
        );

        cornet.end("z");

        expect(textContent(cornet.root)).toContain("xy");
    });

    it("finds an image where it was before the callback for a link moved it", () => {
        const cornet = new Cornet();
        const callback = vi.fn<(element: Element) => void>();
        cornet.select("a", () => {
            for (const image of getElementsByTagName("img", cornet.root)) {
                appendChild(cornet.root, image);
            }
        });
        cornet.select("p:has(img)", callback);
        cornet.write("<body>x<p><a>1</a>");
        cornet.write("<img><a>2</a>");
        cornet.end("</p>");

        expect(callback).toHaveBeenCalledOnce();
    });

    it("has no circle if parse5 moves an element with a match in it", () => {
        const asked = vi.fn<(element: Element) => boolean>(() => {
            assert.ok(asked.mock.calls.length < 20, "There is a circle");
            return false;
        });
        const cornet = new Cornet({ pseudos: { asked } });
        cornet.select("u", vi.fn<() => void>());
        cornet.select(":asked p", vi.fn<() => void>());
        cornet.write("<body>x<h1></h1><div><b><p><u></u>");
        const [heading] = getElementsByTagName("h1", cornet.root);
        const [outer] = getElementsByTagName("div", cornet.root);
        const [inner] = getElementsByTagName("p", cornet.root);
        assert.ok(heading);
        assert.ok(outer);
        assert.ok(inner);
        removeElement(inner);
        replaceElement(outer, inner);
        appendChild(inner, outer);
        // The `<u>` is reported while the `<div>` is in the `<p>`.
        cornet.write("y");
        appendChild(heading, outer);
        // This moves the `<p>` into the `<div>`.
        cornet.end("</b>");

        expect(inner.parent).toBe(outer);
        expect(asked.mock.calls.map(([{ name }]) => name)).toContain("body");
    });

    it("counts an element once that callbacks and parse5 have moved", () => {
        const cornet = new Cornet();
        const callback = vi.fn<(element: Element) => void>();
        cornet.select("u", () => {
            for (const paragraph of getElementsByTagName("p", cornet.root)) {
                removeElement(paragraph);
            }
        });
        cornet.select("div > u:nth-last-child(3)", callback);
        cornet.write("<body>x<div><u></u><b><p>y");
        const [bold] = getElementsByTagName("b", cornet.root);
        const [paragraph] = getElementsByTagName("p", cornet.root);
        assert.ok(bold);
        assert.ok(paragraph);
        append(bold, paragraph);
        cornet.write("z");
        cornet.end("</b></p></div>");

        expect(callback).toHaveBeenCalledOnce();
    });
});
