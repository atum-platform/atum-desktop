import fs from 'fs'
import { fileURLToPath } from 'node:url'
import path from 'path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const configDir = path.dirname(fileURLToPath(import.meta.url))

// `hgui` symlinks a worktree's node_modules to the main checkout. Vite realpaths
// those before enforcing server.fs.allow, so codicon/font assets resolve outside
// the worktree root and 404. Whitelist the real node_modules locations.
const real = (p: string): string | null => {
  try {
    return fs.realpathSync(p)
  } catch {
    return null
  }
}

const fsAllow = [
  ...new Set(
    [
      path.resolve(configDir, '../..'),
      real(path.resolve(configDir, 'node_modules')),
      real(path.resolve(configDir, '../../node_modules'))
    ].filter((p): p is string => p !== null)
  )
]

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  css: {
    // Pin an explicit (empty) PostCSS config. Tailwind is handled entirely by
    // `@tailwindcss/vite`, so the renderer needs no PostCSS plugins — and
    // without this, Vite's `postcss-load-config` walks UP the filesystem
    // looking for a stray `postcss.config.*` / `tailwind.config.*`. The desktop
    // build runs from inside the user's home tree (e.g.
    // `C:\Users\<name>\AppData\Local\hermes\hermes-agent\apps\desktop`), so an
    // unrelated Tailwind v3 config higher up the tree gets picked up and
    // reprocesses our v4 stylesheet, failing the build with
    // "`@layer base` is used but no matching `@tailwind base` directive is
    // present." Pinning the config makes the build hermetic.
    postcss: { plugins: [] }
  },
  build: {
    sourcemap: 'hidden',
    // Leave shared renderer defaults unminified. The canonical chat build uses
    // esbuild after splitting chunks. A single-chunk Rolldown transform previously
    // left a dangling Shiki re-export and a blank window at startup.
    minify: false,
    // The chat entry includes the desktop shell and editors.
    chunkSizeWarningLimit: 25000,
    rolldownOptions: { input: path.join(configDir, 'matrix.html'), output: { codeSplitting: true } }
  },
  resolve: {
    alias: {
      '@': path.resolve(configDir, './src'),
      '@hermes/plugin-sdk': path.resolve(configDir, './src/sdk/index.ts'),
      '@hermes/shared/billing': path.resolve(configDir, '../shared/src/billing-types.ts'),
      '@hermes/shared': path.resolve(configDir, '../shared/src'),
      react: path.resolve(configDir, '../../node_modules/react'),
      'react-dom': path.resolve(configDir, '../../node_modules/react-dom'),
      'react/jsx-dev-runtime': path.resolve(configDir, '../../node_modules/react/jsx-dev-runtime.js'),
      'react/jsx-runtime': path.resolve(configDir, '../../node_modules/react/jsx-runtime.js')
    },
    dedupe: ['react', 'react-dom']
  },
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    fs: {
      allow: fsAllow
    }
  },
  preview: {
    host: '127.0.0.1',
    port: 4174
  }
})
