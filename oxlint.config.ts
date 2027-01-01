import { builtinModules } from "node:module";

import { defineConfig } from "oxlint";

import manifest from "./package.json" with { type: "json" };

const dependencyGroups: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
} = manifest;
const publishedImports = [
    "**",
    "!./**",
    "!../**",
    "!node:*{,/**}",
    ...[
        manifest.name,
        ...Object.keys({
            ...dependencyGroups.dependencies,
            ...dependencyGroups.optionalDependencies,
            ...dependencyGroups.peerDependencies,
        }),
    ].map((name) => `!${name}{,/**}`),
];
const toolingImports = [
    ...publishedImports,
    ...[
        ...builtinModules,
        ...Object.keys(dependencyGroups.devDependencies ?? {}),
    ].map((name) => `!${name}{,/**}`),
];

/**
 * Rules turned off (each group says why they do not fit this code).
 *
 * @param rules - The names of the rules.
 * @returns The rules, each turned off.
 */
function off(...rules: string[]): Record<string, "off"> {
    return Object.fromEntries(rules.map((rule) => [rule, "off"]));
}

export default defineConfig({
    plugins: [
        "eslint",
        "typescript",
        "unicorn",
        "oxc",
        "import",
        "jsdoc",
        "node",
        "promise",
        "vitest",
    ],
    // Enable these categories broadly and opt in to restriction rules individually.
    categories: {
        correctness: "error",
        suspicious: "error",
        pedantic: "error",
        perf: "error",
        style: "error",
    },
    options: { typeAware: true, reportUnusedDisableDirectives: "error" },
    rules: {
        "no-restricted-imports": [
            "error",
            {
                patterns: [
                    {
                        group: toolingImports,
                        message:
                            "Declare tooling dependencies in package.json before importing them.",
                    },
                ],
            },
        ],
        eqeqeq: ["error", "smart"],
        "one-var": ["error", "never"],
        "func-style": ["error", "declaration", { allowTypeAnnotation: true }],
        // In a module, a function declared in a block is scoped to that block.
        "no-inner-declarations": [
            "error",
            "functions",
            { blockScopedFunctions: "allow" },
        ],
        "prefer-arrow-callback": ["error", { allowNamedFunctions: true }],
        "prefer-destructuring": ["error", { object: true, array: false }],
        "capitalized-comments": [
            "error",
            "always",
            // (Lines continuing a comment continue its sentence.)
            { ignorePattern: "oxfmt-ignore", ignoreConsecutiveComments: true },
        ],
        yoda: ["error", "never"],
        curly: ["error", "multi-line"],
        "no-unused-vars": [
            "error",
            { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
        ],
        "unicorn/numeric-separators-style": [
            "error",
            { hexadecimal: { onlyIfContainsSeparator: true } },
        ],
        "typescript/explicit-member-accessibility": [
            "error",
            { accessibility: "no-public" },
        ],
        // The types of exported classes have to be written out.
        "typescript/no-inferrable-types": ["error", { ignoreProperties: true }],
        "typescript/explicit-function-return-type": [
            "error",
            { allowExpressions: true },
        ],
        "typescript/no-confusing-void-expression": [
            "error",
            { ignoreArrowShorthand: true },
        ],
        "typescript/no-unnecessary-condition": [
            "error",
            { allowConstantLoopConditions: "only-allowed-literals" },
        ],
        "typescript/switch-exhaustiveness-check": [
            "error",
            { considerDefaultExhaustiveForUnions: true },
        ],
        "vitest/consistent-test-filename": [
            "error",
            { pattern: String.raw`\.spec\.ts$` },
        ],
        "vitest/consistent-test-it": ["error", { fn: "it" }],

        // Opt in to individual restriction rules.
        complexity: "error",
        "no-alert": "error",
        "no-bitwise": "error",
        "no-console": "error",
        "no-div-regex": "error",
        "no-empty": "error",
        "no-empty-function": "error",
        "no-implicit-globals": "error",
        "no-proto": "error",
        "no-regex-spaces": "error",
        "no-restricted-globals": "error",
        "no-restricted-properties": "error",
        "no-sequences": "error",
        "no-var": "error",
        "no-void": "error",
        "unicode-bom": "error",
        "import/extensions": "error",
        "import/no-amd": "error",
        "import/no-commonjs": "error",
        "import/no-cycle": "error",
        "import/no-dynamic-require": "error",
        "import/no-webpack-loader-syntax": "error",
        "import/unambiguous": "error",
        "jsdoc/check-access": "error",
        "jsdoc/empty-tags": "error",
        "node/handle-callback-err": "error",
        "node/no-new-require": "error",
        "node/no-path-concat": "error",
        "node/no-process-env": "error",
        "oxc/bad-bitwise-operator": "error",
        "oxc/no-barrel-file": "error",
        "oxc/no-const-enum": "error",
        "promise/catch-or-return": "error",
        "promise/spec-only": "error",
        "typescript/explicit-module-boundary-types": "error",
        "typescript/no-dynamic-delete": "error",
        "typescript/no-empty-object-type": "error",
        "typescript/no-explicit-any": "error",
        "typescript/no-import-type-side-effects": "error",
        "typescript/no-invalid-void-type": "error",
        "typescript/no-namespace": "error",
        "typescript/no-non-null-assertion": "error",
        "typescript/no-require-imports": "error",
        "typescript/no-restricted-types": "error",
        "typescript/no-var-requires": "error",
        "typescript/prefer-literal-enum-member": "error",
        "typescript/use-unknown-in-catch-callback-variable": "error",
        "unicorn/no-abusive-eslint-disable": "error",
        "unicorn/no-anonymous-default-export": "error",
        "unicorn/no-array-for-each": "error",
        "unicorn/no-array-reduce": "error",
        "unicorn/no-document-cookie": "error",
        "unicorn/no-length-as-slice-end": "error",
        "unicorn/no-magic-array-flat-depth": "error",
        "unicorn/no-process-exit": "error",
        "unicorn/no-useless-iterator-to-array": "error",
        "unicorn/prefer-modern-math-apis": "error",
        "unicorn/prefer-module": "error",
        "unicorn/prefer-node-protocol": "error",
        "unicorn/prefer-number-properties": "error",

        // Tests pass `undefined` on purpose, and the callbacks get it for no result.
        "unicorn/no-useless-undefined": [
            "error",
            { checkArguments: false, checkArrowFunctionBody: false },
        ],
        "import/consistent-type-specifier-style": [
            "error",
            "prefer-top-level-if-only-type-imports",
        ],
        "vitest/prefer-expect-assertions": [
            "error",
            { onlyFunctionsWithAsyncKeyword: true },
        ],
        // Ceilings on the size of a function.
        "max-statements": ["error", 20],
        "max-params": ["error", 4],
        "max-lines-per-function": ["error", 60],
        // Files over 500 lines need a strong reason.
        "max-lines": [
            "error",
            { max: 500, skipBlankLines: true, skipComments: true },
        ],
        // Small classes sit next to the one that uses them.
        ...off("max-classes-per-file"),
        // Positions and counts are literals.
        ...off("no-magic-numbers"),
        ...off(
            // The nodes of domhandler have `null` for no parent and no sibling.
            "unicorn/no-null",
        ),
        // Contradicts unicorn/prefer-ternary.
        ...off("no-ternary"),
        // The tests read the readme with the modules of Node.js.
        ...off("import/no-nodejs-modules"),
        // Use the type-aware rule so returning an existing promise also counts.
        "require-await": "off",
        "typescript/require-await": "error",
        ...off(
            // `let x = undefined` would contradict unicorn/no-useless-undefined.
            "init-declarations",
            // Oxfmt sorts imports.
            "sort-imports",
            // The public API is named exports, declared where they are defined.
            "import/no-named-export",
            "import/prefer-default-export",
            "import/group-exports",
            // The exported types sit above the class that uses them.
            "import/exports-last",
        ),
        ...off(
            // TypeScript has the types, and JSDoc copies of them would go stale.
            "jsdoc/require-param-type",
            "jsdoc/require-returns-type",
            // Would change the published types.
            "typescript/prefer-readonly-parameter-types",
        ),
        ...off(
            // Contradicts vitest/prefer-importing-vitest-globals.
            "vitest/no-importing-vitest-globals",
            // Contradicts vitest/prefer-strict-boolean-matchers.
            "vitest/prefer-to-be-truthy",
            // Contradicts vitest/valid-title.
            "vitest/prefer-describe-function-title",
            // Contradicts vitest/prefer-called-once.
            "vitest/prefer-called-times",
            // Contradicts vitest/require-hook.
            "vitest/no-hooks",
        ),
    },
    overrides: [
        {
            // The published package may import only its dependencies and Node.js modules.
            files: ["src/**/*.ts"],
            excludeFiles: ["**/*.spec.ts"],
            rules: {
                "no-restricted-imports": [
                    "error",
                    {
                        patterns: [
                            {
                                group: publishedImports,
                                message:
                                    "Published source may only import runtime dependencies and Node.js modules.",
                            },
                        ],
                    },
                ],
            },
        },
        {
            files: ["**/*.spec.ts"],
            rules: off(
                // The tests check the module's exports through its namespace.
                "import/no-namespace",
                "import/namespace",
                // Statement counts and lengths of test suites say little.
                "max-statements",
                "max-lines-per-function",
            ),
        },
        {
            files: ["fuzz/**"],
            rules: off(
                // Random numbers are made of bits.
                "no-bitwise",
                // The attribute `x`.
                "id-length",
                // What threads and modules hand over has no type.
                "typescript/no-unsafe-type-assertion",
                // Types come from the source, the code from the build.
                "import/no-namespace",
                // The threads of Node.js don't have origins.
                "unicorn/require-post-message-target-origin",
            ),
        },
        {
            files: ["*.config.ts"],
            // Rules and options are grouped by topic, not sorted.
            rules: off("sort-keys"),
        },
    ],
});
