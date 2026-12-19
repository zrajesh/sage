// Lint configuration. Every rule is at "error"; see docs/engineering/coding-standards.md.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";
import nextPlugin from "@next/eslint-plugin-next";
import prettier from "eslint-config-prettier";
import { createRequire } from "node:module";

const noRepeatedPropertyAccess = createRequire(import.meta.url)(
  "./eslint-rules/no-repeated-property-access.cjs",
);

const MODULES = [
  "access",
  "profile",
  "conversations",
  "chat",
  "onboarding",
  "agents",
  "memory",
  "knowledge",
  "projects",
  "tasks",
  "tools",
  "approvals",
  "integrations",
  "workflows",
  "automations",
  "notifications",
  "briefings",
  "research",
  "engineering",
  "shopping",
  "audit",
  "usage",
];

// Vendor SDKs may only be imported inside src/server/platform (architecture rule 6).
const VENDOR_SDKS = [
  "ai",
  "@ai-sdk/*",
  "@neondatabase/*",
  "@vercel/blob",
  "@vercel/sandbox",
  "resend",
  "@sentry/*",
  "web-push",
  "googleapis",
  "@octokit/*",
  "@tavily/*",
  "postgres",
  "pg",
];

// Plugin presets ship many rules at "warn"; every rule here runs at "error".
const asErrors = (rules) => Object.fromEntries(Object.keys(rules).map((name) => [name, "error"]));

const restrict = (patterns) => ({
  "no-restricted-imports": ["error", { patterns }],
});

const otherModuleInternals = (own) =>
  MODULES.filter((name) => name !== own).map((name) => ({
    group: [`@/server/modules/${name}/*`, `!@/server/modules/${name}/service`],
    message: `Modules talk only through exported service functions (${name}/service).`,
  }));

// One-way dependencies between modules that would otherwise import each other: the key may not
// import the listed modules (tasks depends on projects; projects reads tasks through a port).
const NEVER_IMPORTS = { projects: ["tasks"] };

const forbiddenModules = (own) =>
  (NEVER_IMPORTS[own] ?? []).map((name) => ({
    group: [`@/server/modules/${name}/*`],
    message: `${own} must not depend on ${name}; take what it needs through a port (see ${own}/service).`,
  }));

export default tseslint.config(
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "next-env.d.ts",
      "eslint-rules/**",
      ".workflow-vitest/**",
      ".workflow-data/**",
      "scripts/**/*.mjs",
      "*.config.*",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: {
      "react-hooks": reactHooks,
      "jsx-a11y": jsxA11y,
      "@next/next": nextPlugin,
      "frontend-axiom": { rules: { "no-repeated-property-access": noRepeatedPropertyAccess } },
    },
    rules: {
      ...asErrors(reactHooks.configs.recommended.rules),
      ...asErrors(jsxA11y.flatConfigs.recommended.rules),
      ...asErrors(nextPlugin.configs.recommended.rules),
      ...asErrors(nextPlugin.configs["core-web-vitals"].rules),
      "frontend-axiom/no-repeated-property-access": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "no-restricted-syntax": [
        "error",
        { selector: "TSEnumDeclaration", message: "Use an as-const object or a string union." },
        {
          selector:
            "CallExpression[callee.object.name='request'][callee.property.name=/^(json|text|formData|arrayBuffer|blob)$/]",
          message:
            "Read request bodies with readJsonBody, readLimitedText or readLimitedForm (byte cap).",
        },
      ],
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["error", { max: 80, skipBlankLines: true, skipComments: true }],
      complexity: ["error", 15],
      "max-depth": ["error", 5],
      "max-params": ["error", 3],
      "no-console": "error",
      eqeqeq: "error",
      ...restrict([
        { group: VENDOR_SDKS, message: "Import vendor SDKs only inside src/server/platform." },
      ]),
    },
  },
  {
    // Platform adapters are the only place vendor SDKs may appear.
    files: ["src/server/platform/**"],
    rules: restrict([]),
  },
  {
    // Client-side code never reaches into the server tree.
    files: ["src/components/**", "src/features/**"],
    rules: restrict([
      { group: VENDOR_SDKS, message: "Import vendor SDKs only inside src/server/platform." },
      {
        group: ["@/server/*"],
        message: "UI code uses contracts and API modules, not server code.",
      },
    ]),
  },
  {
    // Contracts are shared by client and server, so they import nothing from either.
    files: ["src/contracts/**"],
    rules: restrict([
      {
        group: ["@/server/*", "@/features/*", "@/components/*", "@/app/*"],
        message: "Contracts depend on nothing but zod.",
      },
    ]),
  },
  {
    // Route handlers hold no business logic: no repositories, no database access.
    files: ["src/app/api/**"],
    rules: restrict([
      {
        group: ["@/server/modules/*/repository", "@/server/platform/db*"],
        message: "Handlers call services only.",
      },
      { group: VENDOR_SDKS, message: "Import vendor SDKs only inside src/server/platform." },
    ]),
  },
  ...MODULES.map((name) => ({
    files: [`src/server/modules/${name}/**`],
    rules: restrict([
      { group: VENDOR_SDKS, message: "Import vendor SDKs only inside src/server/platform." },
      {
        group: ["@/app/*", "@/features/*", "@/components/*"],
        message: "Server modules know nothing about the UI or HTTP.",
      },
      ...otherModuleInternals(name),
      ...forbiddenModules(name),
    ]),
  })),
  {
    // The service worker is plain JavaScript served as is, outside the TypeScript project.
    files: ["public/sw.js"],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      sourceType: "script",
      parserOptions: { projectService: false },
      globals: {
        self: "readonly",
        caches: "readonly",
        fetch: "readonly",
        Response: "readonly",
        URL: "readonly",
      },
    },
  },
  {
    files: ["tests/**", "**/*.test.ts", "**/*.test.tsx"],
    rules: {
      // Tests may talk to the disposable database directly.
      ...restrict([]),
    },
  },
  prettier,
);
