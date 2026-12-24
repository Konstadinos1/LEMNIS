import { buildApp } from './app.js';

const PORT = Number(process.env.PORT ?? 3000);
const localDemo = process.env.CONDUIT_LOCAL_DEMO === 'true';

const app = await buildApp({ localDemo });
await app.listen({ port: PORT, host: '0.0.0.0' });
app.log.info(`Conduit API gateway listening on :${PORT} (mode=${localDemo ? 'local-demo' : 'production'})`);
