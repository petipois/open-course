import tailwindcss from "@tailwindcss/vite";
// @ts-check
import { defineConfig } from 'astro/config';

import icon from "astro-icon";
import clerk from "@clerk/astro";
import node from "@astrojs/node";

// https://astro.build/config
export default defineConfig({
  vite: {
    plugins: [tailwindcss()],
  },
  // Server-rendered: the API routes, Clerk auth and payment checks run on every request.
  output: "server",
  // Dev/preview server; matches PUBLIC_URL=http://localhost:3000 in the README.
  // host: true listens on all interfaces (needed in containers / on a LAN).
  server: {
    port: 3000,
    host: true,
  },
  integrations: [icon(), clerk()],
  adapter: node({
    mode: "standalone",
  }),
});