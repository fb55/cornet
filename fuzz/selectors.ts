import type { Random } from "./random.ts";

/** Everything css-select has, apart from what takes an argument. */
const PLAIN = [
    "first-child",
    "last-child",
    "only-child",
    "first-of-type",
    "last-of-type",
    "only-of-type",
    "empty",
    "root",
    "scope",
    "any-link",
    "button",
    "checkbox",
    "checked",
    "disabled",
    "enabled",
    "file",
    "header",
    "image",
    "input",
    "link",
    "optional",
    "parent",
    "password",
    "radio",
    "read-only",
    "read-write",
    "required",
    "reset",
    "selected",
    "submit",
    "text",
    "hover",
    "visited",
    "active",
    // From the options below.
    "even",
    "heavy",
    "twin",
] as const;

const COMMON = [
    "first-child",
    "last-child",
    "only-child",
    "first-of-type",
    "last-of-type",
    "only-of-type",
    "empty",
    "scope",
    "parent",
    "even",
    "heavy",
] as const;

const FORMULAS = [
    "n",
    "2n",
    "odd",
    "even",
    "1",
    "2",
    "3",
    "n+2",
    "-n+1",
    "-n+2",
    "3n+1",
    "-2n+5",
    "0",
    "0n",
    "n+0",
    "2n+3",
] as const;

const ATTRIBUTES = [
    "[x]",
    "[x=1]",
    '[x="1" i]',
    "[x!=1]",
    "[y^=a]",
    "[y$=B i]",
    "[y*=b]",
    "[y|=a]",
    "[y~=b]",
    "[X]",
    ".k",
    ".K",
    "#i",
    "[y=A]",
    "[lang]",
] as const;

const NEEDLES = [
    "a",
    "b",
    "ab",
    " ",
    String.raw`\a `,
    "A",
    "ba",
    "σ",
    "ς",
] as const;

/** Makes selectors that css-select accepts. */
export class SelectorMaker {
    readonly #random: Random;
    readonly #names: readonly [string, ...string[]];
    /** Whether to make selectors of names, which often match something. */
    readonly #isPlain: boolean;

    /**
     * @param random - Where the choices come from.
     * @param names - Tag names that the document has.
     */
    constructor(random: Random, names: readonly [string, ...string[]]) {
        this.#random = random;
        this.#names = names;
        this.#isPlain = random.chance(30);
    }

    /**
     * @param depth - How many levels of nested selectors there can be.
     * @returns A list of selectors.
     */
    list(depth: number): string {
        const parts = [
            this.#complex(depth, depth < 2 && this.#random.chance(4)),
        ];
        while (this.#random.chance(18)) parts.push(this.#complex(depth, false));
        return parts.join(", ");
    }

    #relative(depth: number): string {
        const random = this.#random;
        const parts = [this.#complex(depth, random.chance(55))];
        while (random.chance(18)) {
            parts.push(this.#complex(depth, random.chance(55)));
        }
        return parts.join(", ");
    }

    #combinator(): string {
        const random = this.#random;
        return random.chance(6)
            ? " < "
            : random.pick([" ", " > ", " + ", " ~ "]);
    }

    #complex(depth: number, isRelative: boolean): string {
        let selector = isRelative ? this.#combinator() : "";
        selector += this.#compound(depth);
        while (this.#random.chance(35)) {
            selector += this.#combinator() + this.#compound(depth);
        }
        return selector;
    }

    #compound(depth: number): string {
        const random = this.#random;
        if (this.#isPlain) return this.#name();
        let selector = "";
        if (random.chance(60)) {
            selector = random.chance(20) ? "*" : random.pick(this.#names);
        }
        while (selector === "" || random.chance(25)) {
            selector += this.#test(depth);
        }
        return selector;
    }

    #name(): string {
        const random = this.#random;
        const name = random.chance(15) ? "*" : random.pick(this.#names);
        if (random.chance(75)) return name;
        const other = random.pick(this.#names);
        const test = random.pick([
            "first-child",
            "last-child",
            "nth-child(2)",
            "nth-of-type(2)",
            // This counts elements of two kinds.
            `nth-child(2 of ${other}, :${random.pick(["checked", "last-child"])})`,
            `not(${other})`,
            `not(${other} *)`,
            `not(${other} > *)`,
            `has(${other})`,
            `has(> ${other})`,
        ]);
        return `${name}:${test}`;
    }

    #test(depth: number): string {
        const random = this.#random;
        const kind = random.below(depth > 0 ? 100 : 60);
        if (kind < 15) return random.pick(ATTRIBUTES);
        if (kind < 32) return `:${random.pick(COMMON)}`;
        if (kind < 38) return `:${random.pick(PLAIN)}`;
        if (kind < 50) return this.#nth();
        if (kind < 56) {
            const name = random.pick(["contains", "icontains", "has-text"]);
            return name === "has-text"
                ? `:contains(${random.pick(["a", "b"])}${random.pick(["a", "b"])}${random.pick(["a", "b"])})`
                : `:${name}(${random.pick(NEEDLES)})`;
        }
        if (kind < 58) {
            return `:lang(${random.pick(["de", "en", "*-CH", '""'])})`;
        }
        if (kind < 60) return `:marked(${random.pick(["0", "1"])})`;
        if (kind < 76) return `:has(${this.#relative(depth - 1)})`;
        if (kind < 86) return `:not(${this.#nested(depth)})`;
        if (kind < 94) {
            const name = random.pick(["is", "where", "matches"]);
            return `:${name}(${this.#nested(depth)})`;
        }
        const name = random.pick(["nth-child", "nth-last-child"]);
        const formula = random.pick(FORMULAS);
        return `:${name}(${formula} of ${this.#nested(depth)})`;
    }

    #nested(depth: number): string {
        return this.#random.chance(8)
            ? this.#relative(depth - 1)
            : this.list(depth - 1);
    }

    #nth(): string {
        const name = this.#random.pick([
            "nth-child",
            "nth-last-child",
            "nth-of-type",
            "nth-last-of-type",
        ]);
        return `:${name}(${this.#random.pick(FORMULAS)})`;
    }
}
