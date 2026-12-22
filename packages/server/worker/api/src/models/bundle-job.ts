/** One preparation, as the serving process hands it to the bundle process. */
export interface BundleJob {
  generationDir: string
  /** The generation being served; versions that did not change since are taken from it. */
  activeGenerationDir?: string
  /** Names of the MDX components the app provides; project components must not shadow them. */
  builtInComponentNames: string[]
}
