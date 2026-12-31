import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ipc } from '../ipc/bridge'
import type { QuickExtCompanionStatus } from '../types/models'

const DEFAULT_STATUS: QuickExtCompanionStatus = {
  installed: false,
  appPath: null,
  version: null,
  bundleId: 'com.altair.quickextensions',
  configPath: null,
  favoriteCount: 0,
  releasesUrl: 'https://github.com/Altair-Codes/Quick-Extensions/releases',
}

export const useCompanionStore = defineStore('companion', () => {
  const quickExt = ref<QuickExtCompanionStatus>({ ...DEFAULT_STATUS })
  const checking = ref(false)
  const checkedOnce = ref(false)

  async function refreshQuickExtStatus(): Promise<QuickExtCompanionStatus> {
    if (checking.value) return quickExt.value
    checking.value = true
    try {
      quickExt.value = await ipc.detectQuickExtensions()
    } catch {
      quickExt.value = { ...DEFAULT_STATUS }
    } finally {
      checking.value = false
      checkedOnce.value = true
    }
    return quickExt.value
  }

  return {
    quickExt,
    checking,
    checkedOnce,
    refreshQuickExtStatus,
  }
})
