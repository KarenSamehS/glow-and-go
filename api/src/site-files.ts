import type { ServerResponse } from 'node:http';
import { sep } from 'node:path';
import type { ServeStaticModuleOptions } from '@nestjs/serve-static';

/**
 * The live site is one server, so the API also serves the built web/ folder.
 * WEB_FOLDER says where that is. On your computer Vite serves the site, so it
 * is not set.
 */
export function siteFiles(): ServeStaticModuleOptions[] {
  const rootPath = process.env.WEB_FOLDER;
  if (!rootPath) return [];
  return [
    {
      rootPath,
      // Any other address gets index.html, and the site shows the right page.
      // A missing API endpoint or file must stay a 404.
      exclude: /^\/(api|assets)(\/|$)/,
      serveStaticOptions: {
        setHeaders: (response: ServerResponse, path) => {
          // Vite puts a hash of the contents in the names in assets/, so those
          // files never change. index.html names them, so it must be fresh.
          response.setHeader(
            'Cache-Control',
            path.includes(`${sep}assets${sep}`)
              ? 'public, max-age=31536000, immutable'
              : 'no-cache',
          );
        },
      },
    },
  ];
}
