import type { Options } from "css-select";
import { isTraversal, parse, type Selector, SelectorType } from "css-what";
import type { AnyNode, Element } from "domhandler";

/*
 * When it is certain whether an element matches is a number: how many levels
 * above the element the closing tag is that settles it. 0 is the element
 * itself, 1 is its parent. There are two more values:
 */
/** Certain as soon as the element starts. */
const START = -1;
/** Only certain at the end of the document. */
const END: number = Number.POSITIVE_INFINITY;

/** When it is certain for the pseudo-classes of css-select, if not at the end. */
const LEVELS = new Map<string, number>([
    // For names, attributes and the place of the element.
    ...at(
        START,
        "any-link button checkbox disabled enabled file first-child first-of-type header image input link nth-child nth-of-type optional password radio read-only read-write required reset root submit text",
    ),
    // For what is inside of it.
    ...at(0, "contains empty icontains parent"),
    // For what follows it.
    ...at(
        1,
        "checked last-child last-of-type nth-last-child nth-last-of-type only-child only-of-type selected",
    ),
    ...at(END, "scope visited"),
]);

/** Pseudo-classes of the user. */
type Pseudos = Options<AnyNode, Element>["pseudos"];

function at(level: number, names: string): [string, number][] {
    return names.split(" ").map((name) => [name, level]);
}

/**
 * Finds out when it is certain whether an element matches.
 *
 * @param selectors - A list of selectors that css-select accepts.
 * @param pseudos - Pseudo-classes of the user.
 * @returns How many levels above the element the closing tag is that settles
 * it, or `Infinity` for the end of the document.
 */
export function levelOf(selectors: Selector[][], pseudos: Pseudos): number {
    return Math.max(...selectors.map((selector) => ofOne(selector, pseudos)));
}

/**
 * Splits a selector such as `li:last-child a`: once the `li` is settled, so is
 * everything in it.
 *
 * @param selectors - A list of selectors that css-select accepts.
 * @param pseudos - Pseudo-classes of the user.
 * @returns The selector of the ancestor and that of the element in it, or only
 * the list if it can't be split.
 */
export function splitAtAncestor(
    selectors: Selector[][],
    pseudos: Pseudos,
): [main: Selector[][], inside?: Selector[][]] {
    const [selector = []] = selectors;
    const index = selector.findLastIndex((token) => isTraversal(token));
    const ancestor = [selector.slice(0, index)];
    const inside = [selector.slice(index + 1)];
    const level = levelOf(ancestor, pseudos);
    return selectors.length === 1 &&
        selector[index]?.type === SelectorType.Descendant &&
        level > START &&
        level < END &&
        // The parent of the element is the ancestor, or in it.
        levelOf(inside, pseudos) <= 1
        ? [ancestor, inside]
        : [selectors];
}

function ofOne(selector: Selector[], pseudos: Pseudos): number {
    let level = START;
    for (const [index, token] of selector.entries()) {
        let own = START;
        if (isTraversal(token)) {
            // Css-select has its own way to read those that start with this.
            if (index === 0 || token.type === SelectorType.Parent) return END;
            if (isSibling(token)) {
                // An earlier sibling is closed already.
                if (level === 0) level = START;
            } else if (level > START) {
                level = token.type === SelectorType.Child ? level + 1 : END;
            }
        } else if (token.type === SelectorType.Pseudo) {
            own = ofPseudo(token.name, token.data, pseudos);
        }
        level = Math.max(level, own);
    }
    return level;
}

function isSibling({ type }: Selector): boolean {
    return type === SelectorType.Adjacent || type === SelectorType.Sibling;
}

function ofPseudo(
    name: string,
    data: Selector[][] | string | null,
    pseudos: Pseudos = {},
): number {
    // Css-select uses some of its own for others.
    if ([...LEVELS.keys()].some((key) => key in pseudos)) return END;
    if (Array.isArray(data)) {
        return name === "has" ? ofHas(data, pseudos) : levelOf(data, pseudos);
    }
    const custom = pseudos[name];
    if (typeof custom === "string") return levelOf(parse(custom), pseudos);
    // It isn't known what a function looks at, or what is counted with `of`.
    const isCounted = name.startsWith("nth-") && /\sof\s/iu.test(data ?? "");
    if (custom || isCounted) return END;
    return LEVELS.get(name) ?? END;
}

function ofHas(selectors: Selector[][], pseudos: Pseudos): number {
    let level = 0;
    for (const selector of selectors) {
        const [first] = selector;
        const isRelative = first !== undefined && isTraversal(first);
        const inner = ofOne(isRelative ? selector.slice(1) : selector, pseudos);
        // Then it can depend on more than the parent of what is inside.
        if (inner > 1 || first?.type === SelectorType.Parent) return END;
        if (first && isSibling(first)) level = 1;
    }
    return level;
}
