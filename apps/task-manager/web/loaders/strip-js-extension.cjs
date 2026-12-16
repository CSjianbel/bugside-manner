// The shared contracts are TypeScript but import each other as "./users.js"
// (the Node ESM convention). Turbopack doesn't map that back to "./users.ts",
// so drop the extension from relative specifiers and let it resolve normally.
/* global module -- CommonJS file; the repo's ESLint config declares no Node globals. */
module.exports = function stripJsExtension(source) {
  return source.replace(/(\bfrom\s+["']\.{1,2}\/[^"']+)\.js(["'])/g, "$1$2");
};
