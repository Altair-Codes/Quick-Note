import { createApp } from 'vue'
import { createPinia } from 'pinia'
import SettingsApp from './SettingsApp.vue'
import './styles/tokens.css'
import './styles/base.css'
import { DEFAULT_THEME_PRESET_ID, applyThemeToDocument } from './styles/themes'

const initialDark =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false
applyThemeToDocument(DEFAULT_THEME_PRESET_ID, initialDark)

const app = createApp(SettingsApp)
app.use(createPinia())
app.mount('#settings-app')
