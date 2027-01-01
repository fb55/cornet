import type { Element } from "domhandler";
import { Parser, type ParserOptions } from "htmlparser2";

import { Cornet, type CornetOptions } from "./cornet.js";
import type { ElementSelector } from "./matching/matching.js";

/**
 * A page: text, bytes (read as UTF-8), or anything that yields these, such as
 * a Node.js stream, a `ReadableStream` or the body of a response.
 */
export type Source =
    | string
    | Uint8Array
    | Iterable<string | Uint8Array>
    | AsyncIterable<string | Uint8Array>;

/** Settings of the parser and the handler. */
export type SourceOptions = CornetOptions & ParserOptions;

/**
 * Yields the elements a selector matches while a page arrives. The page is
 * read only as far as the elements are taken, and leaving the loop closes
 * the source.
 *
 * @param source - The page.
 * @param selector - A selector, or a function that tests an element.
 * @param options - Settings of the parser and the handler.
 * @returns The matching elements.
 */
export function select(
    source: Source,
    selector: ElementSelector,
    options?: SourceOptions,
): AsyncGenerator<Element, void, undefined> {
    const cornet = new Cornet(options);
    const parser = new Parser(cornet, options);
    const found: Element[] = [];
    cornet.select(selector, (element) => {
        found.push(element);
        // What follows is parsed once this element was taken.
        parser.pause();
    });

    // Only this part is a generator, so a wrong selector throws right away.
    async function* elements(): AsyncGenerator<Element, void, undefined> {
        const decoder = new TextDecoder();
        const chunks =
            typeof source === "string" || ArrayBuffer.isView(source)
                ? [source]
                : source;

        for await (const chunk of chunks) {
            parser.write(
                // Bytes before a string can end within a character.
                typeof chunk === "string"
                    ? decoder.decode() + chunk
                    : decoder.decode(chunk, { stream: true }),
            );
            while (found.length > 0) {
                yield* found.splice(0);
                parser.resume();
            }
        }

        parser.end(decoder.decode());
        yield* found;
    }

    return elements();
}

/**
 * Finds the first element a selector matches. The rest of the page isn't read.
 *
 * @param source - The page.
 * @param selector - A selector, or a function that tests an element.
 * @param options - Settings of the parser and the handler.
 * @returns The element that is complete first, or `null` if there is none.
 */
export async function selectOne(
    source: Source,
    selector: ElementSelector,
    options?: SourceOptions,
): Promise<Element | null> {
    // Returning leaves the loop, which closes the source.
    for await (const element of select(source, selector, options)) {
        return element;
    }
    return null;
}
