// Must be the first import in index.ts — ESM evaluates all other imports before the importing module's body,
// so this side-effect module is the only spot a console.time can start before the heavy module evaluation.
console.time("[startup] init");
