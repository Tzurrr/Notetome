import './styles/base.css';
import './styles/editor.css';
import './styles/app.css';
import { isTauri } from './platform';
import type { Platform } from './platform';
import { App } from './ui/app';

async function createPlatform(): Promise<Platform> {
  if (isTauri) return (await import('./desktop')).desktopPlatform();
  return (await import('./web')).webPlatform();
}

async function main() {
  const platform = await createPlatform();
  const app = new App(platform, document.getElementById('app')!);
  await app.start();
  if (platform.kind === 'web') (await import('./webExtras')).setupWebExtras(app, platform);
}

main().catch(err => {
  console.error(err);
  document.getElementById('app')!.textContent = `Notetome could not start: ${err instanceof Error ? err.message : err}`;
});
