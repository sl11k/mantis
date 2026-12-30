// Local server: Bluetooth only works on https:// or http://localhost.
// Usage: node serve.js   (or double-click MANTIS.bat)
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = Number(process.env.PORT) || 8765;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400); return res.end(); }
  const file = path.resolve(__dirname, '.' + (p === '/' ? '/index.html' : p)), type = TYPES[path.extname(file)];
  if (!type || !file.startsWith(__dirname + path.sep)) { res.writeHead(404); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(PORT, '127.0.0.1', () => console.log('MANTIS: http://localhost:' + PORT));
