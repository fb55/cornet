import { compile, type Options, selectAll } from "css-select";
import type { ChildNode, Document, Element } from "domhandler";

import type { Cornet as CornetClass, CornetOptions } from "../src/index.ts";
import { edit, swap } from "./edits.ts";
import { numberOf } from "./numbers.ts";
import type { Random } from "./random.ts";
import type { SelectorMaker } from "./selectors.ts";

/** Something that went wrong, with all that is needed to see it again. */
export interface Failure {
    seed: number;
    selector: string;
    chunks: string[];
    options: CornetOptions;
    problem: string;
}

/** What a check returns. */
export interface Result {
    /** How many selectors were checked. */
    cases: number;
    /** How many elements they matched. */
    matches: number;
    failures: Failure[];
}

/** Pseudo-classes for the selectors: functions and other selectors. */
const PSEUDOS: NonNullable<Options<ChildNode, Element>["pseudos"]> = {
    even: (element) => numberOf(element) % 2 === 0,
    heavy: ":has(b, * > a)",
    marked: (element, value) => numberOf(element) % 2 === Number(value),
    twin: ":is(:scope, * + *):not(:last-child)",
};

/**
 * @param random - Where the choices come from.
 * @returns Pseudo-classes, sometimes with one that css-select uses itself.
 */
export function pickPseudos(random: Random): typeof PSEUDOS {
    if (random.chance(95)) return PSEUDOS;
    const name = random.pick(["disabled", "empty", "scope", "selected"]);
    return { ...PSEUDOS, [name]: ":last-child" };
}

function errorOf(run: () => void): string | undefined {
    try {
        run();
        return undefined;
    } catch (error) {
        return error instanceof Error ? error.message : "unknown";
    }
}

/** When elements were closed, by their numbers. */
export interface Clock {
    now: number;
    closedAt: Map<number, number>;
}

/** A parser with cornet. */
export interface Subject {
    /** Is kept by a parser without cornet, or else by a selector for all. */
    clock?: Clock;
    select: CornetClass["select"];
    write: (chunk: string) => void;
    end: () => void;
    /** Whether the whole document is parsed. */
    isAtEnd: () => boolean;
    reset?: () => void;
}

interface Selection {
    selector: string;
    /** What was reported. */
    found: number[];
    /** The same, but only at the end of the document. */
    last: number[];
    once: boolean;
    /** When it was added. What was closed until then isn't reported. */
    added: number;
}

/** One document that is parsed, with some selectors. */
export class Run {
    #selections: Selection[] = [];
    readonly #clock: Clock;
    readonly failures: Failure[] = [];
    /** Whether callbacks change the document. */
    readonly isEdited: boolean;
    /** Whether they swap elements with their parents. Then it only has to end. */
    readonly #isSwapped: boolean;
    readonly #random: Random;
    readonly #subject: Subject;
    readonly #maker: SelectorMaker;
    readonly #case: Omit<Failure, "selector" | "problem">;

    /**
     * @param subject - Parses the document.
     * @param maker - Makes the selectors.
     * @param random - Where the choices come from.
     * @param input - The document.
     */
    constructor(
        subject: Subject,
        maker: SelectorMaker,
        random: Random,
        input: Omit<Failure, "selector" | "problem">,
    ) {
        this.#subject = subject;
        this.#maker = maker;
        this.#random = random;
        this.#case = input;
        this.isEdited = random.chance(50);
        this.#isSwapped = this.isEdited && input.seed % 16 === 0;
        const clock = { closedAt: new Map<number, number>(), now: 0 };
        this.#clock = subject.clock ?? clock;
        if (!subject.clock) {
            subject.select("*", (element) => {
                clock.closedAt.set(numberOf(element), ++clock.now);
            });
        }
    }

    // Adds a selector, which has to be refused exactly if css-select does so.
    #add(depth: number): void {
        // Selectors can have parts in common, whose answers they share.
        const previous = this.#selections[0]?.selector ?? "*";
        const selector = this.#random.chance(10)
            ? `${this.#maker.list(0)}, :is(${previous})`
            : this.#maker.list(depth);
        const found: number[] = [];
        const last: number[] = [];
        const once = this.#random.chance(10);
        const added = this.#clock.now;
        const expected = errorOf(() => {
            compile(selector, { ...this.#case.options });
        });
        const actual = errorOf(() => {
            const report = (element: Element): void => {
                const isAtEnd = this.#subject.isAtEnd();
                found.push(numberOf(element));
                if (isAtEnd) last.push(numberOf(element));
                if (this.isEdited) {
                    // Then all selectors have found their elements.
                    if (isAtEnd) element.attribs = {};
                    const change = this.#isSwapped ? swap : edit;
                    if (this.#random.chance(50)) change(this.#random, element);
                } else this.#addLater();
            };
            this.#subject.select(selector, report, { once });
        });
        if (actual !== expected) {
            this.fail(selector, `${actual ?? ""} for ${expected ?? ""}`);
        } else if (expected === undefined) {
            this.#selections.push({ added, found, last, once, selector });
        }
    }

    #addLater(): void {
        if (this.#random.chance(4) && this.#selections.length < 8) {
            this.#add(this.#random.below(4));
        }
    }

    /**
     * @param selector - The selector.
     * @param problem - What is wrong.
     */
    fail(selector: string, problem: string): void {
        this.failures.push({ ...this.#case, problem, selector });
    }

    /**
     * Parses the document, and adds selectors in between.
     *
     * @param other - Another document, which is parsed before a reset.
     */
    parse(other: readonly string[] | undefined): void {
        const random = this.#random;
        const { chunks } = this.#case;
        const parser = this.#subject;
        if (other) {
            // What was parsed before a reset has no effect.
            this.#add(2);
            for (const chunk of other) parser.write(chunk);
            parser.reset?.();
            // (Those with `once` can be used up.)
            this.#selections = this.#selections.filter(
                ({ found, once }) => !once || found.length === 0,
            );
            for (const selection of this.#selections) {
                selection.added = 0;
                selection.found.length = 0;
            }
            this.#clock.now = 0;
            this.#clock.closedAt.clear();
        }

        const early = 1 + random.below(4);
        for (let index = 0; index < early; index++) this.#add(random.below(4));
        for (const chunk of chunks) {
            parser.write(chunk);
            // (A selector can't know what callbacks have removed before.)
            if (!this.isEdited) this.#addLater();
        }
        parser.end();
    }

    /**
     * Compares what was reported with what css-select finds.
     *
     * @param document - The document, as parsed without cornet.
     * @returns The results.
     */
    compare(document: Document): Result {
        let matches = 0;
        const { closedAt } = this.#clock;
        for (const selection of this.#selections) {
            const { added, found, last, once, selector } = selection;
            const all = selectAll<ChildNode, Element>(selector, document, {
                ...this.#case.options,
                cacheResults: false,
            })
                .map((element) => numberOf(element))
                .filter(
                    (number) =>
                        (closedAt.get(number) ?? Number.POSITIVE_INFINITY) >
                        added,
                );
            // With `once`, the end reports the first, but others can be earlier.
            const isEarly = last.length === 0 && found.length === 1;
            const expected = once
                ? all
                      .filter((number) => !isEarly || number === found[0])
                      .slice(0, 1)
                : all;
            matches += expected.length;
            const isSame =
                found.length === expected.length &&
                expected.every((number) => found.includes(number));
            const ordered = all.filter((number) => last.includes(number));
            const isRight = isSame && last.join(",") === ordered.join(",");
            if (!isRight && !this.#isSwapped) {
                this.fail(
                    selector,
                    `${found.join(",")} for ${expected.join(",")}`,
                );
            }
        }
        return {
            cases: this.#selections.length,
            failures: this.failures,
            matches,
        };
    }
}
