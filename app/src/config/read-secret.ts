/** The secret in an environment variable that the configuration names. */
export function readSecret(variable: string) {
  const secret = process.env[variable]
  if (!secret) {
    throw new Error(`The environment variable ${variable}, named in scriptorium.json, is not set.`)
  }

  return secret
}
