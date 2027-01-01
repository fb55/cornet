/** Random numbers that are the same for the same seed. */
export class Random {
    #state: number;
    /** Added to the state each time. Differs, so that seeds don't share a sequence. */
    readonly #step: number;

    /**
     * @param seed - Any integer.
     */
    constructor(seed: number) {
        this.#state = Math.imul(seed ^ 2_654_435_769, 2_246_822_507) >>> 0;
        // (`^` ignores what is above 32 bits.)
        const high = Math.floor(seed / 2 ** 32);
        this.#step =
            Math.imul((seed ^ 1_831_565_813) + high, 3_266_489_917) | 1;
    }

    /**
     * @param limit - A positive integer.
     * @returns An integer from 0 up to, but not including, the limit.
     */
    below(limit: number): number {
        // Mulberry32, with a step that depends on the seed.
        this.#state = (this.#state + this.#step) >>> 0;
        let mixed = this.#state;
        mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
    }

    /**
     * @param percent - How likely it is.
     * @returns Whether it happens.
     */
    chance(percent: number): boolean {
        return this.below(100) < percent;
    }

    /**
     * @param items - At least one item.
     * @returns One of them.
     */
    pick<T>(items: readonly [T, ...T[]]): T {
        return items[this.below(items.length)] ?? items[0];
    }
}
