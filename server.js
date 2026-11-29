// Standalone server for local use and self-hosting: npm start, then open http://127.0.0.1:7777
import http from 'node:http';
import handler from './lib/handler.js';

const port = +process.env.PORT || 7777;
const host = process.env.HOST || '127.0.0.1';
http.createServer(handler).listen(port, host, () => console.log(`http://${host}:${port}/manifest.json`));
