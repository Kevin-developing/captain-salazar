const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = 3000;

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url);

  // CORS headers for all responses
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204); res.end(); return;
  }

  // Proxy /api/groq/* → https://api.groq.com/openai/*
  if (parsed.pathname.startsWith('/api/groq/')) {
    const targetPath = parsed.pathname.replace('/api/groq', '/openai');
    let body = '';

    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      const options = {
        hostname: 'api.groq.com',
        path: targetPath,
        method: req.method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': req.headers['authorization'],
        },
      };

      const proxy = https.request(options, (groqRes) => {
        res.writeHead(groqRes.statusCode, {
          'Content-Type': groqRes.headers['content-type'] || 'application/json',
          'Access-Control-Allow-Origin': '*',
        });
        groqRes.pipe(res);
      });

      proxy.on('error', (e) => {
        res.writeHead(502);
        res.end(JSON.stringify({ error: e.message }));
      });

      if (body) proxy.write(body);
      proxy.end();
    });

    return;
  }

  // Serve static files
  let filePath = parsed.pathname === '/' ? '/groq-chat.html' : parsed.pathname;
  filePath = path.join(__dirname, filePath);

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath);
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
    res.writeHead(200, { 'Content-Type': mime[ext] || 'text/plain' });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`\n  GROQ TERMINAL SERVER`);
  console.log(`  ─────────────────────`);
  console.log(`  http://localhost:${PORT}\n`);
});