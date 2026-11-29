// Local server for testing in Stremio desktop: node dev.js, then add http://127.0.0.1:7777/manifest.json
import http from 'node:http';
import handler from './api/index.js';

http.createServer(handler).listen(7777, '127.0.0.1', () => console.log('http://127.0.0.1:7777/manifest.json'));
