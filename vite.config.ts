import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectLicenses, writeLicensesFile } from './scripts/licenses.mjs';
import { defineConfig, type Plugin } from 'vite';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const emptyNodeModule = here('./src/lib/empty-node-module.ts');

async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full)));
    else out.push(full);
  }
  return out;
}

/**
 * Base de PWA: al terminar la compilación escribe dist/sw.js con la lista de
 * TODOS los archivos de la app (y solo esos), para guardarlos en caché, y
 * cuáles de ellos son esenciales para abrir la app (se guardan primero).
 */
function serviceWorker(): Plugin {
  let outDir = '';
  /** Código, estilos y archivos que necesita la pantalla de inicio. */
  const core = new Set<string>();
  return {
    name: 'pdf-studio-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    generateBundle(_options, bundle) {
      core.clear();
      const visit = (fileName: string) => {
        const chunk = bundle[fileName];
        if (!chunk || chunk.type !== 'chunk' || core.has(fileName)) return;
        core.add(fileName);
        chunk.viteMetadata?.importedCss.forEach((file) => core.add(file));
        // Los workers (pdf.js, qpdf, escaneos…) también figuran como archivos
        // importados, pero solo se usan dentro de las herramientas.
        chunk.viteMetadata?.importedAssets.forEach((file) => {
          if (!/\.(m?js|wasm)$/.test(file)) core.add(file);
        });
        // Solo lo que se importa de forma estática: las herramientas (import
        // dinámico) quedan para después.
        chunk.imports.forEach(visit);
      };
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk' && output.isEntry) visit(output.fileName);
      }
    },
    async closeBundle() {
      const root = here('./');
      const dist = join(root, outDir);
      const files = (await listFiles(dist))
        .map((file) => relative(dist, file).split(sep).join('/'))
        .filter((file) => file !== 'sw.js')
        .sort();
      // La versión cambia cuando cambia cualquier archivo: así el navegador
      // descarga la app nueva y borra la copia anterior.
      const hash = createHash('sha256');
      for (const file of files) hash.update(file).update(await readFile(join(dist, file)));
      // Esenciales: lo de arriba más el ícono, el manifiesto y los íconos de la app instalada.
      const essential = files.filter((file) => core.has(file) || !file.startsWith('assets/') && !file.startsWith('pdfjs/'));
      if (!essential.some((file) => file.endsWith('.js'))) throw new Error('No se encontró el código principal para el service worker.');
      const template = await readFile(join(root, 'pwa', 'sw.template.js'), 'utf8');
      const code = template
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace('__CORE__', JSON.stringify(essential.map((file) => `./${file}`), null, 2))
        .replace('__FILES__', JSON.stringify(files.map((file) => `./${file}`), null, 2));
      await writeFile(join(dist, 'sw.js'), code);
    },
  };
}

/**
 * Versión de un solo archivo: los recursos de pdf.js (public/pdfjs/) se
 * incrustan en el código como base64, porque un archivo abierto con doble clic
 * no puede leer otros archivos.
 */
function embeddedPdfjsAssets(): Plugin {
  const id = 'virtual:pdfjs-assets';
  return {
    name: 'pdf-studio-embedded-pdfjs-assets',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    async load(source) {
      if (source !== `\0${id}`) return null;
      const base = here('./public/pdfjs/');
      const folders = { cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' };
      const result: Record<string, Record<string, string>> = {};
      for (const [kind, folder] of Object.entries(folders)) {
        result[kind] = {};
        for (const name of await readdir(join(base, folder))) {
          if (name.endsWith('.md') || name.startsWith('LICENSE')) continue;
          result[kind][name] = (await readFile(join(base, folder, name))).toString('base64');
        }
      }
      return `export default ${JSON.stringify(result)};`;
    },
  };
}

/**
 * Licencias de terceros (scripts/licenses.mjs): se calculan al compilar a
 * partir de los paquetes instalados. La pantalla "Acerca de y licencias" las
 * lee de 'virtual:licencias' (así funciona sin internet y en el archivo
 * único), y se escribe también LICENCIAS-TERCEROS.md.
 */
function thirdPartyLicenses(): Plugin {
  const id = 'virtual:licencias';
  let data: ReturnType<typeof collectLicenses> | undefined;
  return {
    name: 'pdf-studio-licencias',
    buildStart() {
      data = collectLicenses();
      writeLicensesFile(data);
    },
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(source) {
      if (source !== `\0${id}`) return null;
      data ??= collectLicenses();
      return `export default ${JSON.stringify(data)};`;
    },
  };
}

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    // Rutas relativas: la carpeta dist/ funciona en cualquier hosting estático.
    base: './',
    // Puerto propio y fijo: el navegador separa el almacenamiento por dirección
    // (origen), así PDF Studio no comparte nada con otros proyectos en localhost.
    server: { port: 5190, strictPort: true },
    preview: { port: 4173 },
    // En el archivo único no hacen falta los archivos de public/: el script
    // scripts/build-single-file.mjs incrusta el ícono.
    publicDir: single ? false : 'public',
    build: single
      ? {
        target: 'es2022',
        outDir: 'dist-single-tmp',
        emptyOutDir: true,
        chunkSizeWarningLimit: 30000,
        // Todo (fuentes, WebAssembly, imágenes) se incrusta en el código.
        assetsInlineLimit: () => true,
        cssCodeSplit: false,
        modulePreload: false,
        rollupOptions: { output: { inlineDynamicImports: true } },
      }
      : { target: 'es2022', chunkSizeWarningLimit: 3500 },
    worker: single
      ? { format: 'iife', rollupOptions: { output: { inlineDynamicImports: true } } }
      : { format: 'es' },
    resolve: {
      alias: {
        // qpdf-wasm solo usa estos módulos de Node.js fuera del navegador.
        fs: emptyNodeModule,
        path: emptyNodeModule,
        crypto: emptyNodeModule,
        // Diferencias entre la versión normal y la de un solo archivo.
        'app-platform': here(single ? './src/platform/single.ts' : './src/platform/web.ts'),
      },
    },
    plugins: single ? [embeddedPdfjsAssets(), thirdPartyLicenses()] : [serviceWorker(), thirdPartyLicenses()],
  };
});
