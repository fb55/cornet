import {
    type ChildNode,
    type Document,
    type Element,
    hasChildren,
    isTag,
} from "domhandler";
import { html, Parser, type ParserOptions, type TreeAdapter } from "parse5";
import {
    adapter,
    type Htmlparser2TreeAdapterMap,
} from "parse5-htmlparser2-tree-adapter";

import type { Cornet as CornetClass, CornetOptions } from "../src/index.ts";
import type { Clock } from "./comparison.ts";

const createElement = adapter.createElement.bind(adapter);

/** The elements whose copies parse5 can put into other elements. */
const FORMATTING = new Set(
    "a b big code em font i nobr s small strike strong tt u".split(" "),
);

/** The number of each element, in the order in which they start. */
const numbers = new WeakMap<Element, number>();

/**
 * @param element - An element.
 * @returns Its number.
 */
export function numberOf(element: Element): number {
    return numbers.get(element) ?? -1;
}

/**
 * @param document - A document that was parsed without cornet.
 */
export function numberAll(document: Document): void {
    let count = 0;
    const stack: ChildNode[] = document.children.toReversed();
    for (let node = stack.pop(); node; node = stack.pop()) {
        if (isTag(node)) numbers.set(node, count++);
        if (hasChildren(node)) stack.push(...node.children.toReversed());
    }
}

function numbering(): typeof createElement {
    let count = 0;
    return (name, namespace, attributes) => {
        const element = createElement(name, namespace, attributes);
        numbers.set(element, count++);
        return element;
    };
}

/**
 * Numbers elements in the order in which parse5 creates them, which is the
 * same with and without cornet. Starts again at 0.
 */
export function numberFromStart(): void {
    adapter.createElement = numbering();
}

/** Parse5 without cornet, which knows when elements were closed. */
export class Reference {
    readonly clock: Clock = { closedAt: new Map(), now: 0 };
    readonly #parser: Parser<Htmlparser2TreeAdapterMap>;
    /** The elements that parse5 hasn't told to be closed. */
    readonly #others = new Set<Element>();
    /** The document, as far as it was parsed. */
    readonly document: Document;
    isAtEnd = false;

    /**
     * @param options - Settings of parse5.
     */
    constructor(options: ParserOptions<Htmlparser2TreeAdapterMap>) {
        const create = numbering();
        const treeAdapter: TreeAdapter<Htmlparser2TreeAdapterMap> = {
            ...adapter,
            createElement: (...rest) => {
                const element = create(...rest);
                this.#others.add(element);
                return element;
            },
            onItemPop: (element) => {
                this.#others.delete(element);
                this.clock.closedAt.set(numberOf(element), this.clock.now);
            },
        };
        this.#parser = new Parser({ ...options, treeAdapter });
        this.document = this.#parser.document;
    }

    /**
     * @param chunk - The next part of the page.
     */
    write(chunk: string): void {
        this.clock.now++;
        this.#parser.tokenizer.write(chunk, false);
        const { items } = this.#parser.openElements;
        for (const element of this.#others) {
            // (Parse5 doesn't tell when it puts a copy in the place of one of
            // these, so cornet takes them for open.)
            const canBeReplaced =
                element.namespace === html.NS.HTML &&
                FORMATTING.has(element.name);
            if (!canBeReplaced && !items.includes(element)) {
                this.#others.delete(element);
                this.clock.closedAt.set(numberOf(element), this.clock.now);
            }
        }
    }

    /** Ends the page, which closes the rest. */
    end(): void {
        this.isAtEnd = true;
        this.clock.now++;
        this.#parser.tokenizer.write("", true);
        for (const element of this.#others) {
            this.clock.closedAt.set(numberOf(element), this.clock.now);
        }
    }
}

/**
 * @param Cornet - The class to test.
 * @param options - Its options.
 * @returns One that numbers its elements.
 */
export function createCornet(
    Cornet: typeof CornetClass,
    options: CornetOptions,
): CornetClass & { isAtEnd: boolean } {
    let count = 0;
    class Numbering extends Cornet {
        isAtEnd = false;
        override onend(): void {
            this.isAtEnd = true;
            super.onend();
        }
        override onopentag(
            name: string,
            attribs: Record<string, string>,
        ): void {
            super.onopentag(name, attribs);
            const element = this.tagStack.at(-1);
            if (element && isTag(element)) {
                numbers.set(element, count++);
            }
        }
        override onreset(): void {
            count = 0;
            super.onreset();
        }
    }
    return new Numbering(options);
}
