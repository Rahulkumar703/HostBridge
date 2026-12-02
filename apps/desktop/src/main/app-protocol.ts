import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';
import { APP_HOST, APP_SCHEME } from '@hostbridge/shared';
import { resolveAppPath } from './app-path';

/** Must run before the app is ready. Gives the packaged UI a real, secure origin. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/** Serves the built renderer files from `out/renderer` through app://hostbridge/. */
export function registerAppProtocol(): void {
  const root = join(__dirname, '../renderer');
  protocol.handle(APP_SCHEME, (request) => {
    const url = new URL(request.url);
    if (url.host !== APP_HOST) return new Response('Not found', { status: 404 });
    const target = resolveAppPath(root, url.pathname);
    if (!target) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(target).toString());
  });
}
