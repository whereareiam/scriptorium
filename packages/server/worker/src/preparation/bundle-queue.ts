/**
 * Runs one preparation at a time, in the order they were asked for. Workers that share a queue
 * never have two bundle processes in memory.
 */
export class BundleQueue {
  private last: Promise<unknown> = Promise.resolve()

  run<Value>(preparation: () => Promise<Value>): Promise<Value> {
    const result = this.last.then(preparation)
    this.last = result.catch(() => undefined)
    return result
  }
}
