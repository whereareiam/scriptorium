import { serveBundleJob } from '@scriptorium/server-worker-bundle'
import { createSourceAdapter } from '@/config/create-source-adapter'
import { loadProjectConfig } from '@/config/load-project-config'
import { loadRuntimeConfig, resolveSitePaths } from '@/config/load-runtime-config'

// The entry of the process that prepares content; the app starts it from dist/bundle-process
// with the name of the site whose content it prepares.
const siteName = process.argv[2]
const config = loadRuntimeConfig()
const site = config.sites[siteName]
if (!site) throw new Error(`There is no site "${siteName}" in scriptorium.json.`)

serveBundleJob({
  sourceAdapter: createSourceAdapter(site, resolveSitePaths(config, siteName)),
  async loadProject(projectRoot) {
    const project = await loadProjectConfig(projectRoot)

    return {
      project,
      workerProject: {
        homeRefName: project.versions.home,
        include: project.versions.include,
        extraRefNames: Object.keys(project.versions.meta),
      },
    }
  },
})
