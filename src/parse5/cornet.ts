import {
    type ChildNode,
    type Document,
    type Element,
    isTag,
    isText,
    type ParentNode,
} from "domhandler";
import { removeElement } from "domutils";
import { html, Parser, type ParserOptions, type TreeAdapter } from "parse5";
import {
    adapter,
    type Htmlparser2TreeAdapterMap as TreeMap,
} from "parse5-htmlparser2-tree-adapter";

import {
    type ElementSelector,
    Matching,
    type MatchingOptions,
    type SelectOptions,
} from "../matching/matching.js";
import { View } from "../matching/view.js";

/** Elements whose end tag can move what was opened inside of them. */
const FORMATTING = new Set(
    "a b big code em font i nobr s small strike strong tt u".split(" "),
);
/** An end tag in one of these has no effect on what is around it. */
const BOUNDARIES = new Set(
    "applet caption marquee object table td template th".split(" "),
);

/** More open elements than most pages have. */
const MANY = 64;

/** Settings of parse5, and how selectors are read. */
export interface CornetOptions
    extends
        Omit<ParserOptions<TreeMap>, "treeAdapter">,
        Omit<MatchingOptions, "xmlMode"> {}

/** What parse5 tells about its progress. */
interface Progress {
    /** All elements that aren't open, until they are reported. */
    closed: Set<Element>;
    /** The innermost open element. */
    current: ParentNode | null;
    hasBody: boolean;
}

/** Where a node is: before another one, or at the end. */
type Place = Pick<ChildNode, "next" | "parent">;
type Insert = (
    parent: ParentNode,
    node: ChildNode,
    next?: ChildNode | null,
) => void;

// For misnested end tags, parse5 moves an element up, mostly a few steps. If a
// callback has put the new parent into the element, that would make a circle:
// then the element goes back to its place.
function destination(
    parent: ParentNode,
    node: ChildNode,
    next: ChildNode | null,
    origin: Place | undefined,
): Place {
    if (origin) {
        let above: ParentNode | null = parent;
        let from: ParentNode | null | undefined = origin.parent;
        while (above && above !== node && from !== parent) {
            above = above.parent;
            from = from?.parent;
        }
        if (above === node) return origin;
    }
    return { next, parent };
}

function insertAt(view: View, node: ChildNode, { next, parent }: Place): void {
    if (!parent) return;
    if (next) adapter.insertBefore(parent, node, next);
    else adapter.appendChild(parent, node);
    view.add(node, next);
}

function createAdapter(
    progress: Progress,
    view: View,
    matching: Matching,
): TreeAdapter<TreeMap> {
    let created: Element | undefined;
    /** Where the element was that parse5 is moving. */
    let origin: Place | undefined;
    const insert: Insert = (parent, node, next = null) => {
        const place = destination(parent, node, next, origin);
        // (A new copy of a `<b>` can take the element along.)
        if (parent !== created) origin = undefined;
        insertAt(view, node, place);
    };

    return {
        ...adapter,
        appendChild: insert,
        createElement(name, namespace, attributes) {
            const element = adapter.createElement(name, namespace, attributes);
            created = element;
            const isHtml = namespace === html.NS.HTML;
            progress.closed.add(element);
            // Unless `onItemPush()` is called, only copies of these are open.
            matching.mark(element, isHtml && FORMATTING.has(name));
            return element;
        },
        detachNode(node) {
            const { next, parent } = node;
            if (parent || !origin) origin = { next, parent };
            view.remove(node);
            adapter.detachNode(node);
        },
        insertBefore: insert,
        insertText(parent, text) {
            const last = view.childrenOf(parent).at(-1);
            // (A callback can have removed it, or added something after it.)
            if (last === parent.lastChild && isText(last)) last.data += text;
            else insert(parent, adapter.createTextNode(text));
        },
        insertTextBefore(parent, text, next) {
            const siblings = view.childrenOf(parent);
            const previous = siblings[siblings.lastIndexOf(next) - 1];
            if (previous?.next === next && isText(previous)) {
                previous.data += text;
            } else insert(parent, adapter.createTextNode(text), next);
        },
        onItemPop(element, current) {
            progress.closed.add(element);
            progress.current = current;
            matching.mark(element);
        },
        onItemPush(element) {
            progress.closed.delete(element);
            progress.current = element;
            matching.mark(element, true);
            if (element.name === "body") progress.hasBody = true;
        },
    };
}

/**
 * Parses a page like browsers do, and reports the elements a selector
 * matches while it arrives.
 */
export class Cornet {
    readonly #matching: Matching;
    readonly #parser: Parser<TreeMap>;
    readonly #progress: Progress = {
        closed: new Set(),
        current: null,
        hasBody: false,
    };
    /** How many open elements were looked at last, less the characters since. */
    #ahead = 0;
    /** The document, as far as it was parsed. */
    readonly root: Document;

    /**
     * @param options - Settings.
     */
    constructor(options: CornetOptions = {}) {
        const view = new View();
        this.#matching = new Matching(options, view);
        this.#parser = new Parser({
            ...options,
            treeAdapter: createAdapter(this.#progress, view, this.#matching),
        });
        this.root = this.#parser.document;
    }

    /**
     * Calls back for every element a selector matches, after the `write()`
     * that makes this certain: usually that with its closing tag.
     *
     * @param selector - A selector, or a function that tests an element.
     * @param callback - Receives the element. It may change the document.
     * @param options - When to stop.
     * @returns A function that stops the selector.
     */
    select(
        selector: ElementSelector,
        callback: (element: Element) => void,
        options?: SelectOptions,
    ): () => void {
        return this.#matching.select(selector, callback, options);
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

    /**
     * Parses the next part of the page, and reports what is certain by then.
     *
     * @param chunk - The part.
     */
    write(chunk: string): void {
        this.#parser.tokenizer.write(chunk, false);
        this.#ahead -= chunk.length;
        this.#report();
    }

    /**
     * Ends the page.
     *
     * @param chunk - Its last part.
     */
    end(chunk = ""): void {
        // Report settled elements in closing order before the final document scan.
        this.#ahead = 0;
        this.write(chunk);
        this.#parser.tokenizer.write("", true);
        this.#matching.end(this.root);
    }

    // Reports what was closed for good.
    #report(): void {
        const { closed, current, hasBody } = this.#progress;
        // As long as `framesetOk` is set, a `<frameset>` can replace the body.
        if (closed.size === 0 || (hasBody && this.#parser.framesetOk)) return;
        // A deep page in small parts would take too long, so some are skipped.
        if (this.#ahead > MANY) return;

        const open = new Set<ParentNode>();
        let isMovable = false;
        for (let node = current; node; node = node.parent) {
            open.add(node);
            this.#ahead = open.size;
            const name = isTag(node) ? node.name : "";
            // The end tag of this one would move the one inside of it.
            if (isMovable && FORMATTING.has(name)) return;
            isMovable =
                !BOUNDARIES.has(name) && (isMovable || !FORMATTING.has(name));
        }
        const elements = [...closed].filter(
            (element) =>
                // Parse5 can close an element before what is in it.
                !open.has(element) &&
                // More can be added to the head until the body starts.
                (hasBody || element.name !== "head"),
        );
        for (const element of elements) {
            closed.delete(element);
            this.#matching.close(element);
        }
    }
}
