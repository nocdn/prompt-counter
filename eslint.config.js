import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: ["extension/**", "node_modules/**", "chatgpt.com.har", "full_page*.txt"]
  },
  js.configs.recommended,
  {
    files: ["src/**/*.js", "scripts/**/*.mjs", "test/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.webextensions
      }
    },
    rules: {
      "no-console": ["error", { allow: ["warn", "error"] }]
    }
  }
];
