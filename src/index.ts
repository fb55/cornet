import { compile, type Options } from "css-select";
import {
    type ChildNode,
    DomHandler,
    type DomHandlerOptions,
    type Element,
} from "domhandler";
import { removeElement } from "domutils";

/**
 * Settings of the handler: those of domhandler, and how selectors are read.
 * Pass the same object to htmlparser2's `Parser`, so that both agree on
 * `xmlMode` and the case of names.
 */
export interface CornetOptions
    extends
        DomHandlerOptions,
        Pick<
            Options<ChildNode, Element>,
            | "lowerCaseAttributeNames"
            | "lowerCaseTags"
            | "pseudos"
            | "quirksMode"
        > {}

/** A CSS selector, or a function that tests an element. */
export type ElementSelector = string | ((element: Element) => boolean);

/** When a selector stops, apart from the function `select()` returns. */
export interface SelectOptions {
    /** Stop after the first match. */
    once?: boolean;
    /** Stop once this is aborted. */
    signal?: AbortSignal | undefined;
}

/**
 * A handler for htmlparser2 that builds the document and reports the
 * elements a selector matches while the page is still being parsed.
 */
export class Cornet extends DomHandler {
    #selections: readonly ((element: Element) => void)[] = [];
    readonly #selectorOptions: Options<ChildNode, Element>;

    /**
     * @param options - Settings of the handler.
     */
    constructor(options?: CornetOptions) {
        super(undefined, options, (element) => {
            for (const report of this.#selections) report(element);
        });
        // The document changes between tests, so nothing can be cached.
        this.#selectorOptions = { ...options, cacheResults: false };
    }

    /**
     * Calls back for every element a selector matches, when it closes.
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
        const matches =
            typeof selector === "string"
                ? compile(selector, this.#selectorOptions)
                : selector;
        const { once, signal } = options ?? {};
        let active = true;
        const stop = (): void => {
            if (active) {
                active = false;
                this.#selections = this.#selections.filter(
                    (other) => other !== report,
                );
            }
        };
        function isActive(): boolean {
            if (signal?.aborted === true) stop();
            return active;
        }
        function report(element: Element): void {
            if (isActive() && matches(element) && isActive()) {
                if (once === true) stop();
                onMatch(element);
            }
        }
        this.#selections = [...this.#selections, report];
        return stop;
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
}
