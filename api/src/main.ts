import { config } from './config/env'
import { services } from './container'
import { createApp } from './http/app'

createApp(services).listen(config.port, () => {
  console.log(`API rodando em ${config.apiUrl}`)
})
