import type { LFForm as LFFormApi } from '../../.reference/lf-form-builder/types/src/lfform.js'

declare global {
  const LFForm: LFFormApi

  interface Window {
    LFForm: LFFormApi
  }
}

export {}
