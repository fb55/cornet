import {
    type ChildNode,
    type Document,
    type Element,
    hasChildren,
    isTag,
} from "domhandler";

import type { Cornet as CornetClass, CornetOptions } from "../src/index.ts";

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
