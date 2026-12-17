// Vite's import.meta.glob, used by convex-test to load Convex modules (tests/convex/setup.ts).
// Declared here so the root `tsc` doesn't need vite's own types.
interface ImportMeta {
  glob(pattern: string | string[]): Record<string, () => Promise<unknown>>;
}
