// oxlint-disable-next-line import/no-nodejs-modules -- The package runs in Node.js.
import { EventEmitter } from "node:events";

import { compile } from "css-select";
import {
    type ChildNode,
    DomHandler,
    type DomHandlerOptions,
    type Element,
} from "domhandler";
import { removeElement } from "domutils";

/** Tests an element. */
// oxlint-disable-next-line import/group-exports -- Each type is exported where it is declared.
export type ElementTest = (element: Element) => boolean;

/** The events of a handler, and what their listeners receive. */
// oxlint-disable-next-line import/group-exports -- Each type is exported where it is declared.
export interface CornetEvents {
    dom: [dom: ChildNode[]];
    element: [element: Element];
}

/** A handler for htmlparser2 that reports elements while the page is parsed. */
export class Cornet extends DomHandler {
    // oxlint-disable-next-line unicorn/prefer-event-target -- The listeners receive values, not events.
    readonly #events = new EventEmitter();

    /**
     * @param options - Settings for the handler.
     */
    constructor(options?: DomHandlerOptions) {
        super(
            (_error, dom) => {
                this.#events.emit("dom", dom);
            },
            options,
            (element) => {
                this.#events.emit("element", element);
            },
        );
    }

    /**
     * Calls a listener whenever an element has closed or the document is complete.
     *
     * @param event - `element` or `dom`.
     * @param listener - Receives the element, or the nodes of the document.
     * @returns The handler.
     */
    on<Name extends keyof CornetEvents>(
        event: Name,
        listener: (...values: CornetEvents[Name]) => void,
    ): this {
        this.#events.on(event, listener);
        return this;
    }

    /**
     * Stops calling a listener.
     *
     * @param event - The event it was added for.
     * @param listener - The listener, or what `select` returned.
     * @returns The handler.
     */
    removeListener<Name extends keyof CornetEvents>(
        event: Name,
        listener: (...values: CornetEvents[Name]) => void,
    ): this {
        this.#events.removeListener(event, listener);
        return this;
    }

    /**
     * Calls back for every element a selector matches, when it closes.
     *
     * @param selector - A selector, or a function that tests an element.
     * @param callback - Receives the element.
     * @returns The listener, for `removeListener`.
     */
    select(
        selector: string | ElementTest,
        // oxlint-disable-next-line promise/prefer-await-to-callbacks -- It is called for every match.
        callback: (element: Element) => void,
    ): (element: Element) => void {
        // The document changes between tests, so nothing can be cached.
        const options = { cacheResults: false };
        const matches =
            typeof selector === "string"
                ? compile<ChildNode, Element>(selector, options)
                : selector;
        function listener(element: Element): void {
            // oxlint-disable-next-line node/callback-return, promise/prefer-await-to-callbacks -- It is called for every match.
            if (matches(element)) callback(element);
        }
        this.on("element", listener);
        return listener;
    }

    /**
     * Removes every element a selector matches from the document.
     *
     * @param selector - A selector, or a function that tests an element.
     * @returns The listener, for `removeListener`.
     */
    remove(selector: string | ElementTest): (element: Element) => void {
        return this.select(selector, removeElement);
    }
}
