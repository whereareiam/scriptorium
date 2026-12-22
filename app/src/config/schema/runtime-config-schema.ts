import path from 'node:path'
import { z } from 'zod'

/** The name of an environment variable that holds a secret; the file never holds the secret. */
const secretVariableSchema = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/)

const localSourceSchema = z.strictObject({
  type: z.literal('local'),
  target: z.string().min(1),
})

const gitSourceSchema = z.strictObject({
  type: z.literal('git'),
  target: z.string().min(1),
  defaultBranch: z.string().min(1).default('dev'),
  auth: z
    .strictObject({
      tokenVariable: secretVariableSchema,
      username: z.string().min(1).default('x-access-token'),
    })
    .optional(),
})

const siteConfigSchema = z.strictObject({
  /** The host names the site answers to; one site alone may leave them out and answers to any. */
  hosts: z
    .array(
      z
        .string()
        .regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/, 'Write a lowercase host name without a port.'),
    )
    .default([]),
  source: z.discriminatedUnion('type', [localSourceSchema, gitSourceSchema]),
  triggers: z
    .strictObject({
      webhook: z.strictObject({ secretVariable: secretVariableSchema }).optional(),
    })
    .default({}),
})

export const runtimeConfigSchema = z
  .strictObject({
    runtime: z
      .strictObject({
        dataDir: z.string().min(1),
      })
      .default(() => ({ dataDir: path.resolve(process.cwd(), '.scriptorium', 'runtime') })),
    /** By name, which is also the name of the folder a site keeps its content in. */
    sites: z.record(z.string().regex(/^[a-z0-9][a-z0-9-]*$/), siteConfigSchema),
  })
  .superRefine(({ sites }, context) => {
    const names = Object.keys(sites)
    if (names.length === 0) {
      context.addIssue({ code: 'custom', path: ['sites'], message: 'List at least one site.' })
    }

    const siteByHost = new Map<string, string>()
    for (const [name, { hosts }] of Object.entries(sites)) {
      const path = ['sites', name, 'hosts']
      if (names.length > 1 && hosts.length === 0) {
        context.addIssue({
          code: 'custom',
          path,
          message: 'Every site needs its host names when there are several.',
        })
      }

      for (const host of hosts) {
        const other = siteByHost.get(host)
        if (other) {
          context.addIssue({
            code: 'custom',
            path,
            message: `${host} is already a host name of ${other}.`,
          })
        }
        siteByHost.set(host, name)
      }
    }
  })

export type RuntimeConfig = z.infer<typeof runtimeConfigSchema>
export type SiteConfig = z.infer<typeof siteConfigSchema>
