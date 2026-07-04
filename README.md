
# 🤖 Captain Salazar — GROQ AI Chat Terminal

A self-hosted AI chat interface powered by [Groq](https://groq.com) — Discord/Telegram-style UI with hacker personas, real-time streaming, markdown rendering, and syntax-highlighted code blocks. No cloud, no subscriptions. Runs entirely on your machine.

![UI Preview](https://img.shields.io/badge/UI-Discord%20Style-5865F2?style=flat-square) ![Groq](https://img.shields.io/badge/LLM-Groq-F55036?style=flat-square) ![Node](https://img.shields.io/badge/Server-Node.js-339933?style=flat-square) ![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

<img width="1920" height="1007" alt="Screenshot (555)" src="https://github.com/user-attachments/assets/702664c0-b016-4e2d-a0ab-bcb02581b5b5" />
<img width="1920" height="1042" alt="Screenshot (554)" src="https://github.com/user-attachments/assets/2082ff82-9828-4547-923a-aea5e5766242" />
<img width="1920" height="1035" alt="Screenshot (553)" src="https://github.com/user-attachments/assets/42cb6c56-c3f3-4413-9d7c-d8804c21d84d" />


---

## ✨ Features

- **Real chat bubbles** — your messages right, AI messages left with avatars
- **Live streaming** — responses stream token by token with a live cursor
- **Full markdown rendering** — tables, bold, headers, blockquotes, lists
- **Syntax-highlighted code blocks** — every language, with a one-click Copy button
- **5 built-in AI personas** — switch instantly from the sidebar
- **Custom system prompt editor** — reprogram the AI on the fly
- **Auto model fallback** — if one Groq model is rate-limited, silently switches to the next
- **Session export** — download full chat history as `.txt`
- **Token & message counter** — live stats in the sidebar
- **Zero npm dependencies** — pure Node.js built-ins for the proxy server

---

## 🧠 Personas

| Persona | Specialty |
|---|---|
| 💀 Hacker AI | Exploits, CVEs, OSINT, bug bounty, recon |
| ⚡ Code Expert | React, Node.js, Python, TypeScript, system design |
| 🔐 Pentester | Burp Suite, SQLmap, attack chains, PoC scripts |
| 📊 Data Analyst | pandas, SQL, ML pipelines, visualizations |
| 🤖 J.A.R.V.I.S | Personal AI butler (Tony Stark style) |
| ✏️ Custom | Write your own system prompt |

---

## 🚀 Setup

### 1. Clone the repo

```bash
git clone https://github.com/Kevin-developing/captain-salazar.git
cd captain-salazar
```

### 2. Get a Groq API key

Sign up at [console.groq.com](https://console.groq.com/keys) — it's free.

### 3. Start the server

```bash
node server.js
```

### 4. Open in browser

```
http://localhost:3000
```

Paste your Groq API key in the input bar and click **Connect**. That's it.

---

## 📁 Project Structure

```
captain-salazar/
├── groq-chat.html   # Full frontend — chat UI, markdown, personas
└── server.js        # Lightweight Node.js proxy (no npm needed)
```

---

## 🔄 Model Fallback Chain

If a model is unavailable or rate-limited, the system automatically tries the next one:

```
llama-3.3-70b-versatile → llama-3.1-8b-instant → mixtral-8x7b-32768 → gemma2-9b-it
```

---

## ⌨️ Keyboard Shortcuts

| Key | Action |
|---|---|
| `Enter` | Send message |
| `Shift + Enter` | New line |

---

## 🛡️ Privacy

- Your API key is saved to **localStorage only** — never sent to any server except Groq
- The Node.js proxy runs entirely on your local machine
- No analytics, no tracking, no third-party services

---

## 🧑‍💻 Built by

**Kewin** (Salinda Ganganath) — Full-stack developer & IT Manager from Sri Lanka  
GitHub: [@Kevin-developing](https://github.com/Kevin-developing) · Portfolio: [salinda.gt.tc](http://salinda.gt.tc)

---

## 📄 License

MIT — do whatever you want with it.
