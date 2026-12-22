export async function register() {
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== 'nodejs') {
    return
  }

  const { startRuntime } = await import('./scriptorium')
  await startRuntime()
}
