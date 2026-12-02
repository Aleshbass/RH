// Builds dist/esm (ESM + .d.ts) and dist/cjs (CommonJS) with the TypeScript compiler.
// TSC env var may point at a tsc.js; defaults to the one on PATH via npx.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const local = new URL("./node_modules/typescript/bin/tsc", import.meta.url);
const tsc = process.env.TSC ? ["node", [process.env.TSC]] : fs.existsSync(local) ? ["node", [local.pathname.replace(/^\/([A-Za-z]:)/, "$1")]] : ["npx", ["tsc"]];
const run = (args) => execFileSync(tsc[0], [...tsc[1], ...args], { stdio: "inherit", shell: tsc[0] === "npx" && process.platform === "win32" });

fs.rmSync("dist", { recursive: true, force: true });
run(["-p", "tsconfig.json"]);
run(["-p", "tsconfig.json", "--module", "CommonJS", "--moduleResolution", "Node", "--declaration", "false", "--outDir", "dist/cjs"]);
fs.renameSync("dist/cjs/index.js", "dist/cjs/index.cjs");
fs.writeFileSync("dist/cjs/package.json", JSON.stringify({ type: "commonjs" }) + "\n");
console.log("built dist/esm and dist/cjs");
