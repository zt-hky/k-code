import { defineConfig, fontProviders } from "astro/config";

// Astro loads env with an empty prefix, and under `vp run` Vite+'s loadEnv then reports every
// variable to the task cache. Any env difference (TERM, VP_RAW_SUBCOMMAND, an agent's session
// vars) would rerun `astro check`. Without the runner client, loadEnv reads process.env directly;
// file tracking does not use this client.
delete process.env.VP_RUN_NODE_CLIENT_PATH;

const font = (name, cssVariable, weights, fallbacks) => ({
  name,
  cssVariable,
  provider: fontProviders.fontsource(),
  weights,
  styles: ["normal"],
  subsets: ["latin", "latin-ext"],
  fallbacks,
});

export default defineConfig({
  site: "https://kcode.agentbox.io.vn",
  // Keeps the space where a line breaks before an inline element.
  compressHTML: true,
  redirects: { "/docs": "/docs/introduction/" },
  fonts: [
    // Round terminals, like the strokes of the K in the logo.
    font("Gabarito", "--font-head", ["600 800"], ["system-ui", "sans-serif"]),
    font("Figtree", "--font-body", ["400 700"], ["system-ui", "sans-serif"]),
    font("JetBrains Mono", "--font-mono", ["400 600"], ["ui-monospace", "monospace"]),
  ],
  server: {
    port: Number(process.env.PORT ?? 4173),
  },
});
