# Captain Salazar v2.0

A self-hosted AI hacker platform powered by Groq — chat, recon workspace, agent mode, themes, and PostgreSQL memory.

 

---

## Features

**Chat**
- 5 AI personas — Hacker AI, Code Expert, Pentester, Data Analyst, Custom
- Custom system prompt editor per session
- Persistent conversation history via PostgreSQL
- Full markdown rendering with syntax-highlighted code blocks and copy button
- File attachment — attach logs, scripts, CSVs as AI context
- Auto model fallback across 4 Groq models
- API key saved permanently to `.env`

**Recon Workspace** (`/recon.html`)
- DNS records, WHOIS, SSL/TLS, HTTP headers + security audit
- Subdomain enumeration via crt.sh certificate transparency
- IP geolocation, TCP port scanner (24 common ports)
- CORS misconfiguration checker
- Technology fingerprinting (CMS, frameworks, CDN, analytics)
- robots.txt / sitemap.xml parser
- **Agent Mode** — runs all 10 tools in parallel + AI security assessment in one shot

**Themes** — Default, Matrix, Kali, Terminal, Midnight, Blood, Ghost  
Live canvas backgrounds: katakana rain, Kali dragon ASCII, star field, scanlines, glitch  
Theme persists across restarts via `.env`

---

## Screenshots

<!-- Add screenshots here -->

---

## Setup

**Requirements:** Node.js 18+, PostgreSQL (optional)

```bash
git clone https://github.com/Kevin-developing/captain-salazar.git
cd captain-salazar
npm install pg
node server.js
```

Open `http://localhost:3000`

**PostgreSQL (optional — enables chat history)**

```bash
# In psql
CREATE DATABASE captain_salazar;
\c captain_salazar

# Run schema
\i schema.sql
```

Update `server.js` with your Postgres password:
```js
password: 'your_password',
```

**Groq API key** — get one free at [console.groq.com/keys](https://console.groq.com/keys)  
Paste it in the app once — saved permanently to `.env`, no need to re-enter.

---

## Project Structure

```
captain-salazar/
├── groq-chat.html   # Chat UI — personas, themes, file upload, history
├── recon.html       # Recon workspace — 10 tools + agent mode + AI analyst
├── server.js        # Node.js server — Groq proxy, DB API, recon routes
├── schema.sql       # PostgreSQL schema
└── package.json
```

---

## Model Fallback Chain

```
llama-3.3-70b-versatile → llama-3.1-8b-instant → mixtral-8x7b-32768 → gemma2-9b-it
```

---

## Recon Tools

| Tool | Method |
|---|---|
| DNS Records | Node `dns` module — A, AAAA, MX, NS, TXT, CNAME |
| WHOIS | TCP socket → whois.iana.org |
| SSL/TLS | Live TLS handshake — cert, expiry, cipher, protocol |
| HTTP Headers | Real HTTP request — redirect chain + security header audit |
| Subdomains | crt.sh certificate transparency passive recon |
| IP Geolocation | ipapi.co — country, ASN, org, lat/lon |
| Port Scanner | TCP connect — 24 common service ports |
| CORS Check | OPTIONS preflight with evil origins |
| Tech Fingerprint | HTML + header parsing — CMS, frameworks, CDN, analytics |
| Robots / Sitemap | Direct fetch of robots.txt and sitemap.xml |

---

## Privacy

- API key stored in `.env` on your machine — never sent anywhere except Groq
- All recon tools run from your Node.js server — no third-party proxies
- Chat history stored in your local PostgreSQL instance
- No analytics, no tracking

---

## Built by

**Kewin** (Salinda Ganganath) — Full-stack developer & security researcher, Sri Lanka  
GitHub: [@Kevin-developing](https://github.com/Kevin-developing) · Alias: Captain Salazar

---

## License

MIT