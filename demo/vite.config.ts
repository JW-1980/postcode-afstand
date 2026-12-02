import { defineConfig } from "vite";

// Alleen voor de demo en de schermafbeeldingen; de bibliotheek zelf wordt niet met Vite gebouwd.
export default defineConfig({
  esbuild: { jsx: "automatic" },
  server: { port: 5199, strictPort: true },
});
