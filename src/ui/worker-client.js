export function createWorkerClient(onReset) {
  let worker
  let closed = false
  let next = 0
  const pending = new Map()

  function rejectPending(error) {
    for (const request of pending.values()) request.reject(error)
    pending.clear()
  }

  function connect() {
    const instance = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' })
    const reset = (event) => {
      event.preventDefault()
      if (worker !== instance) return
      instance.terminate()
      worker = undefined
      const error = new Error('The data worker stopped. Import your CSV again to start a fresh session.')
      rejectPending(error)
      onReset?.(error)
    }

    instance.onmessage = ({ data: message }) => {
      const request = pending.get(message?.id)
      if (!request) return
      if (message.progress) { request.progress?.(message.progress); return }
      pending.delete(message.id)
      if (message.error) {
        request.reject(Object.assign(new Error(message.error), { code: message.code, delimiter: message.delimiter }))
      } else {
        request.resolve(message.result)
      }
    }
    instance.onerror = reset
    instance.onmessageerror = reset
    return instance
  }

  return {
    call(action, args = [], progress) {
      return new Promise((resolve, reject) => {
        if (closed) { reject(new Error('The data worker session is closed.')); return }
        const id = ++next
        try {
          worker ??= connect()
          pending.set(id, { resolve, reject, progress })
          worker.postMessage({ id, action, args })
        } catch (error) {
          pending.delete(id)
          reject(error)
        }
      })
    },
    close() {
      closed = true
      worker?.terminate()
      worker = undefined
      rejectPending(new Error('The data worker session is closed.'))
    },
  }
}
