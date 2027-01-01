/*
 * Checks random documents on all cores until the time is up, and prints what
 * went wrong. Needs `npm run build` first.
 *
 *     node fuzz/run.ts <seconds> [first seed] [htmlparser2 | parse5]
 */
import { once } from "node:events";
import { availableParallelism } from "node:os";
import process from "node:process";
import {
    isMainThread,
    parentPort,
    Worker,
    workerData,
} from "node:worker_threads";

import type * as Source from "../src/index.ts";
import type * as TreeSource from "../src/parse5/index.ts";
import { checkTree } from "./check-tree.ts";
import { check } from "./check.ts";
import type { Result as CheckResult } from "./comparison.ts";

/** Seeds that a thread checks before it reports back. */
const BLOCK = 100;
/** Failures that are printed. */
const SHOWN = 20;

interface Result {
    seeds: number;
    cases: number;
    matches: number;
    failures: string[];
}

interface Task {
    first: number;
    /** The number of threads: the seeds are dealt out in turns. */
    threads: number;
    until: number;
    mode: string;
}

async function load(mode: string): Promise<(seed: number) => CheckResult> {
    if (mode === "parse5") {
        const url = new URL("../dist/parse5/index.js", import.meta.url).href;
        const { Cornet } = (await import(url)) as typeof TreeSource;
        return (seed) => checkTree(Cornet, seed);
    }
    const built = new URL("../dist/index.js", import.meta.url).href;
    const { Cornet } = (await import(built)) as typeof Source;
    return (seed) => check(Cornet, seed);
}

async function work({ first, threads, until, mode }: Task): Promise<void> {
    const run = await load(mode);
    for (let start = first; Date.now() < until; start += BLOCK * threads) {
        const result: Result = {
            cases: 0,
            failures: [],
            matches: 0,
            seeds: BLOCK,
        };
        for (let seed = start; seed < start + BLOCK; seed++) {
            const { cases, failures, matches } = run(seed);
            result.cases += cases;
            result.matches += matches;
            for (const failure of failures) {
                result.failures.push(JSON.stringify(failure));
            }
        }
        parentPort?.postMessage(result);
    }
}

async function main(
    seconds: number,
    first: number,
    mode: string,
): Promise<void> {
    const threads = availableParallelism();
    const until = Date.now() + seconds * 1000;
    const total: Result = { cases: 0, failures: [], matches: 0, seeds: 0 };
    await Promise.all(
        Array.from({ length: threads }, async (_, index) => {
            const task: Task = {
                first: first + index * BLOCK,
                mode,
                threads,
                until,
            };
            const worker = new Worker(new URL(import.meta.url), {
                workerData: task,
            });
            worker.on("message", (result: Result) => {
                total.seeds += result.seeds;
                total.cases += result.cases;
                total.matches += result.matches;
                for (const failure of result.failures) {
                    total.failures.push(failure);
                    if (total.failures.length <= SHOWN) {
                        process.stdout.write(`${failure}\n`);
                    }
                }
            });
            await once(worker, "exit");
        }),
    );
    const { failures, ...counts } = total;
    process.stdout.write(
        `${JSON.stringify({ ...counts, failures: failures.length, first, mode })}\n`,
    );
    process.exitCode = failures.length > 0 ? 1 : 0;
}

if (isMainThread) {
    const [seconds = 60, first = 1, mode = "htmlparser2"] =
        process.argv.slice(2);
    if (mode !== "htmlparser2" && mode !== "parse5") {
        throw new Error(`Unknown parser: ${mode}`);
    }
    await main(Number(seconds), Number(first), mode);
}
if (!isMainThread) await work(workerData as Task);
