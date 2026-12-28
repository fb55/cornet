import {
    type ChildNode,
    Element,
    hasChildren,
    isTag,
    type ParentNode,
} from "domhandler";
import {
    append,
    appendChild,
    getElementsByTagName,
    prepend,
    removeElement,
    replaceElement,
} from "domutils";

import type { Random } from "./random.ts";

function wrap(element: Element): void {
    const wrapper = new Element("b", { x: "1" });
    replaceElement(element, wrapper);
    appendChild(wrapper, element);
}

const EDITS: readonly [
    (element: Element) => void,
    ...((element: Element) => void)[],
] = [
    removeElement,
    removeElement,
    wrap,
    (element) => replaceElement(element, new Element("a", {})),
    (element) => prepend(element, new Element("a", {})),
    (element) => append(element, new Element("a", {})),
];

// Removes a node before an element or before one of its ancestors, or moves it
// to the end of the document. (Those after them can be open, and parse5 looks
// where these are. In an open element, it could move the node again.)
function moveOther(random: Random, element: Element): void {
    const others: ChildNode[] = [];
    let top: ChildNode | ParentNode = element;
    while (top.parent) {
        for (const child of top.parent.children) {
            if (child === top) break;
            others.push(child);
        }
        top = top.parent;
    }
    const other = random.pick([element, ...others]);
    removeElement(other);
    if (hasChildren(top) && random.chance(50)) appendChild(top, other);
}

/**
 * Removes, replaces or wraps an element, puts another one next to it, or takes
 * out a node that comes before it.
 *
 * @param random - Where the choices come from.
 * @param element - An element.
 */
export function edit(random: Random, element: Element): void {
    if (!element.parent) return;
    if (random.chance(25)) moveOther(random, element);
    else random.pick(EDITS)(element);
}

/**
 * Puts an element in the place of its parent, and the parent into it.
 *
 * @param random - Where the choices come from.
 * @param element - An element.
 */
export function swap(random: Random, element: Element): void {
    const { parent } = element;
    if (!parent?.parent || !isTag(parent)) return;
    removeElement(element);
    replaceElement(parent, element);
    const inside = getElementsByTagName("*", element);
    appendChild(random.pick([element, ...inside]), parent);
}
