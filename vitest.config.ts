import { defineConfig } from "vitest/config";

export default defineConfig({
  // The editor's packages resolve to its source in editor/, as tsconfig.json's
  // paths say for the build.
  resolve: { tsconfigPaths: true },
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
  },
});
