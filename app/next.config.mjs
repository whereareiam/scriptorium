import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** @type {import('next').NextConfig} */
const config = {
  output: 'standalone',
  // Preserve RSC headers and query parameters for safe shared-cache decisions.
  skipProxyUrlNormalize: true,
  reactStrictMode: true,
  transpilePackages: [
    '@scriptorium/server',
    '@scriptorium/server-api',
    '@scriptorium/server-worker-api',
    '@scriptorium/server-worker',
    '@scriptorium/source-api',
    '@scriptorium/source-git',
    '@scriptorium/source-local',
    '@scriptorium/trigger-api',
    '@scriptorium/trigger-github',
    '@scriptorium/ui',
  ],
  // The app starts dist/bundle-process as a process of its own, which loads esbuild and its
  // native binary to bundle project components, so nothing the app imports leads to them.
  outputFileTracingIncludes: {
    '/**': [
      './dist/bundle-process/**',
      '../node_modules/esbuild/**',
      '../node_modules/@esbuild/**',
    ],
  },
  // A developer's own configuration never ends up in a build.
  outputFileTracingExcludes: { '/**': ['./scriptorium.json'] },
  outputFileTracingRoot: path.join(__dirname, '..'),
}

export default config
