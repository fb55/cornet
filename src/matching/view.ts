import type { Options } from "css-select";
import {
    type AnyNode,
    type ChildNode,
    type Element,
    isCDATA,
    isTag,
    isText,
    type ParentNode,
} from "domhandler";
import {
    getAttributeValue,
    getChildren,
    getName,
    hasAttrib,
    prevElementSibling,
    removeSubsets,
} from "domutils";

/**
 * Shows css-select where the parser has put the elements, also after a
 * callback has removed, replaced or wrapped the one it got.
 */
export class View {
    /** The children of these parents. */
    readonly #children = new WeakMap<AnyNode, ChildNode[]>();
    /** Where in these a node was found last: the next one isn't far. */
    readonly #positions = new WeakMap<ChildNode[], number>();
    /** The parents of elements that a callback got, and of all around them. */
    readonly #parents = new WeakMap<AnyNode, ParentNode | null>();

    /** How css-select reads the document. */
    readonly adapter: NonNullable<Options<AnyNode, Element>["adapter"]> = {
        getAttributeValue,
        getChildren: (node) => this.#below(node),
        getName,
        getParent: (node) => this.parentOf(node),
        getSiblings: (node) => {
            const parent = this.parentOf(node);
            return parent ? this.childrenOf(parent) : [node];
        },
        getText: (node) => this.#textOf(node),
        hasAttrib,
        isTag,
        prevElementSibling: (node) => {
            const parent = this.parentOf(node);
            const siblings = parent && this.#children.get(parent);
            if (!siblings) return prevElementSibling(node);
            const last = this.#positions.get(siblings) ?? 0;
            let index = siblings.indexOf(node, last);
            if (index === -1) index = siblings.indexOf(node);
            this.#positions.set(siblings, index);
            while (--index >= 0) {
                const sibling = siblings[index];
                if (sibling && isTag(sibling)) return sibling;
            }
            return null;
        },
        removeSubsets,
    };

    /**
     * @param node - A node.
     * @returns Its parent, as parsed.
     */
    parentOf(node: AnyNode): ParentNode | null {
        const parent = this.#parents.get(node);
        return parent === undefined ? node.parent : parent;
    }

    /**
     * @param node - A node.
     * @returns Its children, as parsed, or with others from a callback.
     */
    childrenOf(node: AnyNode): ChildNode[] {
        return this.#children.get(node) ?? getChildren(node);
    }

    /**
     * Remembers where an element and its ancestors are, before a callback gets it.
     *
     * @param element - The element.
     */
    keep(element: Element): void {
        let node: ParentNode | null = element;
        while (node && !this.#parents.has(node)) {
            const { parent }: ParentNode = node;
            this.#parents.set(node, parent);
            if (parent && !this.#children.has(parent)) {
                const children = this.#below(parent);
                this.#children.set(parent, children);
                for (const child of children) this.#parents.set(child, parent);
            }
            node = parent;
        }
    }

    /**
     * The parser has added a node to its parent.
     *
     * @param node - The node.
     * @param next - The one it was put before, if it isn't the last.
     */
    add(node: ChildNode, next?: ChildNode | null): void {
        const { parent } = node;
        const siblings = parent && this.#children.get(parent);
        if (!siblings) return;
        this.#setParent(node, parent);
        // (A callback can have put the next one here: then it isn't known.)
        const index = next ? siblings.lastIndexOf(next) : -1;
        siblings.splice(index === -1 ? siblings.length : index, 0, node);
    }

    /**
     * The parser is about to take a node from its parent.
     *
     * @param node - The node.
     */
    remove(node: ChildNode): void {
        // (A callback can have moved it: it may not be in two lists.)
        for (const parent of new Set([node.parent, this.parentOf(node)])) {
            const siblings = parent && this.#children.get(parent);
            const index = siblings?.lastIndexOf(node) ?? -1;
            if (index !== -1) siblings?.splice(index, 1);
        }
        this.#setParent(node);
    }

    // Where the parser has put a node now. If its children are known, it stays
    // where it was: its new parent could be in it, which would be a circle.
    #setParent(node: ChildNode, parent?: ParentNode): void {
        if (this.#children.has(node)) return;
        if (parent) this.#parents.set(node, parent);
        else this.#parents.delete(node);
    }

    // The way down. It only goes to a node from its parent as parsed: there is
    // no circle then, also if a callback has put an ancestor into an element.
    #below(node: AnyNode): ChildNode[] {
        return this.childrenOf(node).filter(
            (child) => this.parentOf(child) === node,
        );
    }

    // The text of a node, with a line break for each `<br>`.
    #textOf(node: AnyNode): string {
        let text = "";
        const nodes = [node];
        for (let next = nodes.pop(); next; next = nodes.pop()) {
            if (isText(next)) text += next.data;
            else if (isTag(next) && next.name === "br") text += "\n";
            else if (isTag(next) || isCDATA(next)) {
                for (const child of this.#below(next).toReversed()) {
                    nodes.push(child);
                }
            }
        }
        return text;
    }
}
