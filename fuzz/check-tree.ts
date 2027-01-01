import { render } from "dom-serializer";
import { isText, Text } from "domhandler";
import { append, removeElement, textContent } from "domutils";

import type {
    Cornet as CornetClass,
    CornetOptions,
} from "../src/parse5/index.ts";
import { pickPseudos, type Result, Run, type Subject } from "./comparison.ts";
import { cut, makeDocument, pickNames } from "./documents.ts";
import { numberFromStart, Reference } from "./numbers.ts";
import { Random } from "./random.ts";
import { SelectorMaker } from "./selectors.ts";

/**
 * Lets callbacks remove text, or add some after it: then it can't grow.
 *
 * @param cornet - An unused instance.
 * @param chunks - A page.
 * @returns How much text there was, without these changes.
 */
function countText(cornet: CornetClass, chunks: readonly string[]): number {
    const changed = new Map<Text, number>();
    let difference = 0;
    cornet.select("*", ({ next }) => {
        if (!next || !isText(next)) return;
        const { length } = next.data;
        changed.set(next, length);
        if (length % 2 === 0) {
            append(next, new Text("+"));
            difference--;
        } else {
            removeElement(next);
            difference += length;
        }
    });
    for (const chunk of chunks) cornet.write(chunk);
    cornet.end();
    const hasGrown = [...changed].some(
        ([{ data }, length]) => data.length !== length,
    );
    return hasGrown ? -1 : difference + textContent(cornet.root).length;
}

function pickOptions(random: Random): CornetOptions {
    const options: CornetOptions = { pseudos: pickPseudos(random) };
    if (random.chance(10)) options.quirksMode = true;
    if (random.chance(10)) options.scriptingEnabled = false;
    return options;
}

/**
 * Checks one document with a few selectors, with parse5.
 *
 * @param Cornet - The class to test.
 * @param seed - Any integer.
 * @returns The results.
 */
export function checkTree(Cornet: typeof CornetClass, seed: number): Result {
    const random = new Random(seed);
    const names = pickNames(random, true);
    const options = pickOptions(random);
    const size = random.pick([4, 8, 16, 16, 40]);
    // (After an explicit `<body>`, no `<frameset>` can replace it.)
    const start = random.pick(["", "", "<body>", "<!doctype html>a"]);
    const chunks = cut(random, start + makeDocument(random, names, size));

    numberFromStart();
    const { scriptingEnabled = true } = options;
    const reference = new Reference({ scriptingEnabled });
    const { clock, document } = reference;
    const cornet = new Cornet(options);
    const subject: Subject = {
        clock,
        end: () => {
            reference.end();
            cornet.end();
        },
        isAtEnd: () => reference.isAtEnd,
        select: (...rest) => cornet.select(...rest),
        write: (chunk) => {
            reference.write(chunk);
            cornet.write(chunk);
        },
    };
    const run = new Run(subject, new SelectorMaker(random, names), random, {
        chunks,
        options,
        seed,
    });
    run.parse(undefined);
    const result = run.compare(document);
    if (
        random.chance(10) &&
        countText(new Cornet(options), chunks) !== textContent(document).length
    ) {
        run.fail("", "Text is missing or in the wrong place");
    }
    // (This comes last, as it changes the names of some elements.)
    if (!run.isEdited && render(cornet.root) !== render(document)) {
        run.fail("", "The documents differ");
    }
    return result;
}
