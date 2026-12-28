import { type Document, DomHandler } from "domhandler";
import { Parser } from "htmlparser2";

import type { Cornet as CornetClass, CornetOptions } from "../src/index.ts";
import { pickPseudos, type Result, Run, type Subject } from "./comparison.ts";
import { cut, makeDocument, pickNames } from "./documents.ts";
import { createCornet, numberAll } from "./numbers.ts";
import { Random } from "./random.ts";
import { SelectorMaker } from "./selectors.ts";

function pickOptions(random: Random): CornetOptions {
    const options: CornetOptions = { pseudos: pickPseudos(random) };
    if (random.chance(20)) options.xmlMode = true;
    if (random.chance(10)) options.quirksMode = true;
    if (random.chance(5)) options.lowerCaseTags = random.chance(50);
    if (random.chance(5)) options.lowerCaseAttributeNames = random.chance(50);
    return options;
}

function parseAll(chunks: readonly string[], options: CornetOptions): Document {
    const handler = new DomHandler(undefined, options);
    const parser = new Parser(handler, options);
    for (const chunk of chunks) parser.write(chunk);
    parser.end();
    return handler.root;
}

/**
 * Checks one document with a few selectors.
 *
 * @param Cornet - The class to test.
 * @param seed - Any integer.
 * @returns The results.
 */
export function check(Cornet: typeof CornetClass, seed: number): Result {
    const random = new Random(seed);
    const names = pickNames(random);
    const options = pickOptions(random);
    const size = random.pick([4, 8, 16, 16, 40]);
    const chunks = cut(random, makeDocument(random, names, size));
    const other = random.chance(5)
        ? cut(random, makeDocument(random, names, 5))
        : undefined;
    const document = parseAll(chunks, options);
    numberAll(document);

    const cornet = createCornet(Cornet, options);
    const parser = new Parser(cornet, options);
    const subject: Subject = {
        end: () => {
            parser.end();
        },
        isAtEnd: () => cornet.isAtEnd,
        reset: () => {
            parser.reset();
        },
        select: (...rest) => cornet.select(...rest),
        write: (chunk) => {
            parser.write(chunk);
        },
    };
    const run = new Run(subject, new SelectorMaker(random, names), random, {
        chunks,
        options,
        seed,
    });
    run.parse(other);
    return run.compare(document);
}
