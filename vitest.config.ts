export default {
    test: {
        include: ["./tests/**/*.test.ts"],
        exclude: ["**/benchmark.test.ts", "./tests/benchmark.complex.test.ts"],
        // compile-time contracts (`*.test-d.ts`) are checked with tsc as part of `vitest run`
        typecheck: {
            enabled: true,
            include: ["./tests/**/*.test-d.ts"],
            tsconfig: "./tsconfig.test.json",
        },
    },
};
