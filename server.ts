import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import generateHandler from "./api/generate";
import standardsHandler from "./api/standards";
import botHandler from "./api/bot";

const STATIC_EXT_RE = /\.(?:js|mjs|css|map|png|jpg|jpeg|svg|ico|webp|json|webmanifest|woff2?)$/i;

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "6mb" }));

  // API Routes (shared with Vercel Serverless Functions)
  app.post("/api/generate", (req, res) => generateHandler(req, res));
  app.post("/api/standards", (req, res) => standardsHandler(req, res));
  app.get("/api/bot", (req, res) => botHandler(req, res));
  app.post("/api/bot", (req, res) => botHandler(req, res));

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    process.env.DISABLE_HMR = "true";
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa",
    });

    // When HMR/WS is disabled in middleware mode behind a reverse proxy,
    // Vite 6's /@vite/client still attempts a WebSocket connection unless silenced.
    app.get("/@vite/client", async (req, res, next) => {
      try {
        const result = await vite.transformRequest("/@vite/client");
        if (!result) return next();
        const patched = result.code
          .replaceAll("await wsTransport.connect(handlers);", "return;")
          .replaceAll("await wsTransport.disconnect();", "return;")
          .replaceAll("wsTransport.send(data);", "return;");
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        } else if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      }
    }));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      // Never return index.html for missing JS/CSS/asset requests (prevents MIME-type white screen)
      if (req.path.startsWith('/assets/') || STATIC_EXT_RE.test(req.path)) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
