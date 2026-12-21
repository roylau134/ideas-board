import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IDEAS_PATH = path.resolve(process.cwd(), 'IDEAS.md');
const PORT = Number(process.env.PORT) || 4173;

const SECTIONS = ['Pending', 'In Progress', 'Done'];

function parseIdeas(markdown) {
  const board = { Pending: [], 'In Progress': [], Done: [] };
  let current = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    const headingMatch = line.match(/^##\s+(Pending|In Progress|Done)\s*$/);
    if (headingMatch) {
      current = headingMatch[1];
      continue;
    }
    if (!current) continue;

    const itemMatch = line.match(/^-\s+\[([ xX])\]\s+(.+)$/);
    if (itemMatch) {
      board[current].push({
        done: itemMatch[1].toLowerCase() === 'x',
        text: itemMatch[2].trim(),
      });
    }
  }
  return board;
}

function serializeIdeas(board) {
  const lines = [
    '# Ideas & Improvements',
    '',
    'Add any ideas, issues, or thoughts under **Pending** using `- [ ] ...`.',
    'An automated agent will pick them up, implement them on a new branch, and open a PR.',
    '',
  ];

  for (const section of SECTIONS) {
    lines.push(`## ${section}`, '');
    for (const item of board[section] || []) {
      const check = section === 'Done' || item.done ? 'x' : ' ';
      lines.push(`- [${check}] ${item.text}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

function readBoard() {
  if (!fs.existsSync(IDEAS_PATH)) {
    const empty = { Pending: [], 'In Progress': [], Done: [] };
    fs.writeFileSync(IDEAS_PATH, serializeIdeas(empty), 'utf8');
    return empty;
  }
  return parseIdeas(fs.readFileSync(IDEAS_PATH, 'utf8'));
}

function writeBoard(board) {
  fs.writeFileSync(IDEAS_PATH, serializeIdeas(board), 'utf8');
}

const HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>IDEAS.md — Kanban Board</title>
  <style>
    :root {
      --bg: #0f172a;
      --surface: #1e293b;
      --card: #334155;
      --card-hover: #3f4e63;
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --pending: #f59e0b;
      --progress: #3b82f6;
      --done: #10b981;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
    }
    header {
      padding: 16px 24px;
      border-bottom: 1px solid #334155;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    h1 { margin: 0; font-size: 1.25rem; font-weight: 600; }
    .subtitle { color: var(--muted); font-size: 0.85rem; }
    .add-form {
      display: flex;
      gap: 8px;
      padding: 16px 24px 0;
    }
    .add-form input {
      flex: 1;
      padding: 10px 14px;
      border-radius: 8px;
      border: 1px solid #334155;
      background: var(--surface);
      color: var(--text);
      font-size: 0.95rem;
    }
    .add-form input:focus { outline: 2px solid var(--accent); border-color: transparent; }
    button {
      cursor: pointer;
      border: none;
      border-radius: 8px;
      padding: 8px 14px;
      font-size: 0.85rem;
      font-weight: 500;
      background: var(--accent);
      color: #0f172a;
    }
    button.secondary {
      background: var(--surface);
      color: var(--text);
      border: 1px solid #475569;
    }
    button.icon-btn {
      padding: 4px 8px;
      font-size: 0.75rem;
      background: rgba(255,255,255,0.08);
      color: var(--text);
    }
    button.icon-btn:hover { background: rgba(255,255,255,0.18); }
    button.danger:hover { background: var(--danger); color: white; }
    main {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 16px;
      padding: 20px 24px 32px;
      flex: 1;
    }
    .column {
      background: var(--surface);
      border-radius: 12px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-height: 300px;
    }
    .column.drag-over { outline: 2px dashed var(--accent); }
    .col-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-weight: 600;
      font-size: 0.95rem;
      padding-bottom: 6px;
      border-bottom: 2px solid #334155;
    }
    .badge {
      font-size: 0.75rem;
      padding: 2px 8px;
      border-radius: 999px;
      background: #0f172a;
      color: var(--muted);
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; margin-right: 8px; }
    .Pending .dot { background: var(--pending); }
    .In\\ Progress .dot { background: var(--progress); }
    .Done .dot { background: var(--done); }
    .card {
      background: var(--card);
      border-radius: 8px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      cursor: grab;
      transition: background 0.15s;
    }
    .card:hover { background: var(--card-hover); }
    .card-text { font-size: 0.92rem; line-height: 1.4; word-break: break-word; }
    .Done .card-text { text-decoration: line-through; color: var(--muted); }
    .card-actions { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>IDEAS.md Board</h1>
      <div class="subtitle">Local Kanban synced with <code>IDEAS.md</code></div>
    </div>
    <button class="secondary" onclick="loadBoard()">Refresh</button>
  </header>

  <form class="add-form" onsubmit="addIdea(event)">
    <input id="newIdea" type="text" placeholder="Add a new idea, issue, or improvement..." required />
    <button type="submit">Add to Pending</button>
  </form>

  <main id="board"></main>

  <script>
    const SECTIONS = ['Pending', 'In Progress', 'Done'];
    let state = { Pending: [], 'In Progress': [], Done: [] };
    let dragInfo = null;

    async function loadBoard() {
      const res = await fetch('/api/board');
      state = await res.json();
      render();
    }

    async function saveBoard() {
      await fetch('/api/board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
      render();
    }

    async function addIdea(e) {
      e.preventDefault();
      const input = document.getElementById('newIdea');
      const text = input.value.trim();
      if (!text) return;
      state.Pending.push({ done: false, text });
      input.value = '';
      await saveBoard();
    }

    async function moveCard(from, index, to) {
      const [item] = state[from].splice(index, 1);
      item.done = to === 'Done';
      state[to].push(item);
      await saveBoard();
    }

    async function deleteCard(section, index) {
      state[section].splice(index, 1);
      await saveBoard();
    }

    function render() {
      const root = document.getElementById('board');
      root.innerHTML = '';

      for (const section of SECTIONS) {
        const col = document.createElement('section');
        col.className = 'column ' + section;
        col.ondragover = (e) => { e.preventDefault(); col.classList.add('drag-over'); };
        col.ondragleave = () => col.classList.remove('drag-over');
        col.ondrop = (e) => {
          e.preventDefault();
          col.classList.remove('drag-over');
          if (dragInfo && dragInfo.section !== section) {
            moveCard(dragInfo.section, dragInfo.index, section);
          }
          dragInfo = null;
        };

        const header = document.createElement('div');
        header.className = 'col-header';
        header.innerHTML = '<span><span class="dot"></span>' + section + '</span><span class="badge">' + state[section].length + '</span>';
        col.appendChild(header);

        state[section].forEach((item, idx) => {
          const card = document.createElement('div');
          card.className = 'card';
          card.draggable = true;
          card.ondragstart = () => { dragInfo = { section, index: idx }; };

          const text = document.createElement('div');
          text.className = 'card-text';
          text.textContent = item.text;
          card.appendChild(text);

          const actions = document.createElement('div');
          actions.className = 'card-actions';

          for (const target of SECTIONS) {
            if (target === section) continue;
            const btn = document.createElement('button');
            btn.className = 'icon-btn';
            btn.textContent = '→ ' + target;
            btn.onclick = () => moveCard(section, idx, target);
            actions.appendChild(btn);
          }

          const del = document.createElement('button');
          del.className = 'icon-btn danger';
          del.textContent = '✕';
          del.title = 'Delete';
          del.onclick = () => deleteCard(section, idx);
          actions.appendChild(del);

          card.appendChild(actions);
          col.appendChild(card);
        });

        root.appendChild(col);
      }
    }

    loadBoard();
    setInterval(loadBoard, 5000);
  </script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  if (req.url === '/api/board' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(readBoard()));
    return;
  }

  if (req.url === '/api/board' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const next = JSON.parse(body);
        writeBoard(next);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(HTML);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`IDEAS.md board running at http://127.0.0.1:${PORT}`);
});
