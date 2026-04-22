/**
 * Updated single-file TRident app (server + frontend)
 *
 * Improvements in this version:
 * - Loads environment from .env (dotenv) — place .env in project root.
 * - Serves static files from ./dist (so you can build Tailwind to ./dist/tailwind.css and the frontend will use it).
 * - Optional CORS support controlled by ENABLE_CORS (dev convenience).
 * - More verbose, safe logging: confirms presence of API keys (doesn't print secrets).
 * - Better proxy error forwarding: when provider returns non-OK, server returns provider body with status.
 * - Frontend embedded in INDEX_HTML now links to /dist/tailwind.css (remove CDN) and shows server error banners in the UI.
 *
 * Usage:
 * 1) Save as trident.js in project root.
 * 2) Create .env in the same folder (examples below).
 * 3) Install deps:
 *      npm install express node-fetch dotenv cors
 * 4) (Optional) Build Tailwind into ./dist/tailwind.css (see earlier Tailwind instructions).
 * 5) Run:
 *      node trident.js
 * 6) Open http://localhost:3000
 *
 * .env example (OpenAI):
 * PROVIDER=OPENAI
 * OPENAI_API_KEY=sk-REPLACE_WITH_YOUR_KEY
 * PORT=3000
 * ENABLE_CORS=true
 *
 * .env example (Groq):
 * PROVIDER=GROQ
 * GROQ_API_KEY=gsk-REPLACE_WITH_YOUR_KEY
 * PORT=3000
 * ENABLE_CORS=true
 */

const express = require('express');
const fetch = require('node-fetch');
const dotenv = require('dotenv');
const path = require('path');
const fs = require('fs');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const PROVIDER = (process.env.PROVIDER || 'OPENAI').toUpperCase();
const ENABLE_CORS = (process.env.ENABLE_CORS || 'false').toLowerCase() === 'true';

if (ENABLE_CORS) {
  // Enable CORS for development convenience (consider restricting origin in production)
  const cors = require('cors');
  app.use(cors());
}

app.use(express.json({ limit: '2mb' }));

// Serve compiled Tailwind or other static assets from ./dist (if present)
const distPath = path.join(__dirname, 'dist');
if (fs.existsSync(distPath)) {
  app.use('/dist', express.static(distPath, { index: false }));
  console.log('Serving static files from ./dist');
} else {
  console.log('No ./dist folder found. If you compiled Tailwind, place files in ./dist (e.g., ./dist/tailwind.css).');
}

// Basic health check
app.get('/health', (req, res) => {
  res.json({ ok: true, provider: PROVIDER });
});

// Proxy endpoint for chat
app.post('/api/chat', async (req, res) => {
  try {
    const payload = req.body || {};
    if (!payload.messages) return res.status(400).json({ error: 'messages required' });

    // Validate provider keys presence
    if (PROVIDER === 'GROQ' && !process.env.GROQ_API_KEY) {
      return res.status(500).json({ error: 'GROQ_API_KEY missing on server' });
    }
    if (PROVIDER === 'OPENAI' && !process.env.OPENAI_API_KEY) {
      return res.status(500).json({ error: 'OPENAI_API_KEY missing on server' });
    }

    // Build provider request
    let url;
    let headers = { 'Content-Type': 'application/json' };
    let bodyObj = {};
    if (PROVIDER === 'GROQ') {
      url = 'https://api.groq.com/openai/v1/chat/completions';
      headers['Authorization'] = `Bearer ${process.env.GROQ_API_KEY}`;
      bodyObj = {
        model: payload.model || 'llama-3.3-70b-versatile',
        messages: payload.messages,
        temperature: payload.temperature ?? 0.7,
        max_tokens: payload.max_tokens ?? 800
      };
    } else {
      url = 'https://api.openai.com/v1/chat/completions';
      headers['Authorization'] = `Bearer ${process.env.OPENAI_API_KEY}`;
      bodyObj = {
        model: payload.model || 'gpt-4o-mini',
        messages: payload.messages,
        temperature: payload.temperature ?? 0.7,
        max_tokens: payload.max_tokens ?? 800
      };
    }

    // Log safe info for debugging
    console.log(`[proxy] Provider=${PROVIDER} messages=${Array.isArray(payload.messages) ? payload.messages.length : 0} model=${bodyObj.model}`);

    const apiResp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj)
    });

    const respText = await apiResp.text();

    // If provider returned non-OK, forward status and body (helps client display useful error)
    if (!apiResp.ok) {
      console.error(`[proxy] Provider responded ${apiResp.status}: ${respText}`);
      res.status(apiResp.status).set('Content-Type', apiResp.headers.get('content-type') || 'application/json').send(respText);
      return;
    }

    // Otherwise forward provider's successful response
    res.status(apiResp.status).set('Content-Type', apiResp.headers.get('content-type') || 'application/json').send(respText);
  } catch (err) {
    console.error('Proxy error:', err);
    res.status(500).json({ error: 'proxy_error', message: String(err) });
  }
});

// Serve single-page frontend
app.get('/', (req, res) => {
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send(INDEX_HTML);
});

// Print presence of keys (safe: no secrets in logs)
console.log('TRident starting with settings:');
console.log('  PROVIDER=', PROVIDER);
console.log('  OPENAI_API_KEY present?', !!process.env.OPENAI_API_KEY);
console.log('  GROQ_API_KEY present?', !!process.env.GROQ_API_KEY);
console.log('  ENABLE_CORS=', ENABLE_CORS);
console.log('  PORT=', PORT);

// Start server
app.listen(PORT, () => {
  console.log(`TRident running at http://localhost:${PORT} (provider=${PROVIDER})`);
});

/* =========================================================================================
   FRONTEND HTML (embedded)
   - Updated to prefer compiled CSS at /dist/tailwind.css (so remove tailwind CDN when using compiled CSS).
   - Adds a visible server status banner and improved error display.
   ========================================================================================= */
const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>TRident | Neural Timeline</title>
  <link href="/dist/tailwind.css" rel="stylesheet" onerror="this.onerror=null;console.warn('Compiled Tailwind not found at /dist/tailwind.css — falling back to inline styles');">
  <style>
    /* Minimal fallback styles if no compiled Tailwind is available */
    :root { --primary: #3b82f6; --bg-dark: #070b14; }
    html,body { height:100%; }
    body { font-family:Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial; background:var(--bg-dark); color:#f1f5f9; display:flex; margin:0; overflow:hidden; height:100vh; }
    .sidebar { width:300px; background:#0f172a; border-right:1px solid rgba(255,255,255,0.04); display:flex; flex-direction:column; padding:1.25rem; gap:1rem; }
    .branch-item { padding:8px; border-radius:8px; background:#0b1220; border:1px solid transparent; cursor:pointer; font-size:13px; display:flex; align-items:center; justify-content:space-between; gap:8px; }
    .branch-item:hover { border-color: var(--primary); transform: translateY(-1px); }
    .branch-active { border-color: var(--primary); background: rgba(59,130,246,0.06); }
    .branch-controls { display:flex; gap:6px; font-size:11px; color:#94a3b8; }
    .branch-controls button { background:transparent; border:0; color:inherit; cursor:pointer; padding:3px 6px; border-radius:6px; }
    .branch-controls button:hover { color:var(--primary); background:rgba(255,255,255,0.02); }
    .app-main { flex-grow:1; display:flex; flex-direction:column; position:relative; min-height:0; }
    header { padding:1.25rem; border-bottom:1px solid rgba(255,255,255,0.03); display:flex; justify-content:space-between; align-items:center; }
    #serverBanner { display:none; padding:0.5rem 1rem; background:#b91c1c; color:white; text-align:center; }
    #chatHistory { flex-grow:1; padding:1.5rem; overflow:auto; display:flex; flex-direction:column; gap:1rem; scroll-behavior:smooth; min-height:0; }
    .bubble-wrapper { display:flex; flex-direction:column; gap:6px; max-width:80%; }
    .bubble { padding:1rem 1.25rem; border-radius:12px; font-size:0.95rem; line-height:1.5; position:relative; word-break:break-word; white-space:pre-wrap; }
    .user { background:#2563eb; color:white; align-self:flex-end; border-bottom-right-radius:6px; }
    .ai { background:#0f1724; color:#e6eef8; align-self:flex-start; border:1px solid rgba(255,255,255,0.03); border-bottom-left-radius:6px; }
    .branch-btn { font-size:11px; color:#94a3b8; cursor:pointer; text-transform:uppercase; letter-spacing:0.6px; margin-top:2px; align-self:flex-start; }
    .branch-btn:hover { color:var(--primary); }
    .input-area { background:#0b1220; margin:1rem; padding:0.6rem 0.85rem; border-radius:12px; border:1px solid #16202b; display:flex; align-items:center; gap:0.75rem; }
    textarea { background:transparent; width:100%; border:none; outline:none; color:#e6eef8; resize:none; font-size:0.95rem; font-family:inherit; line-height:1.4; padding:0.2rem 0.4rem; }
    button.send { background:var(--primary); color:white; padding:0.5rem 0.9rem; border-radius:8px; font-weight:600; border:none; cursor:pointer; }
    .small { font-size:11px; color:#94a3b8; }
    .sr-only { position:absolute; left:-9999px; top:auto; width:1px; height:1px; overflow:hidden; }
  </style>
</head>
<body>
  <aside class="sidebar" aria-label="Neural Timeline Sidebar">
    <div>
      <h2 class="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Neural Timeline</h2>
      <div class="small">Manage alternate realities — rename, delete, and merge branches</div>
    </div>

    <div id="branchList" class="flex flex-col gap-2 overflow-y-auto" role="list"></div>

    <div style="margin-top:8px; display:flex; gap:8px;">
      <button id="newBranchBtn" class="send" style="flex:1">New Branch</button>
      <button id="exportBtn" class="send" style="flex-basis:40%">Export</button>
    </div>

    <div class="mt-auto text-[9px] text-gray-500">© 2026 PRADIP PATIL</div>
  </aside>

  <main class="app-main" role="main">
    <div id="serverBanner" role="status"></div>
    <header>
      <h1 class="text-xl font-bold text-blue-400" style="font-family:'Space Mono'">TRident // Explorer</h1>
      <div class="text-sm text-gray-400">Branching Chat — Fork realities from any message</div>
    </header>

    <div id="chatHistory" aria-live="polite"></div>

    <div class="input-area" role="region" aria-label="Message composer">
      <label for="promptInput" class="sr-only">Command current reality</label>
      <textarea id="promptInput" placeholder="Command current reality... (Shift+Enter newline, Enter send)" rows="1" autocomplete="off"></textarea>
      <button id="sendBtn" class="send" aria-label="Send message">Send</button>
    </div>
  </main>

  <script>
    // LocalStorage keys
    const STORAGE_KEY = 'trident_branches_v1';
    const STORAGE_ACTIVE = 'trident_active_v1';

    // State
    let branches = [];
    let activeBranchId = null;

    // DOM
    const branchList = document.getElementById('branchList');
    const chatHistory = document.getElementById('chatHistory');
    const promptInput = document.getElementById('promptInput');
    const sendBtn = document.getElementById('sendBtn');
    const newBranchBtn = document.getElementById('newBranchBtn');
    const exportBtn = document.getElementById('exportBtn');
    const serverBanner = document.getElementById('serverBanner');

    // Helpers for persistence
    function saveState() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(branches));
        localStorage.setItem(STORAGE_ACTIVE, String(activeBranchId));
      } catch (err) {
        console.error('Failed to save state', err);
      }
    }
    function loadState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const rawActive = localStorage.getItem(STORAGE_ACTIVE);
        if (raw) {
          branches = JSON.parse(raw);
          activeBranchId = rawActive !== null ? Number(rawActive) : (branches[0] && branches[0].id);
        } else {
          seedConversation();
        }
      } catch (err) {
        console.error("Failed to load state", err);
        seedConversation();
      }
    }

    // Initialize default seed
    function seedConversation() {
      branches = [
        { id: 0, name: "Main Reality (Default)", history: [
          { role: 'system', content: 'You are Trident. Developed by Pradip Patil.' },
          { role: 'user', content: 'Hello TRident — give me a short mission statement.' }
        ], createdAt: Date.now() }
      ];
      activeBranchId = 0;
      saveState();
    }

    function getActiveBranch() {
      return branches.find(b => b.id === activeBranchId);
    }

    // UI: render branch list and chat
    function renderBranches() {
      branchList.innerHTML = '';
      branches.forEach(b => {
        const div = document.createElement('div');
        div.className = 'branch-item' + (b.id === activeBranchId ? ' branch-active' : '');
        div.tabIndex = 0;

        const left = document.createElement('div');
        left.textContent = b.name;
        left.style.flex = '1';
        left.title = b.name;
        left.onclick = () => { activeBranchId = b.id; renderAll(); };
        left.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); left.click(); } };

        const controls = document.createElement('div');
        controls.className = 'branch-controls';

        // Rename
        const renameBtn = document.createElement('button');
        renameBtn.innerText = 'Rename';
        renameBtn.title = 'Rename branch';
        renameBtn.onclick = (ev) => { ev.stopPropagation(); renameBranch(b.id); };

        // Merge into active (if not active)
        const mergeBtn = document.createElement('button');
        mergeBtn.innerText = 'Merge';
        mergeBtn.title = 'Merge this branch into the active branch';
        mergeBtn.onclick = (ev) => { ev.stopPropagation(); mergeIntoActive(b.id); };

        // Delete
        const delBtn = document.createElement('button');
        delBtn.innerText = 'Delete';
        delBtn.title = 'Delete branch';
        delBtn.onclick = (ev) => { ev.stopPropagation(); deleteBranch(b.id); };

        controls.appendChild(renameBtn);
        if (b.id !== activeBranchId) controls.appendChild(mergeBtn);
        controls.appendChild(delBtn);

        div.appendChild(left);
        div.appendChild(controls);
        branchList.appendChild(div);
      });
    }

    function renderChat() {
      chatHistory.innerHTML = '';
      const active = getActiveBranch();
      if (!active) return;
      active.history.forEach((m, idx) => {
        const wrapper = document.createElement('div');
        wrapper.className = 'bubble-wrapper ' + (m.role === 'user' ? 'items-end' : 'items-start');

        const bubble = document.createElement('div');
        bubble.className = 'bubble ' + (m.role === 'user' ? 'user' : 'ai');
        bubble.textContent = m.content;
        wrapper.appendChild(bubble);

        const bBtn = document.createElement('div');
        bBtn.className = 'branch-btn';
        bBtn.textContent = '◈ Branch Reality';
        bBtn.title = 'Fork a new branch starting from this message';
        bBtn.onclick = () => createBranchFrom(idx);
        wrapper.appendChild(bBtn);

        chatHistory.appendChild(wrapper);
      });
      chatHistory.scrollTop = chatHistory.scrollHeight;
    }

    function renderAll() {
      renderBranches();
      renderChat();
      saveState();
    }

    // Branch operations
    function nextId() {
      return branches.length ? Math.max(...branches.map(b => b.id)) + 1 : 0;
    }

    function createBranchFrom(index) {
      const active = getActiveBranch();
      const snapshot = active.history.slice(0, index + 1).map(m => ({ ...m }));
      const preview = snapshot.length ? snapshot[snapshot.length - 1].content : '';
      const name = \`What if: "\${(preview || '').slice(0, 20).replace(/\\n/g, ' ')}\${(preview || '').length > 20 ? '…' : ''}"\`;
      const id = nextId();
      const newBranch = { id, name, history: snapshot, createdAt: Date.now() };
      branches.push(newBranch);
      activeBranchId = id;
      renderAll();
      showBanner('', false); // clear banner on branch switch
    }

    function newEmptyBranch() {
      const id = nextId();
      const name = 'New Branch';
      const system = { role: 'system', content: 'You are Trident. Developed by Pradip Patil.' };
      const newBranch = { id, name, history: [system], createdAt: Date.now() };
      branches.push(newBranch);
      activeBranchId = id;
      renderAll();
    }

    function renameBranch(id) {
      const b = branches.find(x => x.id === id);
      if (!b) return;
      const newName = prompt("Rename branch", b.name);
      if (newName && newName.trim()) {
        b.name = newName.trim();
        renderAll();
      }
    }

    function deleteBranch(id) {
      if (!confirm("Delete this branch? This action cannot be undone.")) return;
      if (branches.length === 1) {
        alert("Cannot delete the last branch.");
        return;
      }
      const idx = branches.findIndex(x => x.id === id);
      if (idx === -1) return;
      branches.splice(idx, 1);
      if (activeBranchId === id) {
        activeBranchId = branches[0].id;
      }
      renderAll();
    }

    function mergeIntoActive(sourceId) {
      if (sourceId === activeBranchId) { alert("Cannot merge a branch into itself."); return; }
      const src = branches.find(b => b.id === sourceId);
      const dest = getActiveBranch();
      if (!src || !dest) return;
      if (!confirm(\`Merge branch "\${src.name}" into "\${dest.name}"? This will append all messages from the source.\`)) return;

      const srcClone = src.history.map(m => ({ ...m }));
      if (srcClone.length > 0 && srcClone[0].role === 'system' && dest.history.length > 0 && dest.history[0].role === 'system' && srcClone[0].content === dest.history[0].content) {
        srcClone.shift();
      }
      dest.history = dest.history.concat(srcClone);
      renderAll();
      alert(\`Merged "\${src.name}" into "\${dest.name}".\`);
    }

    // Messaging
    function addLocalMessage(role, text) {
      const active = getActiveBranch();
      active.history.push({ role, content: text });
      renderAll();
    }

    function showBanner(text, isError = true) {
      if (!text) {
        serverBanner.style.display = 'none';
        serverBanner.textContent = '';
        return;
      }
      serverBanner.style.display = 'block';
      serverBanner.style.background = isError ? '#b91c1c' : '#047857';
      serverBanner.textContent = text;
    }

    async function sendMessage() {
      const text = promptInput.value.trim();
      if (!text) return;
      promptInput.value = '';
      autosizeTextarea();
      addLocalMessage('user', text);

      // Build provider messages from branch
      const messages = getActiveBranch().history.map(m => {
        return { role: m.role === 'ai' ? 'assistant' : m.role, content: m.content };
      });

      // Show thinking placeholder
      addLocalMessage('assistant', 'Thinking...');

      try {
        const resp = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages })
        });

        const textResp = await resp.text();

        if (!resp.ok) {
          // Show provider/server error in UI banner and in chat
          console.error('Server returned', resp.status, textResp);
          const active = getActiveBranch();
          if (active.history[active.history.length - 1] && active.history[active.history.length - 1].content === 'Thinking...') {
            active.history.pop();
          }
          addLocalMessage('assistant', \`Error: Server returned \${resp.status}. See console for details.\`);
          showBanner(\`Server error \${resp.status}: \${textResp}\`, true);
          return;
        }

        // Try to parse JSON; if it's not JSON, use raw text
        let data;
        try {
          data = JSON.parse(textResp);
        } catch (err) {
          data = textResp;
        }

        let aiText = '';
        if (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) {
          aiText = data.choices[0].message.content;
        } else if (data && data.content) {
          aiText = data.content;
        } else if (typeof data === 'string') {
          aiText = data;
        } else {
          aiText = JSON.stringify(data);
        }

        const active = getActiveBranch();
        if (active.history[active.history.length - 1] && active.history[active.history.length - 1].content === 'Thinking...') {
          active.history.pop();
        }
        addLocalMessage('assistant', aiText);
        showBanner('', false); // clear any previous banner
      } catch (err) {
        console.error('Network/fetch error', err);
        const active = getActiveBranch();
        if (active && active.history[active.history.length - 1] && active.history[active.history.length - 1].content === 'Thinking...') {
          active.history.pop();
        }
        addLocalMessage('assistant', 'Network error: ' + err.message + '. Is the server running?');
        showBanner('Network error: Unable to reach /api/chat. Is the server running? (See console)', true);
      }
    }

    // Utility: autosize textarea
    function autosizeTextarea() {
      promptInput.style.height = 'auto';
      const h = Math.min(promptInput.scrollHeight, 240);
      promptInput.style.height = h + 'px';
    }
    promptInput.addEventListener('input', autosizeTextarea);
    promptInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    });
    sendBtn.addEventListener('click', sendMessage);
    newBranchBtn.addEventListener('click', newEmptyBranch);
    exportBtn.addEventListener('click', () => {
      const payload = { branches, activeBranchId, exportedAt: Date.now() };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = \`trident_export_\${Date.now()}.json\`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Save any changes to branches after each render
    const originalRenderAll = renderAll;
    renderAll = function() { originalRenderAll(); saveState(); };

    // Load state and render
    loadState();
    renderAll();

    // Quick connectivity check to server /health to update banner on load
    (async function checkServer() {
      try {
        const r = await fetch('/health');
        if (!r.ok) {
          const text = await r.text();
          showBanner('Server responded with error: ' + r.status + ' — ' + text, true);
        } else {
          showBanner('', false);
        }
      } catch (err) {
        showBanner('Server offline or unreachable. Run the Node server (see project README).', true);
      }
    })();

    // Expose debug
    window.TRIDENT = { branches, getActiveBranch: () => branches.find(b => b.id === activeBranchId), saveState, loadState };
  </script>
</body>
</html>`;