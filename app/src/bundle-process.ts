import { serveBundleJob } from '@scriptorium/server-worker-bundle'
import { createSourceAdapter } from '@/config/create-source-adapter'
import { loadProjectConfig } from '@/config/load-project-config'
import { loadRuntimeConfig } from '@/config/load-runtime-config'

// The entry of the process that prepares content; the app starts it from dist/bundle-process.
serveBundleJob({
  sourceAdapter: createSourceAdapter(loadRuntimeConfig()),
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
