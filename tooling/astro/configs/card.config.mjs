import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'
import path from 'path'

const portOffset = Number(process.env.WORKTREE_PORT_OFFSET) || 0

// Never read by `bun run build`. srcDir keeps this config's page router off src/pages, which excludes the card
// structurally, where a pageExtensions regex over a filename leaks once a route is renamed.

// The base port sits outside the band `astro.config.mjs` serves from, so a card server and a dev server never contend.

// The dev toolbar is off because it paints over the viewport the capture cuts the card from.
export default defineConfig({
  devToolbar: { enabled: false },
  srcDir: './card-src',
  outDir: './card-dist',
  publicDir: './public',
  integrations: [react()],
  server: {
    port: 4421 + portOffset,
  },
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve('./src'),
      },
    },
    server: {
      strictPort: true,
    },
    preview: {
      strictPort: true,
    },
  },
})
