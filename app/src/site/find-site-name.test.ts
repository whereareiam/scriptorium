import { expect, test } from 'bun:test'
import { runtimeConfigSchema } from '@/config/schema/runtime-config-schema'
import { findSiteName } from './find-site-name'

const source = { type: 'local', target: '.' }

test('finds the site by host name, whatever its case, port or trailing dot', () => {
  const config = runtimeConfigSchema.parse({
    sites: {
      anvil: { hosts: ['anvil.example.org', 'anvil.localhost'], source },
      identica: { hosts: ['identica.example.org'], source },
    },
  })

  expect(findSiteName(config, 'anvil.example.org')).toBe('anvil')
  expect(findSiteName(config, 'Anvil.localhost:3000')).toBe('anvil')
  expect(findSiteName(config, 'identica.example.org.')).toBe('identica')
  expect(findSiteName(config, 'example.org')).toBeUndefined()
  expect(findSiteName(config, '10.0.0.1:3000')).toBeUndefined()
  expect(findSiteName(config, null)).toBeUndefined()
})

test('one site without host names answers to all, and one with them only to those', () => {
  const open = runtimeConfigSchema.parse({ sites: { docs: { source } } })
  const named = runtimeConfigSchema.parse({ sites: { docs: { hosts: ['docs.org'], source } } })

  expect(findSiteName(open, 'anything:3000')).toBe('docs')
  expect(findSiteName(open, null)).toBe('docs')
  expect(findSiteName(named, 'other.org')).toBeUndefined()
})
