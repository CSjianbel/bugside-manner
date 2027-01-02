import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * Refuses imports against the direction set in docs/plan.md section 2. Each
 * folder of the triage server lists what it may not import from. No folder
 * imports the two files that put them together.
 */
const triageImports = Object.entries({
  agent: ["http"],
  cases: ["agent"],
  target: ["agent", "cases", "http"],
  http: ["agent", "cases", "target"],
}).map(([folder, refused]) => ({
  files: [`triage/server/src/${folder}/**/*.ts`],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            // Relative paths only, so a package with such a folder can still be used.
            regex: `^(\\.\\./)+(${[...refused.map((name) => `${name}/`), "app\\.js$", "index\\.js$"].join("|")})`,
            message: `${folder}/ may not import this. See docs/plan.md section 2.`,
          },
        ],
      },
    ],
  },
}));

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
      "**/src/generated/**",
      "**/next-env.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  ...triageImports,
);
