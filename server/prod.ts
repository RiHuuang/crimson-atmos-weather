import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWeatherApiRouter } from './apiRouter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use('/api', createWeatherApiRouter());

const distDir = path.resolve(__dirname, '..', 'dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(`Crimson Atmos running at http://localhost:${port}`);
});
