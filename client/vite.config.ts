import { defineConfig, type Plugin } from 'vite';

/**
 * scripts/play-phone.sh sets this to the bridge's port: the dev server is then open to the local network and passes
 * /engine on to the bridge (which itself listens to this computer only), so a phone can play against the bots.
 */
const lanBridge = process.env.VITE_LAN_BRIDGE;

/** /phone is the touch prototype too: without its last slash it would fall through to the game's own page. */
const phonePage: Plugin = {
  name: 'phone-page',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!/^\/phone(\?|$)/.test(req.url ?? '')) return next();
      res.writeHead(302, { Location: req.url!.replace('/phone', '/phone/') });
      res.end();
    });
  },
};

export default defineConfig({
  clearScreen: false,
  plugins: [phonePage],
  server: {
    port: 5173,
    strictPort: true,
    ...(lanBridge && {
      host: '0.0.0.0',
      proxy: {
        '/engine': {
          target: `ws://127.0.0.1:${lanBridge}`,
          ws: true,
          // only this page's own connections: not some other site open in a browser on the same network
          configure: (proxy) => {
            proxy.on('proxyReqWs', (_out, req, socket) => {
              if (req.headers.origin !== `http://${req.headers.host}`) socket.destroy();
            });
          },
        },
      },
    }),
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
