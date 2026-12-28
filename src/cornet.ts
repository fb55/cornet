import {
    type ChildNode,
    DomHandler,
    type DomHandlerOptions,
    type Element,
} from "domhandler";
import { removeElement } from "domutils";

import {
    type ElementSelector,
    Matching,
    type MatchingOptions,
    type SelectOptions,
} from "./matching/matching.js";

/**
 * Settings of the handler: those of domhandler, and how selectors are read.
 * Pass the same object to htmlparser2's `Parser`, so that both agree on
 * `xmlMode` and the case of names.
 */
export interface CornetOptions extends DomHandlerOptions, MatchingOptions {}

/**
 * A handler for htmlparser2 that builds the document and reports the
 * elements a selector matches while the page is still being parsed.
 */
export class Cornet extends DomHandler {
    readonly #matching: Matching;

    /**
     * @param options - Settings of the handler.
     */
    constructor(options?: CornetOptions) {
        super(undefined, options, (element) => {
            this.#matching.mark(element);
            this.#matching.close(element);
        });
        this.#matching = new Matching(options);
    }

    /**
     * Calls back for every element a selector matches, when the closing tag
     * was read that makes this certain: usually that of the element.
     *
     * @param selector - A selector, or a function that tests an element.
     * @param onMatch - Receives the element. It may change the document.
     * @param options - When to stop.
     * @returns A function that stops the selector.
     */
    select(
        selector: ElementSelector,
        onMatch: (element: Element) => void,
        options?: SelectOptions,
    ): () => void {
        return this.#matching.select(selector, onMatch, options);
    }

    /**
     * Removes every element a selector matches from the document.
     *
     * @param selector - A selector, or a function that tests an element.
     * @param options - When to stop.
     * @returns A function that stops the selector.
     */
    remove(selector: ElementSelector, options?: SelectOptions): () => void {
        return this.select(selector, removeElement, options);
    }

    override onend(): void {
        this.#matching.end(this.root);
        super.onend();
    }

    protected override addNode(node: ChildNode): void {
        super.addNode(node);
        this.#matching.view?.add(node);
    }
}
