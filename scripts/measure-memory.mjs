// Mide la memoria de la app con el PDF de 300 páginas (versión compilada:
// npm run build y npm run start en otra terminal). Uso:
//
//   node scripts/measure-memory.mjs
//
// Dos pruebas:
//   1. Organizar páginas: se recorre la lista de miniaturas de arriba abajo y
//      de vuelta, y se mide la memoria al final.
//   2. Comprimir PDF (nivel Recomendada, que convierte cada página en imagen):
//      memoria máxima mientras trabaja y al terminar.
// La memoria es la de todos los procesos de Edge que abre la prueba (página,
// GPU, workers), en MB. Usa el Microsoft Edge instalado; no guarda nada.

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:4173/';
const pdf = fileURLToPath(new URL('../test-files/prueba_grande_300-paginas.pdf', import.meta.url));

const server = await chromium.launchServer({ channel: 'msedge' });
const rootPid = server.process().pid;
const browser = await chromium.connect(server.wsEndpoint());

/** Memoria privada (MB) de Edge y todos sus procesos hijos. */
function processMemory() {
  const script = `
    $all = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Select-Object ProcessId,ParentProcessId,PrivatePageCount
    $ids = @{ ${rootPid} = $true }
    do { $added = $false; foreach ($p in $all) { if ($ids[[int]$p.ParentProcessId] -and -not $ids[[int]$p.ProcessId]) { $ids[[int]$p.ProcessId] = $true; $added = $true } } } while ($added)
    ($all | Where-Object { $ids[[int]$_.ProcessId] } | Measure-Object PrivatePageCount -Sum).Sum`;
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
  return Math.round(Number(out.trim()) / 1024 / 1024);
}

async function jsHeap(session) {
  const { metrics } = await session.send('Performance.getMetrics');
  return Math.round(metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1024 / 1024);
}

async function canvasPixels(page) {
  return page.evaluate(() => {
    let pixels = 0;
    for (const canvas of document.querySelectorAll('canvas')) pixels += canvas.width * canvas.height;
    return { lienzos: document.querySelectorAll('canvas').length, MB: Math.round((pixels * 4) / 1024 / 1024) };
  });
}

/** Fuerza la recolección de basura para medir lo que de verdad queda en memoria. */
async function settle(session, page) {
  await page.waitForTimeout(1500);
  await session.send('HeapProfiler.collectGarbage');
  await page.waitForTimeout(1500);
}

const result = {};

// --- 1. Organizar páginas --------------------------------------------------
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Performance.enable');
  await page.goto(`${base}#/organize`);
  await page.locator('input[type=file]').waitFor({ state: 'attached' });
  await settle(session, page);
  const start = processMemory();
  await page.locator('input[type=file]').first().setInputFiles(pdf);
  await page.locator('.thumb').nth(299).waitFor({ state: 'attached', timeout: 60_000 });
  // Se baja poco a poco hasta el final (para que se dibujen todas) y se vuelve arriba.
  let peak = 0;
  for (let y = 0; ; y += 600) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(120);
    if (y % 6000 === 0) peak = Math.max(peak, processMemory());
    const atEnd = await page.evaluate(() => window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2);
    if (atEnd) break;
  }
  await page.waitForTimeout(3000);
  peak = Math.max(peak, processMemory());
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle(session, page);
  const end = processMemory();
  result.organizar = {
    alAbrirMB: start,
    maximoMB: Math.max(peak, end),
    alFinalMB: end,
    usadaPorElPdfMB: end - start,
    heapJsMB: await jsHeap(session),
    lienzosEnPantalla: await canvasPixels(page),
  };
  await context.close();
  console.error(JSON.stringify(result.organizar));
}

// --- 2. Comprimir (Recomendada) ---------------------------------------------
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Performance.enable');
  await page.goto(`${base}#/compress`);
  await page.locator('input[type=file]').waitFor({ state: 'attached' });
  await settle(session, page);
  const start = processMemory();
  await page.locator('input[type=file]').first().setInputFiles(pdf);
  const button = page.getByRole('button', { name: 'Comprimir PDF' });
  await button.waitFor();
  await button.click();
  const ready = page.getByRole('button', { name: /Descargar (PDF comprimido|de todas formas)/ });
  let peak = start;
  const began = Date.now();
  while (!(await ready.isVisible())) {
    if (Date.now() - began > 900_000) throw new Error('Comprimir tardó demasiado');
    peak = Math.max(peak, processMemory());
    await page.waitForTimeout(1000);
  }
  const seconds = Math.round((Date.now() - began) / 1000);
  await settle(session, page);
  const end = processMemory();
  result.comprimir = {
    alAbrirMB: start,
    maximoMB: peak,
    alFinalMB: end,
    segundos: seconds,
    heapJsMB: await jsHeap(session),
    lienzosEnPantalla: await canvasPixels(page),
  };
  await context.close();
}

console.log(JSON.stringify(result, null, 2));
await browser.close();
await server.close();
