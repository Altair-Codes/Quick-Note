import { createApp } from 'vue'
import { createPinia } from 'pinia'
import SettingsApp from './SettingsApp.vue'
import './styles/tokens.css'
import './styles/base.css'

const app = createApp(SettingsApp)
app.use(createPinia())
app.mount('#settings-app')
