import { _compileUnsafe, type Options } from "css-select";
import { parse, type Selector } from "css-what";
import { type AnyNode, Document, type Element, isTag } from "domhandler";

import { levelOf, splitAtAncestor } from "./timing.js";
import { View } from "./view.js";

/** How selectors are read. */
export type MatchingOptions = Pick<
    Options<AnyNode, Element>,
    | "lowerCaseAttributeNames"
    | "lowerCaseTags"
    | "pseudos"
    | "quirksMode"
    | "xmlMode"
>;

/** A CSS selector, or a function that tests an element. */
export type ElementSelector = string | ((element: Element) => boolean);

/** When a selector stops, apart from the function `select()` returns. */
export interface SelectOptions {
    /** Stop after the first match. */
    once?: boolean;
    /** Stop once this is aborted. */
    signal?: AbortSignal | undefined;
}

type Test = (element: Element) => boolean;

interface Selection extends SelectOptions {
    /** The selector, or for `li:last-child a` that of the `li`. */
    matches: Test;
    /** For `li:last-child a`, the selector of the `a`. */
    inside: Test | undefined;
    /** The elements in which `inside` was tested. */
    done: WeakSet<AnyNode>;
    /** The ancestors that didn't match, but have others for `inside` in them. */
    waiting: WeakSet<AnyNode>;
    /** Tests an element right before it is reported. */
    test: Test | undefined;
    onMatch: (element: Element) => void;
    /** How many levels above an element the closing tag is that settles it. */
    level: number;
    /** How many elements were closed before: these are left out. */
    skipped: number;
    /** What was found, if it can be found again. */
    reported: WeakSet<Element> | undefined;
}

/** Selectors that need more of the document than an element and its ancestors. */
const LOOKS_AROUND = /[+<~]|:(?!(?:is|matches|not|where)\()/iu;
/** What `:scope` stands for: as for `selectAll()`, it isn't an element. */
const SCOPE = new Document([]);

function isTemplate({ name }: Element): boolean {
    return name === "template";
}

/** The selectors, which are tested when the parser closes an element. */
export class Matching {
    /** The document as parsed, if a selector needs that. */
    view: View | undefined;
    /** How many elements were closed. */
    #count = 0;
    /** What `#count` was then: with parse5, or once a selector is late. */
    #closedAt: WeakMap<Element, number> | undefined;
    /** Whether parse5 builds the document, which can move open elements. */
    readonly #isTree: boolean;
    readonly #options: MatchingOptions;
    readonly #selections = new Set<Selection>();
    #found: [Selection, Element][] = [];
    /** Whether nodes are a `<template>` or in one. */
    readonly #templates = new WeakMap<AnyNode, boolean>();

    /**
     * @param options - How selectors are read.
     * @param view - The document as parsed by parse5.
     */
    constructor(options: MatchingOptions = {}, view?: View) {
        this.#options = options;
        this.#isTree = view !== undefined;
        if (view) this.#closedAt = new WeakMap();
        this.view = view;
    }

    /**
     * @param selector - A selector, or a function that tests an element.
     * @param onMatch - Receives the element.
     * @param options - When to stop.
     * @returns A function that stops the selector.
     */
    select(
        selector: ElementSelector,
        onMatch: (element: Element) => void,
        options?: SelectOptions,
    ): () => void {
        const selection: Selection = {
            ...options,
            done: new WeakSet(),
            inside: undefined,
            level: 0,
            matches: () => true,
            onMatch,
            reported: undefined,
            skipped: this.#count,
            test: undefined,
            waiting: new WeakSet(),
        };
        if (this.#count > 0) this.#closedAt ??= new WeakMap();
        if (typeof selector === "string") {
            const { pseudos } = this.#options;
            const around = { isTree: this.#isTree, pseudos };
            const [main, inside] = splitAtAncestor(parse(selector), around);
            const level = Math.max(0, levelOf(main, around));
            if (level > 0 || LOOKS_AROUND.test(selector)) {
                this.view ??= new View();
            }
            selection.level = level;
            selection.matches = this.#compile(main);
            selection.inside = inside && this.#compile(inside);
        } else selection.test = selector;
        // (If callbacks move an element, these can find it again. With parse5,
        // the end tests all of them again.)
        if (this.#isTree || selection.level > 0 || selection.inside) {
            selection.reported = new WeakSet();
        }
        this.#selections.add(selection);

        return () => {
            this.#selections.delete(selection);
        };
    }

    /**
     * Remembers when an element was closed, for selectors that are added later.
     *
     * @param element - The element.
     * @param isOpen - Whether it is open instead, maybe again.
     */
    mark(element: Element, isOpen = false): void {
        this.#count++;
        const time = isOpen ? Number.POSITIVE_INFINITY : this.#count;
        this.#closedAt?.set(element, time);
    }

    /**
     * Reports the elements that are settled once this one is closed.
     *
     * @param closed - The element.
     */
    close(closed: Element): void {
        for (const selection of this.#selections) {
            if (this.#isActive(selection)) {
                this.#testBelow(selection, closed, selection.level);
            }
        }
        this.#report();
    }

    /**
     * Reports the elements that the end of the document settles.
     *
     * @param root - The document.
     */
    end(root: Document): void {
        // (A function in `pseudos` can add more, for which it is too late.)
        const selections = [...this.#selections];
        for (const selection of selections) {
            if (this.#isActive(selection)) {
                const { level } = selection;
                // (Parse5 can have moved elements, so all are tested again.)
                if (this.#isTree || level === Number.POSITIVE_INFINITY) {
                    this.#testAll(selection, root);
                } else this.#testBelow(selection, root, level, true);
            }
        }
        this.#report();
    }

    #compile(selector: Selector[][]): Test {
        const matches = _compileUnsafe<AnyNode, Element>(
            selector,
            {
                ...this.#options,
                adapter: this.view?.adapter,
                // The document changes between tests.
                cacheResults: false,
            },
            SCOPE,
        );
        // Css-select would look for these next to the document.
        return matches.shouldTestNextSiblings === true ? () => false : matches;
    }

    #childrenOf(node: AnyNode): readonly AnyNode[] {
        return this.view?.childrenOf(node) ?? [];
    }

    // Tests the elements this far below a node, at the end also those above.
    #testBelow(
        selection: Selection,
        node: AnyNode,
        depth: number,
        isEnd = false,
    ): void {
        if (isTag(node) && (isEnd || depth === 0)) {
            this.#test(selection, node, isEnd);
        }
        if (depth === 0 || depth === Number.POSITIVE_INFINITY) return;
        for (const child of this.#childrenOf(node)) {
            this.#testBelow(selection, child, depth - 1, isEnd);
        }
    }

    #test(selection: Selection, element: Element, isEnd: boolean): void {
        const { done, inside, matches, waiting } = selection;
        if (!inside) {
            if (matches(element)) this.#add(selection, element);
            return;
        }
        // Asking an ancestor can take long, as in `div:has(img) p`. So this
        // looks first whether there is still a `<p>` in it.
        const isWaiting =
            isEnd ||
            this.#childrenOf(element).some(
                (node) => isTag(node) && (inside(node) || waiting.has(node)),
            );
        if (!isWaiting) return;
        if (matches(element)) {
            for (const inner of this.#elementsIn(element, done)) {
                if (inside(inner)) this.#add(selection, inner);
            }
        } else waiting.add(element);
    }

    // Tests all elements that weren't reported yet.
    #testAll(selection: Selection, root: Document): void {
        const { inside, matches, once, test } = selection;
        const known = new WeakMap<AnyNode, boolean>();
        for (const element of this.#elementsIn(root)) {
            // This can ask functions of the user, so it stops early.
            const isDone =
                once === true && !test && this.#found.at(-1)?.[0] === selection;
            if (isDone || !this.#isActive(selection)) return;
            const isMatch = inside
                ? inside(element) && this.#isIn(element, matches, known)
                : matches(element);
            if (isMatch) this.#add(selection, element);
        }
    }

    // In the order of the document, without what is in those that are done.
    #elementsIn(top: AnyNode, done = new WeakSet<AnyNode>()): Element[] {
        const elements: Element[] = [];
        const stack = [top];
        for (let node = stack.pop(); node; node = stack.pop()) {
            if (node !== top && isTag(node)) elements.push(node);
            if (!done.has(node)) {
                done.add(node);
                for (const child of this.#childrenOf(node).toReversed()) {
                    if (isTag(child)) stack.push(child);
                }
            }
        }
        return elements;
    }

    // (Like css-select, this leaves out what is in a `<template>`.)
    #add(selection: Selection, element: Element): void {
        const { reported, skipped } = selection;
        if (
            reported?.has(element) !== true &&
            (skipped === 0 || (this.#closedAt?.get(element) ?? 0) > skipped) &&
            (this.#options.xmlMode === true ||
                !this.#isIn(element, isTemplate, this.#templates))
        ) {
            reported?.add(element);
            this.#found.push([selection, element]);
        }
    }

    // Whether an ancestor matches. `known` has the same for nodes themselves.
    #isIn(
        element: Element,
        matches: Test,
        known: WeakMap<AnyNode, boolean>,
    ): boolean {
        const passed: AnyNode[] = [];
        let isInside = false;
        let node = this.#parentOf(element);
        while (node && !isInside) {
            const before = known.get(node);
            isInside = before ?? (isTag(node) && matches(node));
            passed.push(node);
            node = before === undefined ? this.#parentOf(node) : null;
        }
        for (const parent of passed) known.set(parent, isInside);
        return isInside;
    }

    #parentOf(node: AnyNode): AnyNode | null {
        return this.view ? this.view.parentOf(node) : node.parent;
    }

    // All selectors come first, so callbacks don't change what they find.
    #report(): void {
        if (this.#found.length === 0) return;
        const found = this.#found;
        this.#found = [];
        for (const [selection, element] of found) {
            const { once, onMatch, test } = selection;
            if (
                this.#isActive(selection) &&
                (!test || test(element)) &&
                // The test can stop the selector.
                this.#isActive(selection)
            ) {
                if (once === true) this.#selections.delete(selection);
                this.view?.keep(element);
                onMatch(element);
            }
        }
    }

    #isActive(selection: Selection): boolean {
        if (selection.signal?.aborted === true) {
            this.#selections.delete(selection);
        }
        return this.#selections.has(selection);
    }
}
