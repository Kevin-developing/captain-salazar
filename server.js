const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const ENV_FILE = path.join(__dirname, '.env');

// ── Load .env ──
function loadEnv() {
  if (!fs.existsSync(ENV_FILE)) return;
  fs.readFileSync(ENV_FILE, 'utf-8').split('\n').forEach(line => {
    const [k, ...v] = line.trim().split('=');
    if (k && v.length) process.env[k] = v.join('=');
  });
}
loadEnv();

// ── PostgreSQL (optional — graceful fallback if not configured) ──
let pool = null;
try {
  const { Pool } = require('pg');
  pool = new Pool({
    host: process.env.PGHOST || 'localhost',
    port: parseInt(process.env.PGPORT || '5432'),
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || 'kewin@123',
    database: process.env.PGDATABASE || 'captain_salazar',
  });
  pool.connect()
    .then(c => { console.log('  ✅ PostgreSQL connected'); c.release(); })
    .catch(e => { console.warn('  ⚠️  PostgreSQL unavailable:', e.message); pool = null; });
} catch (e) {
  console.warn('  ⚠️  pg module not found — running without DB');
}

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise(resolve => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); }
      catch { resolve({}); }
    });
  });
}

function httpsGet(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 12000, headers: { 'User-Agent': 'CaptainSalazar/2.0', ...opts.headers } }, res => {
      const chunks = [];
      res.on('data', d => chunks.push(d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, `http://localhost:${PORT}`);
  const p = parsed.pathname;

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Filename, X-Conversation-Id');

  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  try {

    // ── GROQ PROXY ──
    if (p.startsWith('/api/groq/')) {
      const targetPath = p.replace('/api/groq', '/openai');
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        const options = {
          hostname: 'api.groq.com',
          path: targetPath,
          method: req.method,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': body.length,
            'Authorization': req.headers['authorization'] || '',
          },
        };
        const proxy = https.request(options, groqRes => {
          res.writeHead(groqRes.statusCode, {
            'Content-Type': groqRes.headers['content-type'] || 'application/json',
            'Access-Control-Allow-Origin': '*',
          });
          groqRes.pipe(res);
        });
        proxy.on('error', e => { try { sendJSON(res, 502, { error: e.message }); } catch {} });
        proxy.write(body);
        proxy.end();
      });
      return;
    }

    // ── SAVE / GET GROQ API KEY ──
    if (p === '/api/settings/apikey' && req.method === 'POST') {
      const { key } = await readBody(req);
      if (!key) return sendJSON(res, 400, { error: 'key required' });
      let env = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf-8') : '';
      env = env.split('\n').filter(l => !l.startsWith('GROQ_API_KEY=')).join('\n').trim();
      fs.writeFileSync(ENV_FILE, (env ? env + '\n' : '') + `GROQ_API_KEY=${key}\n`);
      process.env.GROQ_API_KEY = key;
      return sendJSON(res, 200, { saved: true });
    }

    if (p === '/api/settings/apikey' && req.method === 'GET') {
      loadEnv();
      return sendJSON(res, 200, { key: process.env.GROQ_API_KEY || '', theme: process.env.CS_THEME || 'default' });
    }

    // ── SAVE THEME ──
    if (p === '/api/settings/theme' && req.method === 'POST') {
      const { theme } = await readBody(req);
      if (!theme) return sendJSON(res, 400, { error: 'theme required' });
      let env = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf-8') : '';
      env = env.split('\n').filter(l => !l.startsWith('CS_THEME=')).join('\n').trim();
      fs.writeFileSync(ENV_FILE, (env ? env + '\n' : '') + `CS_THEME=${theme}\n`);
      process.env.CS_THEME = theme;
      return sendJSON(res, 200, { saved: true });
    }

    // ── DB: CONVERSATIONS ──
    if (p === '/api/conversations' && req.method === 'GET') {
      if (!pool) return sendJSON(res, 200, []);
      const { rows } = await pool.query('SELECT * FROM conversations ORDER BY updated_at DESC LIMIT 100');
      return sendJSON(res, 200, rows);
    }

    if (p === '/api/conversations' && req.method === 'POST') {
      if (!pool) return sendJSON(res, 503, { error: 'DB not connected' });
      const { title, persona, system_prompt, model } = await readBody(req);
      const { rows } = await pool.query(
        `INSERT INTO conversations (title, persona, system_prompt, model) VALUES ($1,$2,$3,$4) RETURNING *`,
        [title || 'New Chat', persona || 'hacker', system_prompt || '', model || 'llama-3.3-70b-versatile']
      );
      return sendJSON(res, 201, rows[0]);
    }

    const convMatch = p.match(/^\/api\/conversations\/([a-f0-9-]+)$/);
    if (convMatch && req.method === 'GET') {
      if (!pool) return sendJSON(res, 503, { error: 'DB not connected' });
      const id = convMatch[1];
      const conv = await pool.query('SELECT * FROM conversations WHERE id=$1', [id]);
      const msgs = await pool.query('SELECT * FROM messages WHERE conversation_id=$1 ORDER BY created_at ASC', [id]);
      if (!conv.rows[0]) return sendJSON(res, 404, { error: 'Not found' });
      return sendJSON(res, 200, { ...conv.rows[0], messages: msgs.rows });
    }

    if (convMatch && req.method === 'PUT') {
      if (!pool) return sendJSON(res, 503, { error: 'DB not connected' });
      const id = convMatch[1];
      const body = await readBody(req);
      const fields = [], vals = []; let i = 1;
      for (const k of ['title', 'persona', 'system_prompt', 'model']) {
        if (body[k] !== undefined) { fields.push(`${k}=$${i++}`); vals.push(body[k]); }
      }
      if (!fields.length) return sendJSON(res, 400, { error: 'Nothing to update' });
      vals.push(id);
      const { rows } = await pool.query(
        `UPDATE conversations SET ${fields.join(',')}, updated_at=now() WHERE id=$${i} RETURNING *`, vals
      );
      return sendJSON(res, 200, rows[0] || {});
    }

    if (convMatch && req.method === 'DELETE') {
      if (!pool) return sendJSON(res, 503, { error: 'DB not connected' });
      await pool.query('DELETE FROM conversations WHERE id=$1', [convMatch[1]]);
      return sendJSON(res, 200, { deleted: true });
    }

    const msgMatch = p.match(/^\/api\/conversations\/([a-f0-9-]+)\/messages$/);
    if (msgMatch && req.method === 'POST') {
      if (!pool) return sendJSON(res, 503, { error: 'DB not connected' });
      const { role, content, tokens } = await readBody(req);
      const { rows } = await pool.query(
        `INSERT INTO messages (conversation_id, role, content, tokens) VALUES ($1,$2,$3,$4) RETURNING *`,
        [msgMatch[1], role, content, tokens || 0]
      );
      await pool.query('UPDATE conversations SET updated_at=now() WHERE id=$1', [msgMatch[1]]);
      return sendJSON(res, 201, rows[0]);
    }

    if (p === '/api/search' && req.method === 'GET') {
      if (!pool) return sendJSON(res, 200, []);
      const q = parsed.searchParams.get('q') || '';
      const { rows } = await pool.query(
        `SELECT DISTINCT c.* FROM conversations c LEFT JOIN messages m ON m.conversation_id=c.id
         WHERE m.content ILIKE $1 OR c.title ILIKE $1 ORDER BY c.updated_at DESC LIMIT 50`,
        [`%${q}%`]
      );
      return sendJSON(res, 200, rows);
    }

    // ── FILE UPLOAD ──
    if (p === '/api/upload' && req.method === 'POST') {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', async () => {
        const buffer = Buffer.concat(chunks);
        const filename = decodeURIComponent(req.headers['x-filename'] || `file-${Date.now()}`);
        const conversationId = req.headers['x-conversation-id'] || null;
        const mimeType = req.headers['content-type'] || 'application/octet-stream';
        const uploadDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
        const safeFilename = `${Date.now()}-${filename.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
        fs.writeFileSync(path.join(uploadDir, safeFilename), buffer);
        let extractedText = null;
        if (mimeType.startsWith('text/') || /\.(txt|js|ts|py|json|csv|log|md|html|css|sh|php|java|c|cpp|go|rs)$/i.test(filename)) {
          extractedText = buffer.toString('utf-8').slice(0, 50000);
        }
        if (pool && conversationId) {
          await pool.query(
            `INSERT INTO files (conversation_id, filename, filepath, mime_type, size_bytes, extracted_text) VALUES ($1,$2,$3,$4,$5,$6)`,
            [conversationId, filename, safeFilename, mimeType, buffer.length, extractedText]
          );
        }
        sendJSON(res, 201, { filename, safeFilename, extractedText, size: buffer.length });
      });
      return;
    }

    // ── RECON: DNS ──
    if (p === '/api/recon/dns' && req.method === 'POST') {
      const { target } = await readBody(req);
      const dns = require('dns').promises;
      const hostname = target.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      const safe = fn => fn().catch(() => null);
      const [a, aaaa, mx, txt, ns, cname] = await Promise.all([
        safe(() => dns.resolve4(hostname)),
        safe(() => dns.resolve6(hostname)),
        safe(() => dns.resolveMx(hostname)),
        safe(() => dns.resolveTxt(hostname)),
        safe(() => dns.resolveNs(hostname)),
        safe(() => dns.resolveCname(hostname)),
      ]);
      return sendJSON(res, 200, { hostname, a, aaaa, mx, txt, ns, cname });
    }

    // ── RECON: WHOIS ──
    if (p === '/api/recon/whois' && req.method === 'POST') {
      const { target } = await readBody(req);
      const hostname = target.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      const domain = hostname.split('.').slice(-2).join('.');
      const net = require('net');
      const result = await new Promise(resolve => {
        let data = '';
        const sock = net.createConnection(43, 'whois.iana.org');
        sock.setTimeout(6000);
        sock.on('connect', () => sock.write(domain + '\r\n'));
        sock.on('data', d => data += d.toString());
        sock.on('end', () => resolve(data));
        sock.on('timeout', () => { sock.destroy(); resolve(data || 'Timeout'); });
        sock.on('error', e => resolve(`Error: ${e.message}`));
      });
      return sendJSON(res, 200, { domain, whois: result.slice(0, 3000) });
    }

    // ── RECON: SSL ──
    if (p === '/api/recon/ssl' && req.method === 'POST') {
      const { target } = await readBody(req);
      const hostname = target.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      const tls = require('tls');
      const result = await new Promise(resolve => {
        const sock = tls.connect({ host: hostname, port: 443, servername: hostname }, () => {
          const cert = sock.getPeerCertificate(true);
          const cipher = sock.getCipher();
          sock.destroy();
          const validTo = new Date(cert.valid_to);
          resolve({
            hostname, subject: cert.subject, issuer: cert.issuer,
            validFrom: cert.valid_from, validTo: cert.valid_to,
            serialNumber: cert.serialNumber, fingerprint: cert.fingerprint,
            altNames: cert.subjectaltname, cipher: cipher?.name,
            protocol: sock.getProtocol?.() || 'TLS',
            expired: validTo < new Date(),
            daysLeft: Math.floor((validTo - new Date()) / 86400000),
          });
        });
        sock.setTimeout(8000);
        sock.on('timeout', () => { sock.destroy(); resolve({ error: 'Timeout' }); });
        sock.on('error', e => resolve({ error: e.message }));
      });
      return sendJSON(res, 200, result);
    }

    // ── RECON: HTTP HEADERS ──
    if (p === '/api/recon/headers' && req.method === 'POST') {
      const { target } = await readBody(req);
      const hostname = target.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      const startUrl = target.startsWith('http') ? target : `https://${target}`;
      const chain = [];
      const follow = async (url, depth = 0) => {
        if (depth > 8) return;
        try {
          const mod = url.startsWith('https') ? https : http;
          await new Promise(resolve => {
            mod.get(url, { timeout: 8000, headers: { 'User-Agent': 'Mozilla/5.0' } }, r => {
              chain.push({ url, status: r.statusCode, headers: r.headers });
              r.destroy();
              if ([301,302,303,307,308].includes(r.statusCode) && r.headers.location) {
                const next = r.headers.location.startsWith('http') ? r.headers.location : `https://${hostname}${r.headers.location}`;
                resolve(follow(next, depth + 1));
              } else resolve(null);
            }).on('error', () => resolve(null));
          });
        } catch {}
      };
      await follow(startUrl);
      const secHeaders = ['strict-transport-security','content-security-policy','x-frame-options','x-content-type-options','referrer-policy','permissions-policy','x-xss-protection'];
      const finalHeaders = chain[chain.length - 1]?.headers || {};
      const securityAudit = secHeaders.map(h => ({ header: h, present: !!finalHeaders[h], value: finalHeaders[h] || null }));
      return sendJSON(res, 200, { chain, securityAudit });
    }

    // ── RECON: SUBDOMAINS (crt.sh) ──
    if (p === '/api/recon/subdomains' && req.method === 'POST') {
      const { target } = await readBody(req);
      const hostname = target.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      const domain = hostname.split('.').slice(-2).join('.');
      try {
        const r = await httpsGet(`https://crt.sh/?q=%25.${domain}&output=json`);
        const json = JSON.parse(r.body);
        const subs = [...new Set(
          json.flatMap(e => e.name_value.split('\n'))
            .map(s => s.trim().toLowerCase())
            .filter(s => s.endsWith(`.${domain}`) && !s.includes('*'))
        )].sort();
        return sendJSON(res, 200, { domain, count: subs.length, subdomains: subs });
      } catch (e) {
        return sendJSON(res, 200, { domain, count: 0, subdomains: [], error: e.message });
      }
    }

    // ── RECON: IP GEO ──
    if (p === '/api/recon/ipgeo' && req.method === 'POST') {
      const { target } = await readBody(req);
      const hostname = target.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      let ip = hostname;
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
        try { ip = (await require('dns').promises.resolve4(hostname))[0]; } catch {}
      }
      try {
        const r = await httpsGet(`https://ipapi.co/${ip}/json/`);
        return sendJSON(res, 200, { ip, ...JSON.parse(r.body) });
      } catch (e) {
        return sendJSON(res, 200, { ip, error: e.message });
      }
    }

    // ── RECON: PORT SCAN ──
    if (p === '/api/recon/ports' && req.method === 'POST') {
      const { target, ports } = await readBody(req);
      const hostname = target.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      let ip = hostname;
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
        try { ip = (await require('dns').promises.resolve4(hostname))[0]; } catch {}
      }
      const COMMON_PORTS = ports || [21,22,23,25,53,80,110,143,443,445,993,995,1433,3000,3306,3389,5432,5900,6379,8080,8443,8888,9200,27017];
      const net = require('net');
      const scanPort = (port) => new Promise(resolve => {
        const s = net.createConnection({ host: ip, port, timeout: 1500 });
        s.on('connect', () => { s.destroy(); resolve({ port, open: true }); });
        s.on('timeout', () => { s.destroy(); resolve({ port, open: false }); });
        s.on('error', () => resolve({ port, open: false }));
      });
      const results = await Promise.all(COMMON_PORTS.map(scanPort));
      const open = results.filter(r => r.open);
      const SERVICE_MAP = {21:'FTP',22:'SSH',23:'Telnet',25:'SMTP',53:'DNS',80:'HTTP',110:'POP3',143:'IMAP',443:'HTTPS',445:'SMB',993:'IMAPS',995:'POP3S',1433:'MSSQL',3000:'Dev',3306:'MySQL',3389:'RDP',5432:'PostgreSQL',5900:'VNC',6379:'Redis',8080:'HTTP-Alt',8443:'HTTPS-Alt',8888:'Jupyter',9200:'Elasticsearch',27017:'MongoDB'};
      return sendJSON(res, 200, { hostname, ip, scanned: COMMON_PORTS.length, open: open.map(r => ({ ...r, service: SERVICE_MAP[r.port] || 'Unknown' })) });
    }

    // ── RECON: TECH FINGERPRINT ──
    if (p === '/api/recon/tech' && req.method === 'POST') {
      const { target } = await readBody(req);
      const url = target.startsWith('http') ? target : `https://${target}`;
      const hostname = url.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      let body = '', headers = {};
      try {
        const r = await new Promise((resolve, reject) => {
          const mod = url.startsWith('https') ? https : http;
          mod.get(url, { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } }, res => {
            headers = res.headers;
            const chunks = [];
            res.on('data', d => chunks.push(d));
            res.on('end', () => resolve({ body: Buffer.concat(chunks).toString().slice(0, 30000), headers: res.headers }));
          }).on('error', reject);
        });
        body = r.body; headers = r.headers;
      } catch (e) { return sendJSON(res, 200, { hostname, error: e.message }); }

      const tech = [];
      const h = JSON.stringify(headers).toLowerCase();
      const b = body.toLowerCase();

      // Server / platform
      if (headers['server']) tech.push({ cat: 'Server', name: headers['server'] });
      if (headers['x-powered-by']) tech.push({ cat: 'Runtime', name: headers['x-powered-by'] });
      if (headers['x-generator']) tech.push({ cat: 'CMS', name: headers['x-generator'] });

      // CMS
      if (b.includes('wp-content') || b.includes('wp-includes')) tech.push({ cat: 'CMS', name: 'WordPress' });
      if (b.includes('joomla')) tech.push({ cat: 'CMS', name: 'Joomla' });
      if (b.includes('drupal')) tech.push({ cat: 'CMS', name: 'Drupal' });
      if (b.includes('shopify')) tech.push({ cat: 'Ecommerce', name: 'Shopify' });
      if (b.includes('woocommerce')) tech.push({ cat: 'Ecommerce', name: 'WooCommerce' });
      if (b.includes('magento')) tech.push({ cat: 'Ecommerce', name: 'Magento' });

      // JS Frameworks
      if (b.includes('react') || b.includes('__react')) tech.push({ cat: 'JS Framework', name: 'React' });
      if (b.includes('vue.js') || b.includes('__vue')) tech.push({ cat: 'JS Framework', name: 'Vue.js' });
      if (b.includes('angular')) tech.push({ cat: 'JS Framework', name: 'Angular' });
      if (b.includes('next.js') || b.includes('__next')) tech.push({ cat: 'JS Framework', name: 'Next.js' });
      if (b.includes('nuxt')) tech.push({ cat: 'JS Framework', name: 'Nuxt.js' });
      if (b.includes('jquery')) tech.push({ cat: 'JS Library', name: 'jQuery' });

      // CDN / hosting
      if (h.includes('cloudflare')) tech.push({ cat: 'CDN', name: 'Cloudflare' });
      if (h.includes('amazonaws') || h.includes('cloudfront')) tech.push({ cat: 'CDN', name: 'AWS CloudFront' });
      if (h.includes('vercel')) tech.push({ cat: 'Hosting', name: 'Vercel' });
      if (h.includes('netlify')) tech.push({ cat: 'Hosting', name: 'Netlify' });
      if (h.includes('github')) tech.push({ cat: 'Hosting', name: 'GitHub Pages' });

      // Analytics
      if (b.includes('google-analytics') || b.includes('gtag')) tech.push({ cat: 'Analytics', name: 'Google Analytics' });
      if (b.includes('facebook.net/en_us/fbevents')) tech.push({ cat: 'Analytics', name: 'Facebook Pixel' });
      if (b.includes('hotjar')) tech.push({ cat: 'Analytics', name: 'Hotjar' });

      // Security headers
      const secHeaders = {
        'strict-transport-security': 'HSTS',
        'content-security-policy': 'CSP',
        'x-frame-options': 'X-Frame-Options',
        'x-content-type-options': 'X-Content-Type-Options',
        'referrer-policy': 'Referrer-Policy',
        'permissions-policy': 'Permissions-Policy',
      };

      const metaTags = [...body.matchAll(/<meta[^>]+name=["']?generator["']?[^>]+content=["']([^"']+)["']/gi)].map(m => m[1]);
      metaTags.forEach(t => tech.push({ cat: 'Generator', name: t }));

      return sendJSON(res, 200, { hostname, tech: [...new Map(tech.map(t => [t.name, t])).values()], headers: Object.fromEntries(Object.entries(secHeaders).map(([h, label]) => [label, !!headers[h]])) });
    }

    // ── RECON: CORS CHECK ──
    if (p === '/api/recon/cors' && req.method === 'POST') {
      const { target } = await readBody(req);
      const url = target.startsWith('http') ? target : `https://${target}`;
      const origins = ['https://evil.com', 'null', 'https://attacker.com'];
      const results = await Promise.all(origins.map(origin => new Promise(resolve => {
        const mod = url.startsWith('https') ? https : http;
        const opts = { method: 'OPTIONS', timeout: 6000, headers: { 'Origin': origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization' } };
        const req2 = mod.request(url, opts, r => {
          resolve({ origin, acao: r.headers['access-control-allow-origin'], acac: r.headers['access-control-allow-credentials'], status: r.statusCode });
          r.destroy();
        });
        req2.on('error', () => resolve({ origin, error: true }));
        req2.on('timeout', () => { req2.destroy(); resolve({ origin, error: 'timeout' }); });
        req2.end();
      })));
      const vulnerable = results.filter(r => r.acao === '*' || (r.acao && r.acao !== 'null' && r.acac === 'true'));
      return sendJSON(res, 200, { url, results, vulnerable: vulnerable.length > 0, issues: vulnerable });
    }

    // ── RECON: ROBOTS + SITEMAP ──
    if (p === '/api/recon/crawl' && req.method === 'POST') {
      const { target } = await readBody(req);
      const base = (target.startsWith('http') ? target : `https://${target}`).replace(/\/$/, '');
      const fetch2 = (u) => httpsGet(u).then(r => r.body).catch(() => null);
      const [robots, sitemap] = await Promise.all([fetch2(`${base}/robots.txt`), fetch2(`${base}/sitemap.xml`)]);
      const disallowed = robots ? [...robots.matchAll(/^Disallow:\s*(.+)/gm)].map(m => m[1].trim()) : [];
      const sitemapUrls = sitemap ? [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]).slice(0, 50) : [];
      return sendJSON(res, 200, { robots: robots?.slice(0, 3000) || null, sitemap: sitemap ? { found: true, urls: sitemapUrls } : { found: false }, disallowed });
    }

    // ── AGENT: FULL AUTO RECON ──
    if (p === '/api/recon/agent' && req.method === 'POST') {
      const { target, apiKey } = await readBody(req);
      if (!target) return sendJSON(res, 400, { error: 'target required' });
      // Run all tools in parallel
      const hostname = target.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
      const domain = hostname.split('.').slice(-2).join('.');
      const dns = require('dns').promises;
      const net = require('net');
      const safe = fn => fn().catch(e => ({ error: e.message }));
      const PORTS = [21,22,23,25,53,80,110,143,443,445,993,995,1433,3306,3389,5432,5900,6379,8080,8443,9200,27017];
      const SERVICE_MAP = {21:'FTP',22:'SSH',23:'Telnet',25:'SMTP',53:'DNS',80:'HTTP',110:'POP3',143:'IMAP',443:'HTTPS',445:'SMB',993:'IMAPS',995:'POP3S',1433:'MSSQL',3306:'MySQL',3389:'RDP',5432:'PostgreSQL',5900:'VNC',6379:'Redis',8080:'HTTP-Alt',8443:'HTTPS-Alt',9200:'Elasticsearch',27017:'MongoDB'};
      const scanPort = port => new Promise(resolve => {
        const s = net.createConnection({ host: hostname, port, timeout: 1200 });
        s.on('connect', () => { s.destroy(); resolve({ port, open: true, service: SERVICE_MAP[port] || 'Unknown' }); });
        s.on('timeout', () => { s.destroy(); resolve({ port, open: false }); });
        s.on('error', () => resolve({ port, open: false }));
      });

      const [dnsRes, sslRes, headersRes, subsRes, geoRes, portsRes, techRes, corsRes, crawlRes] = await Promise.all([
        safe(async () => {
          const [a, mx, ns, txt] = await Promise.all([dns.resolve4(hostname).catch(()=>null), dns.resolveMx(hostname).catch(()=>null), dns.resolveNs(hostname).catch(()=>null), dns.resolveTxt(hostname).catch(()=>null)]);
          return { a, mx, ns, txt };
        }),
        safe(() => new Promise(resolve => {
          const tls = require('tls');
          const s = tls.connect({ host: hostname, port: 443, servername: hostname }, () => {
            const c = s.getPeerCertificate(); s.destroy();
            resolve({ issuer: c.issuer?.O, validTo: c.valid_to, daysLeft: Math.floor((new Date(c.valid_to)-new Date())/86400000), expired: new Date(c.valid_to)<new Date() });
          });
          s.setTimeout(6000); s.on('error', e => resolve({ error: e.message })); s.on('timeout', () => { s.destroy(); resolve({ error: 'timeout' }); });
        })),
        safe(async () => { const r = await httpsGet(`https://${hostname}`, {}); const sh = ['strict-transport-security','content-security-policy','x-frame-options','x-content-type-options']; return { status: r.status, secMissing: sh.filter(h => !r.headers[h]) }; }),
        safe(async () => { const r = await httpsGet(`https://crt.sh/?q=%25.${domain}&output=json`); const j = JSON.parse(r.body); return { count: [...new Set(j.flatMap(e=>e.name_value.split('\n')).filter(s=>s.endsWith(`.${domain}`)&&!s.includes('*')))].length }; }),
        safe(async () => { let ip = hostname; try { ip = (await dns.resolve4(hostname))[0]; } catch {} const r = await httpsGet(`https://ipapi.co/${ip}/json/`); const d = JSON.parse(r.body); return { ip, country: d.country_name, org: d.org, asn: d.asn }; }),
        safe(async () => { const res = await Promise.all(PORTS.map(scanPort)); return { open: res.filter(r=>r.open) }; }),
        safe(async () => {
          const r = await httpsGet(`https://${hostname}`, {}); const b = r.body.toLowerCase(); const tech = [];
          if (b.includes('wp-content')) tech.push('WordPress'); if (b.includes('shopify')) tech.push('Shopify');
          if (b.includes('__next')) tech.push('Next.js'); if (b.includes('react')) tech.push('React');
          if (b.includes('jquery')) tech.push('jQuery'); if (JSON.stringify(r.headers).includes('cloudflare')) tech.push('Cloudflare');
          if (r.headers['x-powered-by']) tech.push(r.headers['x-powered-by']); if (r.headers['server']) tech.push(`Server: ${r.headers['server']}`);
          return { detected: [...new Set(tech)] };
        }),
        safe(async () => {
          const origin = 'https://evil.com';
          return new Promise(resolve => {
            const req2 = https.request(`https://${hostname}`, { method:'OPTIONS', timeout:5000, headers:{'Origin':origin,'Access-Control-Request-Method':'GET'}}, r => {
              resolve({ acao: r.headers['access-control-allow-origin'], acac: r.headers['access-control-allow-credentials'] }); r.destroy();
            }); req2.on('error', ()=>resolve({})); req2.on('timeout',()=>{req2.destroy();resolve({});}); req2.end();
          });
        }),
        safe(async () => { const r = await httpsGet(`https://${hostname}/robots.txt`); const d = [...(r.body||'').matchAll(/^Disallow:\s*(.+)/gm)].map(m=>m[1].trim()); return { disallowed: d.slice(0,20), found: r.status === 200 }; }),
      ]);

      const reconData = { target: hostname, domain, dns: dnsRes, ssl: sslRes, headers: headersRes, subdomains: subsRes, geo: geoRes, ports: portsRes, tech: techRes, cors: corsRes, robots: crawlRes };

      // If API key provided, feed to AI for analysis
      if (apiKey) {
        const summary = JSON.stringify(reconData, null, 2);
        const aiRes = await new Promise(resolve => {
          const body = JSON.stringify({
            model: 'llama-3.3-70b-versatile',
            max_tokens: 2048,
            messages: [
              { role: 'system', content: 'You are an elite penetration tester. Analyze recon data and provide a structured security assessment. Identify attack surface, vulnerabilities, misconfigurations, and prioritized recommendations. Be specific and technical.' },
              { role: 'user', content: `Perform a security assessment of this recon data:\n\n${summary}` }
            ]
          });
          const opts = { hostname: 'api.groq.com', path: '/openai/v1/chat/completions', method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}`, 'Content-Length': Buffer.byteLength(body) } };
          const req2 = https.request(opts, r => {
            const chunks = []; r.on('data', d => chunks.push(d));
            r.on('end', () => { try { const d = JSON.parse(Buffer.concat(chunks).toString()); resolve(d.choices?.[0]?.message?.content || 'Analysis failed'); } catch { resolve('Parse error'); } });
          });
          req2.on('error', () => resolve('Request failed')); req2.write(body); req2.end();
        });
        return sendJSON(res, 200, { ...reconData, analysis: aiRes });
      }

      return sendJSON(res, 200, reconData);
    }


    let filePath = p === '/' ? '/groq-chat.html' : p;
    filePath = path.join(__dirname, filePath);
    if (!filePath.startsWith(__dirname)) { res.writeHead(403); res.end(); return; }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
      res.writeHead(200, { 'Content-Type': mime[path.extname(filePath)] || 'text/plain' });
      res.end(data);
    });

  } catch (e) {
    console.error('Server error:', e);
    try { sendJSON(res, 500, { error: e.message }); } catch {}
  }
});

server.listen(PORT, () => {
  console.log(`\n  CAPTAIN SALAZAR v2.0`);
  console.log(`  ─────────────────────`);
  console.log(`  http://localhost:${PORT}`);
  console.log(`  DB: ${pool ? 'PostgreSQL' : 'Not connected'}\n`);
});