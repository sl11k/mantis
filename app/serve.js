// MANTIS dashboard - local web server.
// Web Bluetooth and Web Serial only work on https:// or http://localhost,
// not on pages opened straight from disk, so the dashboard is served here.
// Usage: node serve.js   (or double-click MANTIS.bat)
const http = require('http');
const fs = require('fs');
const path = require('path');
const {createAnalyzer} = require('../server/ai.cjs');

const PORT = Number(process.env.PORT) || 8765;
const ROOT = __dirname;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

function createServer(options = {}) {
 const analyzer = options.analyzer || createAnalyzer(options);
 return http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const json = (code, value) => { res.writeHead(code, {'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value)); };
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { return json(400,{error:'invalid_url'}); }
  if (p.startsWith('/api/')) {
    // Local-only host/origin checks also prevent DNS rebinding and cross-site POSTs.
    try {
      const host = new URL('http://' + req.headers.host);
      if (!['localhost','127.0.0.1','[::1]'].includes(host.hostname)) return json(403,{error:'forbidden_origin'});
      if (req.headers.origin && new URL(req.headers.origin).host !== host.host) return json(403,{error:'forbidden_origin'});
    } catch { return json(403,{error:'forbidden_origin'}); }
    if (p === '/api/ai/status' && req.method === 'GET') return json(200,analyzer.status());
    if (p !== '/api/ai/diagnose') return json(404,{error:'not_found'});
    if (req.method !== 'POST') return json(405,{error:'method_not_allowed'});
    if (!(req.headers['content-type'] || '').startsWith('application/json')) return json(415,{error:'json_required'});
    try {
      const chunks = []; let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32768) return json(413,{error:'input_too_large'});
        chunks.push(chunk);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(400,{error:'invalid_json'}); }
      return json(200,await analyzer.analyze(input));
    } catch (e) { return json(e.status || 500,{error:e.code || 'ai_unavailable'}); }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(405,{error:'method_not_allowed'});
  if (p.split('/').some(part => part.startsWith('.')) || p === '/serve.js') return json(404,{error:'not_found'});
  if (p === '/') p = '/index.html';
  const file = path.resolve(ROOT, '.' + p);
  if (!file.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
 });
}
if (require.main === module) createServer().listen(PORT, '127.0.0.1', () => {
 console.log('MANTIS dashboard: http://localhost:' + PORT + '  (Ctrl+C to stop)');
});
module.exports = {createServer};
