import path from "path";
import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: {
    // Same @/ alias as tsconfig.json — component tests import components
    // that use @/components/… and @/lib/… paths.
    alias: { "@": path.resolve(__dirname, ".") },
  },
  test: { include: ["lib/**/*.test.{ts,tsx}"] },
  esbuild: { jsx: "automatic" },
});
