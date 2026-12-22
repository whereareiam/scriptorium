import { describe, expect, it } from 'bun:test'
import { runtimeConfigSchema } from './schema/runtime-config-schema'

const source = { type: 'git', target: 'https://github.com/example/docs.git' }
const site = (...hosts: string[]) => ({ hosts, source })

describe('runtimeConfigSchema', () => {
  it('reads several sites and leaves secrets as names of variables', () => {
    const { sites } = runtimeConfigSchema.parse({
      sites: {
        anvil: {
          ...site('anvil.example.org'),
          triggers: { webhook: { secretVariable: 'ANVIL_WEBHOOK_SECRET' } },
        },
        identica: site('identica.example.org'),
      },
    })

    expect(Object.keys(sites)).toEqual(['anvil', 'identica'])
    expect(sites.anvil.source).toMatchObject({ defaultBranch: 'dev' })
    expect(sites.anvil.triggers.webhook?.secretVariable).toBe('ANVIL_WEBHOOK_SECRET')
  })

  it('lets one site alone answer to any host name', () => {
    expect(runtimeConfigSchema.parse({ sites: { docs: { source } } }).sites.docs.hosts).toEqual([])
  })

  it.each([
    ['no site', {}],
    ['a site without host names beside another', { a: site('a.org'), b: { source } }],
    ['a host name two sites share', { a: site('a.org'), b: site('a.org') }],
    ['a host name with a port', { a: site('a.org:3000') }],
    ['a site name that is not a folder name', { '../a': site('a.org') }],
    ['a secret written into the file', { a: { source, triggers: { webhook: { secret: 'x' } } } }],
  ])('rejects %s', (_, sites) => {
    expect(runtimeConfigSchema.safeParse({ sites }).success).toBe(false)
  })
})
