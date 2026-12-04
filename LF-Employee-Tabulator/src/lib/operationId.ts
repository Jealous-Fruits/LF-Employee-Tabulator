function createOperationId(): string {
  return globalThis.crypto?.randomUUID?.() ??
    `save-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export { createOperationId }
