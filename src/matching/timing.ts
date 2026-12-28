import type { Options } from "css-select";
import {
    AttributeAction,
    isTraversal,
    parse,
    type Selector,
    SelectorType,
} from "css-what";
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

/** What is known about a selector from around it. */
export interface Surroundings {
    /** Pseudo-classes of the user. */
    pseudos: Options<AnyNode, Element>["pseudos"];
    /** Whether parse5 builds the document. */
    isTree: boolean;
    /** Whether the selector is in a `:not()`. */
    isNegated?: boolean;
    /** The name that an element must have. */
    name?: string | undefined;
}

function at(level: number, names: string): [string, number][] {
    return names.split(" ").map((name) => [name, level]);
}

/**
 * Finds out when it is certain whether an element matches.
 *
 * @param selectors - A list of selectors that css-select accepts.
 * @param around - What is known about them.
 * @returns How many levels above the element the closing tag is that settles
 * it, or `Infinity` for the end of the document.
 */
export function levelOf(selectors: Selector[][], around: Surroundings): number {
    return Math.max(...selectors.map((selector) => ofOne(selector, around)));
}

/**
 * Splits a selector such as `li:last-child a`: once the `li` is settled, so is
 * everything in it.
 *
 * @param selectors - A list of selectors that css-select accepts.
 * @param around - What is known about them.
 * @returns The selector of the ancestor and that of the element in it, or only
 * the list if it can't be split.
 */
export function splitAtAncestor(
    selectors: Selector[][],
    around: Surroundings,
): [main: Selector[][], inside?: Selector[][]] {
    const [selector = []] = selectors;
    const index = selector.findLastIndex((token) => isTraversal(token));
    const ancestor = [selector.slice(0, index)];
    const inside = [selector.slice(index + 1)];
    const level = levelOf(ancestor, around);
    return selectors.length === 1 &&
        selector[index]?.type === SelectorType.Descendant &&
        level > START &&
        level < END &&
        // The parent of the element is the ancestor, or in it.
        levelOf(inside, around) <= 1
        ? [ancestor, inside]
        : [selectors];
}

function ofOne(selector: Selector[], around: Surroundings): number {
    const isCompound = !selector.some((token) => isTraversal(token));
    let name = nameOf(selector[0]) ?? (isCompound ? around.name : undefined);
    let level = START;
    for (const [index, token] of selector.entries()) {
        let own = START;
        if (isTraversal(token)) {
            // Css-select has its own way to read those that start with this.
            if (index === 0 || token.type === SelectorType.Parent) return END;
            name = nameOf(selector[index + 1]);
            if (isSibling(token)) {
                own = ofOpen({ ...around, name });
                // An earlier sibling is closed already.
                if (level === 0) level = START;
            } else if (level > START) {
                level = token.type === SelectorType.Child ? level + 1 : END;
            }
        } else if (token.type === SelectorType.Pseudo) {
            own = ofPseudo(token.name, token.data, { ...around, name });
        } else if (
            token.type === SelectorType.Attribute &&
            // An attribute that is added can only end a match if it is negated.
            (around.isNegated === true || token.action === AttributeAction.Not)
        ) {
            own = ofOpen({ ...around, name });
        }
        level = Math.max(level, own);
    }
    return level;
}

function nameOf(token: Selector | undefined): string | undefined {
    return token?.type === SelectorType.Tag
        ? token.name.toLowerCase()
        : undefined;
}

function isSibling({ type }: Selector): boolean {
    return type === SelectorType.Adjacent || type === SelectorType.Sibling;
}

/*
 * As long as an element is open, parse5 can still put others before a table,
 * and add attributes to `<html>` and `<body>`.
 */
function ofOpen({ isTree, name = "table" }: Surroundings): number {
    return isTree && ["body", "html", "table"].includes(name) ? 0 : START;
}

function ofPseudo(
    name: string,
    data: Selector[][] | string | null,
    around: Surroundings,
): number {
    const { pseudos = {} } = around;
    // Css-select uses some of its own for others.
    if ([...LEVELS.keys()].some((key) => key in pseudos)) return END;
    if (Array.isArray(data)) {
        if (name === "has") return ofHas(data, around);
        const isNegated = around.isNegated === true || name === "not";
        return levelOf(data, { ...around, isNegated });
    }
    const custom = pseudos[name];
    if (typeof custom === "string") return levelOf(parse(custom), around);
    // It isn't known what a function looks at, or what is counted with `of`.
    const isCounted = name.startsWith("nth-") && /\sof\s/iu.test(data ?? "");
    if (custom || isCounted) return END;
    const level = LEVELS.get(name) ?? END;
    return level === START ? ofOpen(around) : level;
}

function ofHas(selectors: Selector[][], around: Surroundings): number {
    let level = 0;
    for (const selector of selectors) {
        const [first] = selector;
        const isRelative = first !== undefined && isTraversal(first);
        const inner = ofOne(isRelative ? selector.slice(1) : selector, {
            ...around,
            name: undefined,
        });
        // Then it can depend on more than the parent of what is inside.
        if (inner > 1 || first?.type === SelectorType.Parent) return END;
        if (first && isSibling(first)) level = 1;
    }
    return level;
}
