// Pruebas automáticas de punta a punta (npm test).
//
// Usan el Microsoft Edge instalado en el computador (no se descarga ningún
// navegador) y prueban la versión compilada (dist/, servida con npm run start)
// y la versión de un solo archivo (dist-single/). Antes de correrlas hace falta
// `npm run test-files`; `npm test` compila las dos versiones.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    channel: 'msedge',
    baseURL: 'http://localhost:4173',
    acceptDownloads: true,
    viewport: { width: 1280, height: 900 },
    locale: 'es-CO',
    // Cámara simulada del navegador, para probar "Escanear con cámara".
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
    permissions: ['camera'],
  },
  webServer: {
    command: 'npm run start',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
