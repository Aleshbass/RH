// Builds dist/esm (ES modules) and dist/cjs (CommonJS), each with .d.ts files.
//   node scripts/build.mjs
// Uses the local TypeScript (devDependency). Override with TSC=/path/to/tsc and add
// TS_TYPE_ROOTS=/path/to/node_modules/@types when @types/node lives elsewhere.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

let tsc = process.env.TSC;
if (!tsc) {
  try {
    tsc = require.resolve("typescript/bin/tsc", { paths: [root] });
  } catch {
    console.error("TypeScript not found. Run `npm install` in sdks/node, or set TSC=/path/to/typescript/bin/tsc.");
    process.exit(1);
  }
}

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const versionSource = readFileSync(join(root, "src", "version.ts"), "utf8");
if (!versionSource.includes(`VERSION = "${pkg.version}"`)) {
  console.error(`src/version.ts does not match package.json version ${pkg.version}.`);
  process.exit(1);
}

const extra = process.env.TS_TYPE_ROOTS ? ["--typeRoots", process.env.TS_TYPE_ROOTS] : [];
const dist = join(root, "dist");
if (existsSync(dist)) rmSync(dist, { recursive: true, force: true });

const run = (args) => {
  try {
    execFileSync(process.execPath, [tsc, "-p", join(root, "tsconfig.json"), ...args, ...extra], { stdio: "inherit", cwd: root });
  } catch {
    console.error("TypeScript build failed.");
    process.exit(1);
  }
};

run(["--module", "ES2020", "--moduleResolution", "bundler", "--outDir", join(dist, "esm")]);
run(["--module", "CommonJS", "--moduleResolution", "node10", "--outDir", join(dist, "cjs")]);

mkdirSync(join(dist, "esm"), { recursive: true });
writeFileSync(join(dist, "esm", "package.json"), JSON.stringify({ type: "module" }, null, 2) + "\n");
writeFileSync(join(dist, "cjs", "package.json"), JSON.stringify({ type: "commonjs" }, null, 2) + "\n");
console.log(`Built @rehabify/node ${pkg.version} → dist/esm, dist/cjs`);
