/* VocabDeck app */
(() => {
  const $ = (s, el=document) => el.querySelector(s);
  const $$ = (s, el=document) => Array.from(el.querySelectorAll(s));
  const app = $('#app');
  const toastEl = $('#toast');

  const state = {
    teacher: null,
    route: null,
    currentSet: null,
    draft: defaultDraft(),
    ocrText: '',
    ocrBusy: false,
  };

  function defaultDraft() {
    return {
      title: '',
      langA: 'English',
      langB: 'Swedish',
      pairs: [
        { term: '', translation: '' },
        { term: '', translation: '' },
        { term: '', translation: '' },
        { term: '', translation: '' },
        { term: '', translation: '' },
      ],
      editingCode: null,
    };
  }

  function uid() { return Math.random().toString(36).slice(2, 9); }

  function toast(msg, type='info') {
    toastEl.textContent = msg;
    toastEl.className = 'toast show ' + type;
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function esc(s) {
    return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  function norm(s) {
    return String(s ?? '').trim().toLowerCase().replace(/\s+/g,' ')
      .replace(/[’`´]/g,"'").replace(/[“”]/g,'"');
  }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function sample(arr, n) { return shuffle(arr).slice(0, n); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  async function api(path, opts={}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers||{}) },
      credentials: 'same-origin',
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }

  function setHash(h) { location.hash = h; }
  function parseRoute() {
    const h = location.hash.replace(/^#/, '') || '/';
    const parts = h.split('/').filter(Boolean);
    if (parts.length === 0) return { name: 'home' };
    if (parts[0] === 'teacher') return { name: 'teacher' };
    if (parts[0] === 'set' && parts[1]) {
      return { name: 'set', code: decodeURIComponent(parts[1]).toUpperCase(), mode: parts[2] || 'list' };
    }
    return { name: 'home' };
  }

  function navActive(name) {
    $$('.nav-link').forEach(a => a.classList.toggle('active', a.dataset.nav === name));
  }

  function renderTeacherBadge() {
    const el = $('#teacherBadge');
    if (state.teacher) {
      el.classList.remove('hidden');
      el.innerHTML = '<span class="dot"></span><span class="tb-email"></span>';
      el.querySelector('.tb-email').textContent = state.teacher.email;
      el.title = state.teacher.email;
    } else {
      el.classList.add('hidden');
      el.innerHTML = '';
    }
  }

  // Local storage: recent sets opened on this laptop/browser
  const RECENT_KEY = 'vocabdeck_recent_sets';
  function getRecent() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; }
  }
  function saveRecent(set) {
    const list = getRecent().filter(x => x.code !== set.code);
    list.unshift({
      code: set.code,
      title: set.title,
      langA: set.langA,
      langB: set.langB,
      count: (set.pairs || []).length,
      openedAt: new Date().toISOString(),
    });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6)));
  }
  function removeRecent(code) {
    localStorage.setItem(RECENT_KEY, JSON.stringify(getRecent().filter(x => x.code !== code)));
  }
  function fmtDate(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
    } catch { return ''; }
  }
  function relTime(iso) {
    try {
      const d = new Date(iso);
      const diff = (Date.now() - d.getTime()) / 1000;
      if (diff < 60) return 'just now';
      if (diff < 3600) return Math.floor(diff/60) + ' min ago';
      if (diff < 86400) return Math.floor(diff/3600) + ' h ago';
      if (diff < 86400*7) return Math.floor(diff/86400) + ' d ago';
      return fmtDate(iso);
    } catch { return ''; }
  }

  function icon(name) {
    const icons = {
      list: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/></svg>',
      cards: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="14" height="12" rx="2"/><path d="M7 9h14v10a2 2 0 0 1-2 2H9"/></svg>',
      write: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
      quiz: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 5.12 2.12c0 2-3.12 2-3.12 4"/><circle cx="12" cy="17" r=".8" fill="currentColor"/></svg>',
      match: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
      back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m15 18-6-6 6-6"/></svg>',
      plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
      check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4 10-10"/></svg>',
      upload: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>',
      photo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-4.5-4.5L7 21"/></svg>',
      logout: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
      trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M7 6l1 13h8l1-13"/></svg>',
      copy: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
      spark: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m12 3 1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z"/></svg>',
    };
    return icons[name] || '';
  }
  // ---------- HOME ----------
  function renderHome() {
    navActive('home');
    const recent = getRecent();
    app.innerHTML = `
      <section class="hero">
        <div class="hero-copy">
          <div class="eyebrow">Word practice for class</div>
          <h1>Make words <span class="hl">stick.</span></h1>
          <p class="hero-lead">Teachers create a vocabulary list and share a code. Pupils open it on their laptop, practise with flashcards and quizzes, and learn by doing &mdash; no account needed.</p>
        </div>
        <div class="panel code-card">
          <div class="code-card-head">
            <div>
              <h2>Got a code from your teacher?</h2>
              <p>Type it here to open your vocabulary set.</p>
            </div>
            <div class="code-icon" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
            </div>
          </div>
          <form id="codeForm" class="code-form">
            <input id="codeInput" class="input input-lg input-code" type="text" placeholder="VD-ABCD" maxlength="16" autocomplete="off" spellcheck="false" aria-label="Vocabulary code" />
            <button class="btn btn-primary" type="submit">Open set</button>
          </form>
          <div class="code-hint">Example: <b>VD-7K3Q</b> &middot; Codes are not case-sensitive.</div>
        </div>
      </section>

      <section class="home-grid">
        <div class="panel panel-soft feature-panel">
          <h2 class="panel-title">How pupils practise</h2>
          <p class="panel-sub">One code unlocks a few different ways to learn the same words.</p>
          <div class="feature-list">
            <div class="feature">
              <div class="feature-icon fi-teal" aria-hidden="true">${icon('cards')}</div>
              <div><h3>Flashcards</h3><p>Flip the card, then mark whether you knew it. Simple and fast.</p></div>
            </div>
            <div class="feature">
              <div class="feature-icon fi-amber" aria-hidden="true">${icon('write')}</div>
              <div><h3>Write mode</h3><p>Type the answer yourself &mdash; the best way to make it stick.</p></div>
            </div>
            <div class="feature">
              <div class="feature-icon fi-coral" aria-hidden="true">${icon('quiz')}</div>
              <div><h3>Quizzes</h3><p>Multiple choice, fill-in, match, and mixed quizzes for variety.</p></div>
            </div>
            <div class="feature">
              <div class="feature-icon fi-blue" aria-hidden="true">${icon('list')}</div>
              <div><h3>Word list</h3><p>See all the pairs clearly before you test yourself.</p></div>
            </div>
          </div>
        </div>

        <div class="panel teacher-cta">
          <span class="cta-badge">For teachers</span>
          <h2>Create a vocabulary set</h2>
          <p>Build a list your pupils can practise in minutes. You'll get a code to share with the class.</p>
          <ul class="check-list">
            <li><span class="check" aria-hidden="true">${icon('check')}</span><span>Paste, type, or import words from a file</span></li>
            <li><span class="check" aria-hidden="true">${icon('check')}</span><span>Import from a photo &mdash; VocabDeck reads the words for you</span></li>
            <li><span class="check" aria-hidden="true">${icon('check')}</span><span>Get a share code. Pupils need no account</span></li>
          </ul>
          <div class="cta-actions">
            <a class="btn btn-primary" href="#/teacher">Open teacher workspace</a>
            <span class="cta-note">Login needed to create sets</span>
          </div>
        </div>
      </section>

      <section class="panel recent-section">
        <div class="section-head">
          <div>
            <h2>Recently opened on this laptop</h2>
            <p>Your latest vocabulary sets are saved in this browser so pupils can jump back in.</p>
          </div>
          ${recent.length ? '<button class="btn btn-ghost btn-sm" id="clearRecent">Clear list</button>' : ''}
        </div>
        ${recent.length ? `
          <div class="recent-grid">
            ${recent.map(r => `
              <button class="recent-card" data-open-code="${esc(r.code)}">
                <div class="recent-top">
                  <span class="recent-code">${esc(r.code)}</span>
                  <span class="recent-count">${r.count || 0} words</span>
                </div>
                <h3 class="recent-title">${esc(r.title || 'Untitled vocabulary')}</h3>
                <div class="recent-meta">
                  <span>${esc(r.langA || 'Lang A')} &rarr; ${esc(r.langB || 'Lang B')}</span>
                  <span class="sep">&bull;</span>
                  <span>Opened ${esc(relTime(r.openedAt))}</span>
                </div>
              </button>
            `).join('')}
          </div>
        ` : `
          <div class="empty-recent">
            <strong>No sets opened yet.</strong><br/>When a pupil opens a code on this laptop, it will appear here for next time.
          </div>
        `}
      </section>
    `;

    $('#codeForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = $('#codeInput').value.trim().toUpperCase();
      if (!raw) { toast('Type a code first.'); $('#codeInput').focus(); return; }
      const code = raw.startsWith('VD-') ? raw : (raw.length === 4 ? 'VD-' + raw : raw);
      setHash('/set/' + encodeURIComponent(code));
    });
    $('#codeInput').addEventListener('input', (e) => {
      let v = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
      e.target.value = v;
    });
    $$('.recent-card[data-open-code]').forEach(btn => {
      btn.addEventListener('click', () => setHash('/set/' + encodeURIComponent(btn.dataset.openCode)));
    });
    const clear = $('#clearRecent');
    if (clear) clear.addEventListener('click', () => { localStorage.removeItem(RECENT_KEY); renderHome(); });
  }
  // ---------- PARSING / IMPORT ----------
  function parsePairsFromText(text) {
    const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const pairs = [];
    for (let raw of lines) {
      let line = raw.trim();
      if (!line) continue;
      // skip obvious noise
      if (/^[-=_*#]{3,}$/.test(line)) continue;
      let term = '', translation = '';
      // try tab first
      if (line.includes('\t')) {
        const parts = line.split('\t').map(s => s.trim()).filter(Boolean);
        if (parts.length >= 2) { term = parts[0]; translation = parts.slice(1).join(' '); }
      }
      // semicolon
      if (!term && line.includes(';')) {
        const parts = line.split(';').map(s => s.trim());
        if (parts.length >= 2 && parts[0] && parts[1]) { term = parts[0]; translation = parts.slice(1).join(';').trim(); }
      }
      // " - " or " – " or " — "
      if (!term) {
        const m = line.match(/^(.+?)\s+[-–—]\s+(.+)$/);
        if (m) { term = m[1].trim(); translation = m[2].trim(); }
      }
      // " = "
      if (!term && line.includes('=')) {
        const parts = line.split('=').map(s => s.trim());
        if (parts.length >= 2 && parts[0] && parts[1]) { term = parts[0]; translation = parts.slice(1).join('=').trim(); }
      }
      // colon (but avoid times/urls)
      if (!term) {
        const m = line.match(/^([^:]{1,60})\s*:\s+(.+)$/);
        if (m && !/https?$/i.test(m[1])) { term = m[1].trim(); translation = m[2].trim(); }
      }
      // comma (only if exactly 2 parts-ish and not a sentence)
      if (!term && line.includes(',')) {
        const parts = line.split(',').map(s => s.trim());
        if (parts.length === 2 && parts[0] && parts[1] && parts[0].split(/\s+/).length <= 5 && parts[1].split(/\s+/).length <= 6) {
          term = parts[0]; translation = parts[1];
        }
      }
      // multiple spaces (2+)
      if (!term) {
        const m = line.match(/^(\S.*?)\s{2,}(\S.*)$/);
        if (m) { term = m[1].trim(); translation = m[2].trim(); }
      }
      // single space split as last resort if looks like "word translation" (two tokens)
      if (!term) {
        const m = line.match(/^([A-Za-zÀ-ÿÅÄÖåäöŽžŠšČč'()\/-]+)\s+([A-Za-zÀ-ÿÅÄÖåäöŽžŠšČč'()\/\s-]+)$/);
        if (m && m[1].length <= 30 && m[2].length <= 40) { term = m[1].trim(); translation = m[2].trim(); }
      }
      if (term && translation) {
        // clean numbering like "1. dog - koira" or "1) dog koira"
        term = term.replace(/^\d+[\.\)\-:]\s*/, '').trim();
        translation = translation.replace(/^\d+[\.\)\-:]\s*/, '').trim();
        if (term && translation) pairs.push({ term, translation });
      }
    }
    return dedupePairs(pairs);
  }

  function dedupePairs(pairs) {
    const seen = new Set();
    const out = [];
    for (const p of pairs) {
      const k = norm(p.term) + '||' + norm(p.translation);
      if (!p.term.trim() || !p.translation.trim()) continue;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ term: p.term.trim(), translation: p.translation.trim() });
    }
    return out;
  }

  async function readFileText(file) {
    return await file.text();
  }

  function downloadText(filename, text) {
    const blob = new Blob([text], {type: 'text/plain;charset=utf-8'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function toCSV(pairs) {
    const escCsv = (s) => '"' + String(s).replace(/"/g, '""') + '"';
    return ['term,translation', ...pairs.map(p => escCsv(p.term) + ',' + escCsv(p.translation))].join('\n');
  }
  // ---------- TEACHER / AUTH ----------
  function renderTeacher() {
    navActive('teacher');
    if (!state.teacher) {
      renderAuth();
      return;
    }
    renderTeacherWorkspace();
  }

  function renderAuth() {
    app.innerHTML = `
      <div class="page-head">
        <div>
          <a class="back-link" href="#/">${icon('back')} Back to practice</a>
          <h1>Teacher workspace</h1>
          <p>Create vocabulary sets, import words, and share a code with your class. Pupils never need to log in.</p>
        </div>
      </div>
      <div class="auth-layout">
        <div class="auth-side">
          <h2>Your words, your class code.</h2>
          <p>VocabDeck gives you a simple place to build a vocabulary list and turn it into practice activities your pupils can open with one code.</p>
          <ul class="auth-perks">
            <li><span class="perk-icon" aria-hidden="true">${icon('list')}</span><span><b>Build a set fast.</b> Paste a list, type pairs, or import a file.</span></li>
            <li><span class="perk-icon" aria-hidden="true">${icon('photo')}</span><span><b>Photo import.</b> Snap a word list and let VocabDeck read the words (you can fix anything after).</span></li>
            <li><span class="perk-icon" aria-hidden="true">${icon('spark')}</span><span><b>One code, many activities.</b> Flashcards, writing, and quizzes are made automatically from your words.</span></li>
          </ul>
          <p class="form-note" style="margin-top:22px;">Teacher accounts use your email and a password so you can come back and edit your sets on this computer/server. Pupils do not need accounts.</p>
          <div class="local-note"><b>Running locally:</b> this project runs from its own folder. Open that folder in VS Code to see and edit the code.</div>
        </div>
        <div class="panel auth-card">
          <div class="auth-tabs">
            <button class="auth-tab active" data-auth-tab="login">Log in</button>
            <button class="auth-tab" data-auth-tab="register">Create account</button>
          </div>
          <div id="authError" class="form-error"></div>
          <form id="loginForm" class="auth-form" data-auth-panel="login">
            <div class="field">
              <label for="loginEmail">Email</label>
              <input class="input" id="loginEmail" type="email" autocomplete="email" placeholder="you@gmail.com" required />
            </div>
            <div class="field">
              <label for="loginPassword">Password</label>
              <input class="input" id="loginPassword" type="password" autocomplete="current-password" placeholder="Your password" required />
            </div>
            <button class="btn btn-primary" type="submit">Log in</button>
            <div class="form-note">Use the email and password you created for VocabDeck.</div>
          </form>
          <form id="registerForm" class="auth-form" data-auth-panel="register" style="display:none">
            <div class="field">
              <label for="regEmail">Email (Gmail works great)</label>
              <input class="input" id="regEmail" type="email" autocomplete="email" placeholder="you@gmail.com" required />
              <div class="field-hint">You can use any email address. Gmail is recommended.</div>
            </div>
            <div class="field">
              <label for="regPassword">Password</label>
              <input class="input" id="regPassword" type="password" autocomplete="new-password" placeholder="At least 6 characters" minlength="6" required />
            </div>
            <div class="field">
              <label for="regPassword2">Confirm password</label>
              <input class="input" id="regPassword2" type="password" autocomplete="new-password" placeholder="Type it again" minlength="6" required />
            </div>
            <button class="btn btn-primary" type="submit">Create teacher account</button>
            <div class="form-note">By creating an account you can save and edit your vocabulary sets.</div>
          </form>
        </div>
      </div>
    `;

    const tabs = $$('.auth-tab');
    const panels = $$('[data-auth-panel]');
    function showTab(name) {
      tabs.forEach(t => t.classList.toggle('active', t.dataset.authTab === name));
      panels.forEach(p => p.style.display = p.dataset.authPanel === name ? 'flex' : 'none');
      $('#authError').className = 'form-error';
      $('#authError').textContent = '';
    }
    tabs.forEach(t => t.addEventListener('click', () => showTab(t.dataset.authTab)));

    $('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#authError');
      err.className = 'form-error'; err.textContent = '';
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Logging in...';
      try {
        const data = await api('/api/login', { method: 'POST', body: JSON.stringify({
          email: $('#loginEmail').value.trim(),
          password: $('#loginPassword').value,
        })});
        state.teacher = data.teacher;
        renderTeacherBadge();
        toast('Welcome back!');
        renderTeacherWorkspace();
      } catch (e2) {
        err.textContent = e2.message; err.className = 'form-error show';
      } finally { btn.disabled = false; btn.textContent = 'Log in'; }
    });

    $('#registerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#authError');
      err.className = 'form-error'; err.textContent = '';
      const p1 = $('#regPassword').value;
      const p2 = $('#regPassword2').value;
      if (p1 !== p2) { err.textContent = 'Passwords do not match.'; err.className = 'form-error show'; return; }
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Creating account...';
      try {
        const data = await api('/api/register', { method: 'POST', body: JSON.stringify({
          email: $('#regEmail').value.trim(),
          password: p1,
        })});
        state.teacher = data.teacher;
        renderTeacherBadge();
        toast('Account created! Let’s make your first set.');
        renderTeacherWorkspace();
      } catch (e2) {
        err.textContent = e2.message; err.className = 'form-error show';
      } finally { btn.disabled = false; btn.textContent = 'Create teacher account'; }
    });
  }
  function renderTeacherWorkspace() {
    navActive('teacher');
    app.innerHTML = `
      <div class="page-head">
        <div>
          <a class="back-link" href="#/">${icon('back')} Back to practice</a>
          <h1>Teacher workspace</h1>
          <p>Build a vocabulary set, share the code, and your pupils can practise right away.</p>
        </div>
        <div class="page-head-actions">
          <span class="signed-in-as">Signed in as <b>${esc(state.teacher.email)}</b></span>
          <button class="btn btn-outline btn-sm" id="logoutBtn">${icon('logout')} Log out</button>
        </div>
      </div>

      <div class="workspace-grid">
        <div class="workspace-main">
          <div class="panel panel-pad builder">
            <div class="builder-head">
              <div>
                <h2 class="panel-title" id="builderTitle">${state.draft.editingCode ? 'Edit vocabulary set' : 'Create a new vocabulary set'}</h2>
                <p class="panel-sub" id="builderSub">${state.draft.editingCode ? 'Update the words and save. The code stays the same.' : 'Add your word pairs below. When you save, you’ll get a code to share with pupils.'}</p>
              </div>
              ${state.draft.editingCode ? '<button class="btn btn-ghost btn-sm" id="cancelEditBtn">Cancel edit</button>' : ''}
            </div>

            <div class="meta-grid">
              <div class="field">
                <label for="setTitle">Set title</label>
                <input class="input" id="setTitle" type="text" placeholder="e.g. Animals - Chapter 3" value="${esc(state.draft.title)}" />
              </div>
              <div class="field">
                <label for="langA">Language A (word)</label>
                <input class="input" id="langA" type="text" placeholder="e.g. English" value="${esc(state.draft.langA)}" />
              </div>
              <div class="field">
                <label for="langB">Language B (translation)</label>
                <input class="input" id="langB" type="text" placeholder="e.g. Swedish" value="${esc(state.draft.langB)}" />
              </div>
            </div>

            <div class="builder-tools">
              <div class="tool-card">
                <div class="tool-card-head">
                  <div class="tool-icon" aria-hidden="true">${icon('upload')}</div>
                  <div>
                    <h3>Import from file</h3>
                    <p>CSV, TSV or TXT. One pair per line (e.g. <code>dog;koira</code> or tab).</p>
                  </div>
                </div>
                <div class="tool-actions">
                  <label class="btn btn-outline btn-sm file-btn">
                    Choose file
                    <input type="file" id="fileInput" accept=".csv,.tsv,.txt,.list" hidden />
                  </label>
                  <span class="tool-note" id="fileNote">No file selected</span>
                </div>
              </div>
              <div class="tool-card tool-card-photo">
                <div class="tool-card-head">
                  <div class="tool-icon amber" aria-hidden="true">${icon('photo')}</div>
                  <div>
                    <h3>Import from photo</h3>
                    <p>Take or choose a photo of a word list. VocabDeck reads the text and suggests word pairs for you to review.</p>
                  </div>
                </div>
                <div class="tool-actions">
                  <input type="file" id="photoInput" accept="image/*" class="visually-hidden" />
                  <button type="button" class="btn btn-primary btn-sm" id="photoBtn">Read photo (local)</button>
                  <button type="button" class="btn btn-soft btn-sm" id="photoDemoBtn" title="Paste text instead">Paste text instead</button>
                  <span class="tool-note" id="photoNote">JPG/PNG • reads on your computer, no API key</span>
                </div>
                <details class="ai-settings">
                  <summary>Optional: use AI reader instead (Ollama/cloud)</summary>
                  <div class="ai-settings-body">
                    <p class="muted-note">The normal <b>Read photo (local)</b> button works without any AI or key. This optional AI mode can sometimes help with very messy photos. It uses local Ollama if installed, or a cloud key if you provide one.</p>
                    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
                      <button type="button" class="btn btn-amber btn-sm" id="photoAiBtn">Read with AI (optional)</button>
                    </div>
                    <div class="ai-settings-row">
                      <input class="input" id="aiKeyInput" type="password" placeholder="Optional cloud API key (leave empty for local Ollama)" />
                      <button type="button" class="btn btn-outline btn-sm" id="saveAiKeyBtn">Save key</button>
                    </div>
                  </div>
                </details>
                <div id="ocrStatus" class="ocr-status" style="display:none"></div>
                <div id="ocrPreview" class="ocr-preview" style="display:none"></div>
              </div>
            </div>

            <div class="paste-area">
              <div class="paste-head">
                <div>
                  <h3>Paste or type a list</h3>
                  <p>Paste lines like <code>apple = äpple</code> or <code>dog	koira</code>, then add them to the table.</p>
                </div>
                <button class="btn btn-soft btn-sm" id="parsePasteBtn">Add pasted words</button>
              </div>
              <textarea class="input paste-input" id="pasteInput" placeholder="apple = äpple&#10;book = bok&#10;cat = katt"></textarea>
            </div>

            <div class="pairs-head">
              <div>
                <h3>Word pairs <span class="count-pill" id="pairCount">0</span></h3>
                <p>Check that each row has a word and its translation. You can edit anything.</p>
              </div>
              <div class="pairs-head-actions">
                <button class="btn btn-ghost btn-sm" id="clearPairsBtn">Clear</button>
                <button class="btn btn-outline btn-sm" id="addRowBtn">${icon('plus')} Add row</button>
              </div>
            </div>

            <div class="pairs-table-wrap">
              <table class="pairs-table">
                <thead>
                  <tr>
                    <th class="col-num">#</th>
                    <th>Word <span class="th-lang" id="thLangA"></span></th>
                    <th>Translation <span class="th-lang" id="thLangB"></span></th>
                    <th class="col-del"></th>
                  </tr>
                </thead>
                <tbody id="pairsBody"></tbody>
              </table>
            </div>

            <div class="builder-footer">
              <div class="builder-footer-left">
                <span class="muted-note" id="saveHint">Pupils will use a code to open this set. No pupil login.</span>
              </div>
              <div class="builder-footer-actions">
                <button class="btn btn-outline" id="exportBtn">Export CSV</button>
                <button class="btn btn-primary" id="saveSetBtn">${state.draft.editingCode ? 'Save changes' : 'Save & get code'}</button>
              </div>
            </div>
            <div id="saveError" class="form-error" style="margin-top:14px;"></div>
          </div>
        </div>

        <div class="workspace-side">
          <div class="panel panel-pad side-panel">
            <div class="side-panel-head">
              <h2 class="panel-title">Your vocabulary sets</h2>
              <button class="btn btn-ghost btn-sm" id="refreshSetsBtn">Refresh</button>
            </div>
            <p class="panel-sub">Saved sets you can share or edit.</p>
            <div id="mySetsList" class="my-sets-list">
              <div class="muted-note">Loading...</div>
            </div>
          </div>

          <div class="panel panel-pad side-panel tips-panel">
            <h2 class="panel-title">Tips</h2>
            <ul class="tips-list">
              <li><b>Photo import:</b> use a clear, flat photo. Two columns work best. Always review the result.</li>
              <li><b>File import:</b> supports CSV/TSV/TXT. Use <code>word,translation</code> or a tab.</li>
              <li><b>Good pairs:</b> keep one meaning per row. Short example-like phrases work too.</li>
            </ul>
          </div>
        </div>
      </div>
    `;

    $('#logoutBtn').addEventListener('click', async () => {
      await api('/api/logout', { method: 'POST', body: '{}' }).catch(()=>{});
      state.teacher = null;
      renderTeacherBadge();
      toast('Logged out.');
      renderAuth();
    });

    bindBuilder();
    loadMySets();
  }
  function bindBuilder() {
    const titleEl = $('#setTitle');
    const langAEl = $('#langA');
    const langBEl = $('#langB');
    const syncMeta = () => {
      state.draft.title = titleEl.value;
      state.draft.langA = langAEl.value;
      state.draft.langB = langBEl.value;
      $('#thLangA').textContent = state.draft.langA ? '(' + state.draft.langA + ')' : '';
      $('#thLangB').textContent = state.draft.langB ? '(' + state.draft.langB + ')' : '';
    };
    titleEl.addEventListener('input', syncMeta);
    langAEl.addEventListener('input', syncMeta);
    langBEl.addEventListener('input', syncMeta);
    syncMeta();
    renderPairs();

    $('#addRowBtn').addEventListener('click', () => {
      state.draft.pairs.push({ term: '', translation: '' });
      renderPairs(true);
    });
    $('#clearPairsBtn').addEventListener('click', () => {
      if (!confirm('Clear all word pairs from the table?')) return;
      state.draft.pairs = [{term:'',translation:''}];
      renderPairs();
    });
    $('#parsePasteBtn').addEventListener('click', () => {
      const text = $('#pasteInput').value;
      const parsed = parsePairsFromText(text);
      if (!parsed.length) { toast('No word pairs found. Try one pair per line like "apple = äpple".', 'warn'); return; }
      mergePairs(parsed);
      $('#pasteInput').value = '';
      toast(`Added ${parsed.length} word pair${parsed.length===1?'':'s'}.`);
    });

    $('#fileInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      $('#fileNote').textContent = file.name;
      try {
        const text = await readFileText(file);
        const parsed = parsePairsFromText(text);
        if (!parsed.length) { toast('Could not find word pairs in that file.', 'warn'); return; }
        mergePairs(parsed);
        toast(`Imported ${parsed.length} pair${parsed.length===1?'':'s'} from file.`);
      } catch (err) {
        toast('Could not read file: ' + err.message, 'error');
      }
      e.target.value = '';
    });

    const photoInput = $('#photoInput');
    const photoBtn = $('#photoBtn');
    const photoAiBtn = $('#photoAiBtn');
    const aiKeyInput = $('#aiKeyInput');
    const saveAiKeyBtn = $('#saveAiKeyBtn');
    if (aiKeyInput) aiKeyInput.value = getAiKey();
    if (saveAiKeyBtn) saveAiKeyBtn.addEventListener('click', () => {
      setAiKey((aiKeyInput.value || '').trim());
      toast(getAiKey() ? 'AI key saved in this browser.' : 'AI key cleared.');
    });

    let photoMode = 'ocr'; // 'ocr' | 'ai'
    photoBtn.addEventListener('click', () => { photoMode = 'ocr'; photoInput.click(); });
    photoAiBtn.addEventListener('click', () => { photoMode = 'ai'; photoInput.click(); });
    photoInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      $('#photoNote').textContent = file.name;
      try {
        if (photoMode === 'ai') await runAiPhotoImport(file);
        else await runOCR(file);
      } finally {
        // allow picking the same file again
        e.target.value = '';
      }
    });
    $('#photoDemoBtn').addEventListener('click', () => {
      const box = $('#pasteInput');
      box.focus();
      box.scrollIntoView({behavior:'smooth', block:'center'});
      toast('Paste the words here, then click “Add pasted words”.');
    });

    $('#exportBtn').addEventListener('click', () => {
      const pairs = cleanDraftPairs();
      if (!pairs.length) { toast('No word pairs to export yet.'); return; }
      downloadText((slug(state.draft.title) || 'vocabdeck-set') + '.csv', toCSV(pairs));
    });

    $('#saveSetBtn').addEventListener('click', saveDraft);
    const cancel = $('#cancelEditBtn');
    if (cancel) cancel.addEventListener('click', () => {
      state.draft = defaultDraft();
      renderTeacherWorkspace();
      toast('Edit cancelled.');
    });
  }

  function slug(s) { return String(s||'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40); }

  function cleanDraftPairs() {
    return dedupePairs(state.draft.pairs.map(p => ({term: (p.term||'').trim(), translation: (p.translation||'').trim()})).filter(p => p.term && p.translation));
  }

  function mergePairs(newPairs) {
    // append, avoid exact duplicates
    const existing = new Set(state.draft.pairs.map(p => norm(p.term)+'||'+norm(p.translation)));
    let added = 0;
    for (const p of newPairs) {
      const k = norm(p.term)+'||'+norm(p.translation);
      if (existing.has(k)) continue;
      // replace an empty row if present
      const emptyIdx = state.draft.pairs.findIndex(r => !r.term.trim() && !r.translation.trim());
      if (emptyIdx >= 0) state.draft.pairs[emptyIdx] = {term:p.term, translation:p.translation};
      else state.draft.pairs.push({term:p.term, translation:p.translation});
      existing.add(k);
      added++;
    }
    if (added === 0 && newPairs.length) {
      // all duplicates, but maybe table was empty; still ensure render
    }
    renderPairs();
  }

  function renderPairs(focusLast) {
    const body = $('#pairsBody');
    const pairs = state.draft.pairs;
    body.innerHTML = pairs.map((p, i) => `
      <tr data-i="${i}">
        <td class="col-num">${i+1}</td>
        <td><input class="cell-input" data-field="term" data-i="${i}" value="${esc(p.term)}" placeholder="e.g. apple" /></td>
        <td><input class="cell-input" data-field="translation" data-i="${i}" value="${esc(p.translation)}" placeholder="e.g. äpple" /></td>
        <td class="col-del"><button class="row-del" data-del="${i}" title="Remove row" aria-label="Remove row">&times;</button></td>
      </tr>
    `).join('');
    $('#pairCount').textContent = String(pairs.filter(p => p.term.trim() && p.translation.trim()).length);

    body.querySelectorAll('.cell-input').forEach(inp => {
      inp.addEventListener('input', (e) => {
        const i = Number(e.target.dataset.i);
        const field = e.target.dataset.field;
        state.draft.pairs[i][field] = e.target.value;
        $('#pairCount').textContent = String(state.draft.pairs.filter(p => p.term.trim() && p.translation.trim()).length);
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const i = Number(e.target.dataset.i);
          const field = e.target.dataset.field;
          if (field === 'term') {
            const next = body.querySelector(`.cell-input[data-i="${i}"][data-field="translation"]`);
            if (next) next.focus();
          } else {
            // move to next row term or add row
            if (i === state.draft.pairs.length - 1) {
              state.draft.pairs.push({term:'',translation:''});
              renderPairs();
              setTimeout(() => {
                const el = $('#pairsBody').querySelector(`.cell-input[data-i="${i+1}"][data-field="term"]`);
                if (el) el.focus();
              }, 0);
            } else {
              const next = body.querySelector(`.cell-input[data-i="${i+1}"][data-field="term"]`);
              if (next) next.focus();
            }
          }
        }
      });
      inp.addEventListener('paste', (e) => {
        const text = (e.clipboardData || window.clipboardData).getData('text');
        if (text && (text.includes('\n') || text.includes('\t'))) {
          const parsed = parsePairsFromText(text);
          if (parsed.length > 1) {
            e.preventDefault();
            mergePairs(parsed);
            toast(`Pasted ${parsed.length} pairs.`);
          }
        }
      });
    });
    body.querySelectorAll('[data-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.del);
        state.draft.pairs.splice(i, 1);
        if (state.draft.pairs.length === 0) state.draft.pairs.push({term:'',translation:''});
        renderPairs();
      });
    });

    if (focusLast) {
      const last = state.draft.pairs.length - 1;
      const el = body.querySelector(`.cell-input[data-i="${last}"][data-field="term"]`);
      if (el) el.focus();
    }
  }
  function normalizeOcrText(text) {
    return String(text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[|¦]/g, ' ')
      .replace(/[“”]/g, '"')
      .replace(/[’´`]/g, "'")
      .replace(/\u00A0/g, ' ')
      .split('\n')
      .map(l => l
        .replace(/[^\S\n]+/g, ' ')
        .replace(/^\s*[\-\*•·●◦▪]+\s*/, '')
        .trim()
      )
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function cleanWordToken(s) {
    return String(s || '')
      .trim()
      .replace(/^[\s"“”'`´.,;:!?()[\]{}<>•·●◦▪|¦\-–—]+/, '')
      .replace(/[\s"“”'`´.,;:!?()[\]{}<>•·●◦▪|¦\-–—]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function looksLikeNoiseLine(line) {
    const s = cleanWordToken(line).toLowerCase();
    if (!s) return true;
    if (/^[-=_*#.,:;]+$/.test(s)) return true;
    if (/^(name|class|date|page|chapter|exercise|vocabulary|word list|words|translate|translation|match|write|test)\b/.test(s) && s.split(/\s+/).length <= 5) return true;
    if (/^\d+$/.test(s)) return true;
    return false;
  }

  function isLikelyPairText(a,b) {
    a = cleanWordToken(a); b = cleanWordToken(b);
    if (!a || !b) return false;
    if (a.length < 1 || b.length < 1) return false;
    if (a.length > 60 || b.length > 60) return false;
    const wordsA = a.split(/\s+/).length;
    const wordsB = b.split(/\s+/).length;
    if (wordsA > 6 || wordsB > 7) return false;
    if (!/[A-Za-zÀ-ÿÅÄÖåäöЁ-ё]/.test(a) || !/[A-Za-zÀ-ÿÅÄÖåäöЁ-ё]/.test(b)) return false;
    if (norm(a) === norm(b)) return false;
    if (/^(word|term|translation|answer)$/i.test(a)) return false;
    return true;
  }

  function scorePair(p) {
    const a = cleanWordToken(p.term);
    const b = cleanWordToken(p.translation);
    let score = 0;
    if (a && b) score += 2;
    if (a.length >= 2 && b.length >= 2) score += 1;
    if (a.split(/\s+/).length <= 4) score += 1;
    if (b.split(/\s+/).length <= 5) score += 1;
    if (/[A-Za-zÀ-ÿÅÄÖåäöЁ-ё]/.test(a) && /[A-Za-zÀ-ÿÅÄÖåäöЁ-ё]/.test(b)) score += 1;
    if (a === b) score -= 3;
    if (/^\d+$/.test(a) || /^\d+$/.test(b)) score -= 2;
    return score;
  }

  function detectLangHeader(line) {
    const s = cleanWordToken(line).toLowerCase().replace(/\s+/g,' ');
    const langs = ['english','swedish','finnish','german','french','spanish','italian','norwegian','danish','russian','estonian','suomi','ruotsi','englanti','saksa','ranska','espanja'];
    const parts = s.split(/\s{2,}|\t|\s*[-–—:|]\s*/).map(x=>cleanWordToken(x).toLowerCase()).filter(Boolean);
    if (parts.length === 2 && langs.includes(parts[0]) && langs.includes(parts[1])) {
      const nice = (x)=> x.charAt(0).toUpperCase()+x.slice(1);
      return {langA:nice(parts[0]), langB:nice(parts[1])};
    }
    return null;
  }

  function parseDelimitedPair(line) {
    const raw = String(line || '').trim();
    if (!raw) return null;
    // explicit delimiters
    const delimRe = /^(.+?)\s*(?:=|:|;|\t|–|—|\s-\s|\s->\s|\s→\s)\s*(.+)$/;
    const m = raw.match(delimRe);
    if (m) {
      const term = cleanWordToken(m[1].replace(/^\d+\s*[\.)\-:]\s*/, ''));
      const translation = cleanWordToken(m[2]);
      if (isLikelyPairText(term, translation)) return {term, translation};
    }
    // 2+ spaces
    const m2 = raw.match(/^(.+?)\s{2,}(.+)$/);
    if (m2) {
      const term = cleanWordToken(m2[1].replace(/^\d+\s*[\.)\-:]\s*/, ''));
      const translation = cleanWordToken(m2[2]);
      if (isLikelyPairText(term, translation)) return {term, translation};
    }
    return null;
  }

  function pairFromLineWords(lineObj) {
    const raw = lineObj.text || '';
    if (looksLikeNoiseLine(raw)) return null;
    const header = detectLangHeader(raw);
    if (header) return { __header: header };

    // first try explicit delimiter in text
    const delim = parseDelimitedPair(raw);
    if (delim) return delim;

    const words = (lineObj.words || []).filter(w => cleanWordToken(w.text));
    if (words.length >= 2) {
      // find largest horizontal gap
      let bestIdx = -1; let bestGap = 0;
      for (let i = 0; i < words.length - 1; i++) {
        const gap = (words[i+1].bbox?.x0 ?? 0) - (words[i].bbox?.x1 ?? 0);
        if (gap > bestGap) { bestGap = gap; bestIdx = i; }
      }
      const avgChar = Math.max(6, (words.reduce((s,w)=>s + ((w.bbox?.x1??0)-(w.bbox?.x0??0)),0) / Math.max(1, words.reduce((s,w)=>s + (w.text||'').length,0))));
      const minGap = Math.max(18, avgChar * 1.8);
      if (bestIdx >= 0 && bestGap >= minGap) {
        const left = cleanWordToken(words.slice(0,bestIdx+1).map(w=>w.text).join(' ').replace(/^\d+\s*[\.)\-:]\s*/, ''));
        const right = cleanWordToken(words.slice(bestIdx+1).map(w=>w.text).join(' '));
        if (isLikelyPairText(left,right)) return {term:left, translation:right};
      }
    }

    // fallback: split by middle for "word translation" when short (2-4 tokens)
    const cleaned = cleanWordToken(raw.replace(/^\d+\s*[\.)\-:]\s*/, ''));
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    if (tokens.length === 2) {
      const term = cleanWordToken(tokens[0]);
      const translation = cleanWordToken(tokens[1]);
      if (isLikelyPairText(term, translation)) return {term, translation};
    }
    if (tokens.length >= 3 && tokens.length <= 6) {
      // try split around middle, prefer 1-left / rest-right or 2-left / rest-right based on length balance
      let best = null;
      for (let i=1;i<tokens.length;i++) {
        const left = cleanWordToken(tokens.slice(0,i).join(' '));
        const right = cleanWordToken(tokens.slice(i).join(' '));
        if (!isLikelyPairText(left,right)) continue;
        const balance = Math.abs(left.length - right.length);
        const score = (i===1 ? 2 : 0) + (i===Math.ceil(tokens.length/2) ? 1 : 0) - balance*0.01;
        if (!best || score > best.score) best = {term:left, translation:right, score};
      }
      if (best) return {term:best.term, translation:best.translation};
    }
    return null;
  }

  function pairsFromColumnGap(lines) {
    // detect a common split x position
    const candidates = [];
    for (const l of lines) {
      const words = (l.words || []).filter(w => cleanWordToken(w.text));
      if (words.length < 2) continue;
      let bestIdx=-1, bestGap=0;
      for (let i=0;i<words.length-1;i++){
        const gap = (words[i+1].bbox?.x0 ?? 0) - (words[i].bbox?.x1 ?? 0);
        if (gap>bestGap){bestGap=gap; bestIdx=i;}
      }
      if (bestIdx>=0 && bestGap >= 25) {
        candidates.push((words[bestIdx].bbox?.x1 ?? 0) + bestGap/2);
      }
    }
    if (candidates.length < 2) return [];
    candidates.sort((a,b)=>a-b);
    const mid = candidates[Math.floor(candidates.length/2)];
    // use median split point to separate words per line
    const pairs = [];
    for (const l of lines) {
      const raw = l.text || '';
      if (looksLikeNoiseLine(raw) || detectLangHeader(raw)) continue;
      const words = (l.words || []).filter(w => cleanWordToken(w.text));
      if (words.length < 2) {
        const d = parseDelimitedPair(raw);
        if (d) pairs.push(d);
        continue;
      }
      const leftWords = words.filter(w => ((w.bbox?.x0 ?? 0) + (w.bbox?.x1 ?? 0))/2 < mid);
      const rightWords = words.filter(w => ((w.bbox?.x0 ?? 0) + (w.bbox?.x1 ?? 0))/2 >= mid);
      if (leftWords.length && rightWords.length) {
        const left = cleanWordToken(leftWords.map(w=>w.text).join(' ').replace(/^\d+\s*[\.)\-:]\s*/, ''));
        const right = cleanWordToken(rightWords.map(w=>w.text).join(' '));
        if (isLikelyPairText(left,right)) { pairs.push({term:left, translation:right}); continue; }
      }
      const p = pairFromLineWords(l) || parseDelimitedPair(raw);
      if (p && !p.__header) pairs.push(p);
    }
    // only accept if this produced a decent number
    return pairs;
  }

  function pairsFromAlternatingLines(lines) {
    const items = [];
    let detectedHeader = null;
    for (const l of lines) {
      const t = cleanWordToken((l.text||'').replace(/^\d+\s*[\.)\-:]\s*/, ''));
      if (!t) continue;
      const h = detectLangHeader(t);
      if (h) { detectedHeader = h; continue; }
      if (looksLikeNoiseLine(t)) continue;
      // skip long sentence-like lines
      if (t.split(/\s+/).length > 6) continue;
      // skip lines that already look like pairs
      if (parseDelimitedPair(l.text||'')) return [];
      items.push(t);
    }
    if (items.length < 4 || items.length % 2 !== 0) return [];
    // heuristic: alternating lines should be short and similar in count
    const pairs = [];
    for (let i=0;i<items.length;i+=2) {
      const a = items[i], b = items[i+1];
      if (isLikelyPairText(a,b)) pairs.push({term:a, translation:b});
    }
    return pairs.length >= 2 ? pairs : [];
  }

  function extractPairsFromOcrData(data) {
    const rawText = data && data.text ? data.text : '';
    const lines = ((data && data.lines) || []).map(l => {
      const words = ((l.words) || []).filter(w => (w.text||'').trim()).map(w => ({
        text: String(w.text||'').trim(),
        bbox: w.bbox || {x0:0,x1:0,y0:0,y1:0},
        confidence: w.confidence ?? 0
      }));
      return {
        text: String(l.text || '').replace(/\s+/g,' ').trim(),
        words,
        bbox: l.bbox || null,
        confidence: l.confidence ?? 0
      };
    }).filter(l => l.text);

    let detectedHeader = null;
    for (const l of lines) {
      const h = detectLangHeader(l.text);
      if (h) { detectedHeader = h; break; }
    }

    // Strategy 1: 2-column layout by x positions
    let pairs = pairsFromColumnGap(lines);
    let method = 'columns';

    // Strategy 2: per-line parsing (delimiters / gaps / short token split)
    if (pairs.length < 2) {
      const linePairs = [];
      for (const l of lines) {
        const p = pairFromLineWords(l);
        if (p && p.__header) { detectedHeader = detectedHeader || p.__header; continue; }
        if (p && isLikelyPairText(p.term, p.translation)) linePairs.push({term:cleanWordToken(p.term), translation:cleanWordToken(p.translation)});
      }
      if (linePairs.length > pairs.length) { pairs = linePairs; method = 'lines'; }
    }

    // Strategy 3: alternating lines
    if (pairs.length < 2) {
      const alt = pairsFromAlternatingLines(lines);
      if (alt.length > pairs.length) { pairs = alt; method = 'alternating'; }
    }

    // Strategy 4: fallback plain-text parser
    const textParsed = parseOcrPairs(rawText);
    if (pairs.length < 2 && textParsed.pairs.length >= pairs.length) {
      pairs = textParsed.pairs;
      method = 'text';
      detectedHeader = detectedHeader || textParsed.detectedHeader;
    }

    // merge: if column/line parser found some but missed others, also add from text parser
    if (pairs.length >= 2 && textParsed.pairs.length > pairs.length) {
      const merged = dedupePairs(pairs.concat(textParsed.pairs));
      if (merged.length <= pairs.length + 3) pairs = merged; // only merge when close
    }

    const cleaned = normalizeOcrText(rawText);
    return { pairs: dedupePairs(pairs).filter(p => scorePair(p) >= 2), cleaned, method, detectedHeader: detectedHeader || textParsed.detectedHeader };
  }

  function smartSplitLine(line) {
    const raw = cleanWordToken(String(line || '').replace(/^\d+\s*[\.)\-:]\s*/, ''));
    if (!raw || looksLikeNoiseLine(raw)) return null;
    const header = detectLangHeader(raw);
    if (header) return { __header: header };
    const d = parseDelimitedPair(raw);
    if (d) return d;

    const tokens = raw.split(/\s+/).filter(Boolean);
    if (tokens.length < 2) return null;

    // if exactly 2 tokens, easy
    if (tokens.length === 2) {
      const p = {term: cleanWordToken(tokens[0]), translation: cleanWordToken(tokens[1])};
      return isLikelyPairText(p.term,p.translation) ? p : null;
    }

    // try to find script/language boundary (latin vs cyrillic/greek etc)
    const scriptOf = (t) => {
      if (/[А-Яа-яЁё]/.test(t)) return 'cyr';
      if (/[Α-Ωα-ω]/.test(t)) return 'gr';
      if (/[ぁ-んァ-ン一-龯]/.test(t)) return 'cjk';
      if (/[A-Za-zÀ-ÿÅÄÖåäöŽžŠšČč]/.test(t)) return 'lat';
      return 'other';
    };
    const scripts = tokens.map(scriptOf);
    for (let i=1;i<tokens.length;i++) {
      const leftScript = scripts.slice(0,i).find(s=>s!=='other') || 'other';
      const rightScript = scripts.slice(i).find(s=>s!=='other') || 'other';
      if (leftScript !== 'other' && rightScript !== 'other' && leftScript !== rightScript) {
        const p = {term: cleanWordToken(tokens.slice(0,i).join(' ')), translation: cleanWordToken(tokens.slice(i).join(' '))};
        if (isLikelyPairText(p.term,p.translation)) return p;
      }
    }

    // heuristic split candidates: prefer 1|rest, 2|rest, rest|1, rest|2, middle
    const candidates = [];
    const push = (i, bias=0) => {
      if (i < 1 || i >= tokens.length) return;
      const term = cleanWordToken(tokens.slice(0,i).join(' '));
      const translation = cleanWordToken(tokens.slice(i).join(' '));
      if (!isLikelyPairText(term, translation)) return;
      const lenBalance = -Math.abs(term.length - translation.length) * 0.02;
      const wordBalance = -Math.abs(i - (tokens.length - i)) * 0.15;
      const singleWordLeft = i === 1 ? 1.2 : 0;
      const singleWordRight = (tokens.length - i) === 1 ? 0.8 : 0;
      const shortBoth = (term.length <= 24 && translation.length <= 30) ? 0.5 : 0;
      const score = bias + lenBalance + wordBalance + singleWordLeft + singleWordRight + shortBoth;
      candidates.push({term, translation, score});
    };
    push(1, 1.0);
    push(2, 0.4);
    push(tokens.length-1, 0.3);
    push(tokens.length-2, 0.1);
    push(Math.floor(tokens.length/2), 0.2);
    // also try every split for 3-5 tokens
    if (tokens.length <= 5) {
      for (let i=1;i<tokens.length;i++) push(i, 0);
    }
    candidates.sort((a,b)=>b.score-a.score);
    return candidates[0] ? {term:candidates[0].term, translation:candidates[0].translation} : null;
  }

  function smartSplitText(text) {
    const cleaned = normalizeOcrText(text);
    const lines = cleaned.split('\n').map(l=>l.trim()).filter(Boolean);
    const out = [];
    let detectedHeader = null;

    // first pass: normal parsing
    for (const line of lines) {
      const p = smartSplitLine(line);
      if (p && p.__header) { detectedHeader = p.__header; continue; }
      if (p && isLikelyPairText(p.term,p.translation)) out.push(p);
    }
    if (out.length >= 2) return dedupePairs(out);

    // second pass: alternating short lines (word, translation, word, translation)
    const items = [];
    for (const line of lines) {
      const t = cleanWordToken(line.replace(/^\d+\s*[\.)\-:]\s*/, ''));
      if (!t || looksLikeNoiseLine(t)) continue;
      const h = detectLangHeader(t); if (h) { detectedHeader=h; continue; }
      if (parseDelimitedPair(t)) return dedupePairs(out);
      if (t.split(/\s+/).length > 6) continue;
      items.push(t);
    }
    if (items.length >= 4 && items.length % 2 === 0) {
      const pairs = [];
      for (let i=0;i<items.length;i+=2) {
        if (isLikelyPairText(items[i], items[i+1])) pairs.push({term:items[i], translation:items[i+1]});
      }
      if (pairs.length >= 2) return dedupePairs(pairs);
    }

    // third pass: if we got a flat list of tokens/lines, try grouping by 2
    if (items.length >= 4) {
      const pairs = [];
      for (let i=0;i+1<items.length;i+=2) {
        if (isLikelyPairText(items[i], items[i+1])) pairs.push({term:items[i], translation:items[i+1]});
      }
      if (pairs.length >= 2) return dedupePairs(pairs);
    }
    return dedupePairs(out);
  }

  function parseOcrPairs(text) {
    const cleaned = normalizeOcrText(text);
    const lines = cleaned.split('\n').map(l => l.trim()).filter(Boolean);
    const pairs = [];
    const leftovers = [];
    let detectedHeader = null;
    for (let line of lines) {
      if (/^[-=_*#]{3,}$/.test(line)) continue;
      const header = detectLangHeader(line);
      if (header) { detectedHeader = header; continue; }
      if (looksLikeNoiseLine(line)) { leftovers.push(line); continue; }

      let found = parseDelimitedPair(line);
      if (!found) {
        // try split at a large space run
        const m = line.match(/^(.+?)\s{2,}(.+)$/);
        if (m) {
          const term = cleanWordToken(m[1].replace(/^\d+\s*[\.)\-:]\s*/, ''));
          const tr = cleanWordToken(m[2]);
          if (isLikelyPairText(term,tr)) found = {term, translation:tr};
        }
      }
      if (!found) {
        const maybe = smartSplitLine(line);
        if (maybe && !maybe.__header) found = maybe;
      }

      if (found && isLikelyPairText(found.term, found.translation) && scorePair(found) >= 2) {
        pairs.push(found);
      } else {
        leftovers.push(line);
      }
    }
    // if normal parse got little, try smart split on whole text
    if (pairs.length < 2) {
      const smart = smartSplitText(cleaned);
      if (smart.length > pairs.length) return { pairs: smart, cleaned, leftovers, lines, detectedHeader };
    }
    return { pairs: dedupePairs(pairs), cleaned, leftovers, lines, detectedHeader };
  }

  function renderOcrPreview({pairs, cleaned, previewUrl, text}) {
    const box = $('#ocrPreview');
    box.style.display = 'block';
    const langA = (state.draft.langA || 'Language A').trim();
    const langB = (state.draft.langB || 'Language B').trim();
    const rawText = (text != null && String(text).trim()) ? String(text) : (cleaned || '');
    const rowsHtml = (list) => list.slice(0, 60).map(p => `
      <tr>
        <td><input class="cell-input ocr-term" value="${esc(p.term)}" placeholder="${esc(langA)}" /></td>
        <td><input class="cell-input ocr-trans" value="${esc(p.translation)}" placeholder="${esc(langB)}" /></td>
        <td class="col-del"><button type="button" class="row-del ocr-del" title="Remove">&times;</button></td>
      </tr>`).join('');
    box.innerHTML = `
      <div class="ocr-preview-head">
        <div>
          <h4>Photo review</h4>
          <p>Check the detected pairs. Fix any mistakes, then add them to your set. <b>Left = ${esc(langA)}</b>, <b>Right = ${esc(langB)}</b>.</p>
        </div>
        <div class="ocr-preview-actions">
          <button type="button" class="btn btn-outline btn-sm" id="ocrSwap">Swap columns</button>
          <button type="button" class="btn btn-soft btn-sm" id="ocrAddPairs">Add ${pairs.length} pairs</button>
          <button type="button" class="btn btn-ghost btn-sm" id="ocrHide">Hide</button>
        </div>
      </div>
      <div class="ocr-preview-body">
        <div class="ocr-preview-image">
          ${previewUrl ? `<img src="${previewUrl}" alt="Uploaded photo preview" />` : '<div class="muted-note">No preview</div>'}
          <div class="ocr-preview-image-note">Photo preview (used for reading)</div>
        </div>
        <div class="ocr-preview-pairs">
          ${pairs.length ? `
            <div class="pairs-table-wrap ocr-table-wrap">
              <table class="pairs-table ocr-pairs-table">
                <thead><tr><th>${esc(langA)} (word)</th><th>${esc(langB)} (translation)</th><th class="col-del"></th></tr></thead>
                <tbody id="ocrPairsBody">${rowsHtml(pairs)}</tbody>
              </table>
            </div>
            <div class="muted-note" style="margin-top:8px;">Tip: if the languages are the wrong way around, click <b>Swap columns</b>. You can also edit any word before adding.</div>
          ` : `
            <div class="empty-sets">No word pairs detected automatically. The text the reader could see is shown below — edit it, then click <b>Detect pairs from text</b> or <b>Smart split</b>.</div>
          `}
          <details class="ocr-raw-details" ${pairs.length ? '' : 'open'}>
            <summary>Show / edit detected text (what the reader saw)</summary>
            <textarea class="input ocr-raw" id="ocrRaw">${esc(rawText)}</textarea>
            <div style="margin-top:8px; display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <button type="button" class="btn btn-outline btn-sm" id="ocrParseRaw">Detect pairs from text</button>
              <button type="button" class="btn btn-soft btn-sm" id="ocrSmartSplit">Smart split</button>
              <span class="muted-note">Format: one pair per line, e.g. <code>apple - äpple</code></span>
            </div>
          </details>
        </div>
      </div>
    `;

    box.querySelector('#ocrHide').addEventListener('click', () => { box.style.display='none'; });
    box.querySelectorAll('.ocr-del').forEach(btn => btn.addEventListener('click', () => {
      btn.closest('tr').remove();
      const n = box.querySelectorAll('#ocrPairsBody tr').length;
      const addBtn = box.querySelector('#ocrAddPairs');
      if (addBtn) addBtn.textContent = `Add ${n} pairs`;
    }));
    const addBtn = box.querySelector('#ocrAddPairs');
    if (addBtn) addBtn.addEventListener('click', () => {
      const rowsEls = Array.from(box.querySelectorAll('#ocrPairsBody tr'));
      const picked = dedupePairs(rowsEls.map(tr => ({
        term: tr.querySelector('.ocr-term').value,
        translation: tr.querySelector('.ocr-trans').value
      })));
      if (!picked.length) { toast('No pairs to add. You can edit the detected text below.'); return; }
      mergePairs(picked);
      toast(`Added ${picked.length} pair${picked.length===1?'':'s'} from photo.`);
      box.style.display = 'none';
    });
    const swap = box.querySelector('#ocrSwap');
    if (swap) swap.addEventListener('click', () => {
      const rowsEls = Array.from(box.querySelectorAll('#ocrPairsBody tr'));
      rowsEls.forEach(tr => {
        const a = tr.querySelector('.ocr-term');
        const b = tr.querySelector('.ocr-trans');
        const tmp = a.value; a.value = b.value; b.value = tmp;
      });
      toast('Swapped columns.');
    });
    const parseRaw = box.querySelector('#ocrParseRaw');
    parseRaw.addEventListener('click', () => {
      const text = box.querySelector('#ocrRaw').value;
      const parsed = parseOcrPairs(text);
      renderOcrPreview({pairs: parsed.pairs, cleaned: parsed.cleaned, previewUrl});
      if (!parsed.pairs.length) toast('Still no pairs found. Try “Smart split” or put one pair per line.', 'warn');
      else toast(`Detected ${parsed.pairs.length} pairs from text.`);
    });
    const smartBtn = box.querySelector('#ocrSmartSplit');
    if (smartBtn) smartBtn.addEventListener('click', () => {
      const text = box.querySelector('#ocrRaw').value;
      const pairs = smartSplitText(text);
      renderOcrPreview({pairs, cleaned: normalizeOcrText(text), previewUrl});
      if (!pairs.length) toast('Could not auto-split yet. Try editing the text so each line has a word and its translation.', 'warn');
      else toast(`Smart-split found ${pairs.length} possible pairs. Review before adding.`);
    });
  }

  const AI_KEY_STORAGE = 'vocabdeck_ai_key';
  const getAiKey = () => { try { return localStorage.getItem(AI_KEY_STORAGE) || ''; } catch { return ''; } };
  const setAiKey = (v) => { try { if (v) localStorage.setItem(AI_KEY_STORAGE, v); else localStorage.removeItem(AI_KEY_STORAGE); } catch {} };

  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not load image.')); };
      img.src = url;
    });
  }

  async function fileToDataUrl(file, maxW=1600, quality=0.88) {
    const { img, url } = await loadImageElement(file);
    try {
      const scale = Math.min(1, maxW / img.width, 2200 / Math.max(1, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,w,h);
      ctx.drawImage(img, 0, 0, w, h);
      return { dataUrl: canvas.toDataURL('image/jpeg', quality), previewUrl: canvas.toDataURL('image/jpeg', 0.9) };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function runAiPhotoImport(file) {
    const status = $('#ocrStatus');
    const preview = $('#ocrPreview');
    status.style.display = 'block';
    preview.style.display = 'none';
    status.className = 'ocr-status busy';
    status.textContent = 'Checking local AI...';
    try {
      // Quick local-AI preflight (only when no cloud key is set)
      if (!getAiKey()) {
        try {
          const st = await api('/api/ai/status');
          const local = st.local || {};
          if (local.hosted) { return runOCR(file); }
          if (!local.available) {
            status.className = 'ocr-status warn';
            status.innerHTML = 'Local AI (Ollama) is not running. <br><span class="muted-note">Install Ollama, then run: <code>ollama pull llama3.2-vision</code> and start Ollama. After that, click “Read with AI (optional)”.</span>';
            return;
          }
          if (local.available && (!local.visionModels || local.visionModels.length === 0)) {
            status.className = 'ocr-status busy';
            status.innerHTML = 'Local Ollama is running, but no vision model was detected. Trying anyway... <span class="muted-note">If it fails, run: <code>ollama pull llama3.2-vision</code></span>';
          } else {
            status.textContent = 'Preparing photo for local AI...';
          }
        } catch (e) {
          status.textContent = 'Preparing photo for AI...';
        }
      } else {
        status.textContent = 'Preparing photo for AI...';
      }
      const { dataUrl, previewUrl } = await fileToDataUrl(file);
      status.textContent = 'AI is reading the word list...';
      const payload = {
        imageDataUrl: dataUrl,
        langA: (state.draft.langA || 'Language A').trim(),
        langB: (state.draft.langB || 'Language B').trim(),
        ocrText: '',
        apiKey: getAiKey()
      };
      const data = await api('/api/ai/extract', { method: 'POST', body: JSON.stringify(payload) });
      const pairs = dedupePairs((data.pairs || []).map(p => ({term: cleanWordToken(p.term), translation: cleanWordToken(p.translation)})))
        .filter(p => isLikelyPairText(p.term, p.translation));
      if (data.langA && (!state.draft.langA || ['English','Language A'].includes(state.draft.langA))) state.draft.langA = data.langA;
      if (data.langB && (!state.draft.langB || ['Swedish','Language B','Finnish'].includes(state.draft.langB))) state.draft.langB = data.langB;
      const langAEl = $('#langA'); const langBEl = $('#langB');
      if (langAEl) langAEl.value = state.draft.langA;
      if (langBEl) langBEl.value = state.draft.langB;
      const thA=$('#thLangA'), thB=$('#thLangB');
      if (thA) thA.textContent = state.draft.langA ? '('+state.draft.langA+')' : '';
      if (thB) thB.textContent = state.draft.langB ? '('+state.draft.langB+')' : '';

      const cleaned = pairs.map(p => `${p.term}\t${p.translation}`).join('\n');
      if (!pairs.length) {
        status.className = 'ocr-status warn';
        status.innerHTML = 'AI could not find clear word pairs. Try cropping closer to the list, or paste/edit the text manually.';
        renderOcrPreview({pairs: [], cleaned: '', previewUrl});
        return;
      }
      status.className = 'ocr-status ok';
      status.innerHTML = `AI found <b>${pairs.length}</b> possible word pair${pairs.length===1?'':'s'}. Review them below before adding. <span class="muted-note">(Check that left = ${esc(state.draft.langA)} and right = ${esc(state.draft.langB)}.)</span>`;
      renderOcrPreview({pairs, cleaned, previewUrl});
    } catch (err) {
      console.error(err);
      status.className = 'ocr-status warn';
      status.textContent = (err && err.message ? err.message : 'AI reading failed.') + ' You can still use Smart split or paste the words.';
    }
  }

  const TESS_LANG_CODES = {
    english: 'eng', finnish: 'fin', suomi: 'fin', swedish: 'swe', svenska: 'swe',
    german: 'deu', deutsch: 'deu', french: 'fra', francais: 'fra', spanish: 'spa',
    espanol: 'spa', italian: 'ita', portuguese: 'por', russian: 'rus', estonian: 'est',
    norwegian: 'nor', danish: 'dan', dutch: 'nld', polish: 'pol', turkish: 'tur',
    ukrainian: 'ukr', greek: 'ell', czech: 'ces', arabic: 'ara', japanese: 'jpn',
    korean: 'kor', chinese: 'chi_sim', hindi: 'hin', latin: 'lat'
  };

  function browserOcrLangs() {
    const codes = new Set(['eng']);
    for (const raw of [state.draft.langA, state.draft.langB]) {
      const key = String(raw || '').trim().toLowerCase();
      if (TESS_LANG_CODES[key]) codes.add(TESS_LANG_CODES[key]);
    }
    return Array.from(codes).slice(0, 3);
  }

  let tesseractLoader = null;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!tesseractLoader) {
      tesseractLoader = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
        script.async = true;
        script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('The browser photo reader did not start.'));
        script.onerror = () => reject(new Error('Could not load the browser photo reader. Check the internet connection.'));
        document.head.appendChild(script);
      }).catch((err) => { tesseractLoader = null; throw err; });
    }
    return tesseractLoader;
  }

  async function recognizeInBrowser(dataUrl, onProgress) {
    const Tesseract = await loadTesseract();
    const worker = await Tesseract.createWorker(browserOcrLangs(), 1, {
      logger: (m) => { if (onProgress && m) onProgress(m); },
      errorHandler: (err) => console.error('Photo reader:', err),
    });
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: '6',
        preserve_interword_spaces: '1',
      });
      const { data } = await worker.recognize(dataUrl);
      return (data && data.text) || '';
    } finally {
      try { await worker.terminate(); } catch {}
    }
  }

  async function runOCR(file) {
    const status = $('#ocrStatus');
    const preview = $('#ocrPreview');
    status.style.display = 'block';
    preview.style.display = 'none';
    status.className = 'ocr-status busy';
    status.textContent = 'Reading photo...';
    try {
      // Prefer server OCR on the laptop (no download). Hosted copies use the browser reader.
      const { dataUrl, previewUrl } = await fileToDataUrl(file);
      let data = null;
      let localError = null;
      try {
        data = await api('/api/ocr/extract', { method: 'POST', body: JSON.stringify({
          imageDataUrl: dataUrl,
          langA: (state.draft.langA || 'Language A').trim(),
          langB: (state.draft.langB || 'Language B').trim(),
        }) });
      } catch (e) {
        localError = e;
      }

      if (data && data.ok) {
        const rawText = (data.text || '').trim();
        const lines = rawText ? rawText.split(/\n+/).map(s=>s.trim()).filter(Boolean) : [];
        const pairs = dedupePairs((data.pairs || []).map(p => ({term: cleanWordToken(p.term), translation: cleanWordToken(p.translation)})))
          .filter(p => isLikelyPairText(p.term, p.translation));
        const cleaned = pairs.map(p => `${p.term}\t${p.translation}`).join('\n');
        if (!pairs.length) {
          status.className = 'ocr-status warn';
          status.innerHTML = `Local reader found <b>${lines.length}</b> text line${lines.length===1?'':'s'} but no clear word pairs. You can edit the detected text below, then click <b>Detect pairs from text</b> or <b>Smart split</b>.`;
          renderOcrPreview({pairs: [], cleaned: rawText, previewUrl, text: rawText});
          return;
        }
        status.className = 'ocr-status ok';
        status.innerHTML = `Local reader found <b>${pairs.length}</b> possible word pair${pairs.length===1?'':'s'} from ${lines.length} text line${lines.length===1?'':'s'}. Review before adding. <span class="muted-note">(It shows what it could read below.)</span>`;
        renderOcrPreview({pairs, cleaned, previewUrl, text: rawText});
        return;
      }

      // Server OCR unavailable (for example on the public site): read in the browser.
      status.textContent = 'Preparing the browser photo reader...';
      let browserText = '';
      try {
        browserText = await recognizeInBrowser(dataUrl, (m) => {
          const label = m.status;
          if (label === 'recognizing text') {
            status.textContent = `Reading photo... ${Math.round((m.progress || 0) * 100)}%`;
          } else if (label === 'loading language traineddata') {
            status.textContent = 'Loading language data (first time only)...';
          } else if (label === 'loading tesseract core') {
            status.textContent = 'Loading photo reader (first time only)...';
          } else if (label === 'initializing tesseract' || label === 'initializing api') {
            status.textContent = 'Starting photo reader...';
          }
        });
      } catch (browserError) {
        console.error(browserError);
        throw (localError || browserError);
      }

      const rawText = (browserText || '').trim();
      const parsed = parseOcrPairs(rawText);
      const lines = rawText ? rawText.split(/\n+/).map(s=>s.trim()).filter(Boolean) : [];
      const pairs = dedupePairs((parsed.pairs || []).map(p => ({term: cleanWordToken(p.term), translation: cleanWordToken(p.translation)})))
        .filter(p => isLikelyPairText(p.term, p.translation));
      const cleaned = pairs.map(p => `${p.term}\t${p.translation}`).join('\n');
      if (!pairs.length) {
        status.className = 'ocr-status warn';
        status.innerHTML = `Photo reader found <b>${lines.length}</b> text line${lines.length===1?'':'s'} but no clear word pairs. You can edit the detected text below, then click <b>Detect pairs from text</b> or <b>Smart split</b>.`;
        renderOcrPreview({pairs: [], cleaned: rawText, previewUrl, text: rawText});
        return;
      }
      status.className = 'ocr-status ok';
      status.innerHTML = `Photo reader found <b>${pairs.length}</b> possible word pair${pairs.length===1?'':'s'} from ${lines.length} text line${lines.length===1?'':'s'}. Review before adding. <span class="muted-note">(It shows what it could read below.)</span>`;
      renderOcrPreview({pairs, cleaned, previewUrl, text: rawText});
    } catch (err) {
      console.error(err);
      status.className = 'ocr-status warn';
      status.textContent = 'Photo reading failed: ' + (err && err.message ? err.message : 'Unknown error') + '. You can still paste or type the words.';
    }
  }

  async function saveDraft() {
    const err = $('#saveError');
    err.className = 'form-error'; err.textContent = '';
    const pairs = cleanDraftPairs();
    const payload = {
      title: state.draft.title.trim() || 'Untitled vocabulary',
      langA: state.draft.langA.trim() || 'Language A',
      langB: state.draft.langB.trim() || 'Language B',
      pairs,
    };
    if (pairs.length < 1) { err.textContent = 'Add at least one word pair before saving.'; err.className = 'form-error show'; return; }
    const btn = $('#saveSetBtn');
    btn.disabled = true; btn.textContent = 'Saving...';
    try {
      let data;
      if (state.draft.editingCode) {
        data = await api(`/api/sets/${encodeURIComponent(state.draft.editingCode)}/update`, { method: 'POST', body: JSON.stringify(payload) });
        toast('Set saved.');
        await loadMySets();
        // keep editing
        btn.disabled = false; btn.textContent = 'Save changes';
      } else {
        data = await api('/api/sets', { method: 'POST', body: JSON.stringify(payload) });
        state.draft.editingCode = data.code;
        $('#builderTitle').textContent = 'Edit vocabulary set';
        $('#builderSub').textContent = 'Update the words and save. The code stays the same.';
        btn.textContent = 'Save changes';
        btn.disabled = false;
        if (!$('#cancelEditBtn')) {
          const cancel = document.createElement('button');
          cancel.className = 'btn btn-ghost btn-sm';
          cancel.id = 'cancelEditBtn';
          cancel.textContent = 'Cancel edit';
          cancel.addEventListener('click', () => { state.draft = defaultDraft(); renderTeacherWorkspace(); toast('Edit cancelled.'); });
          document.querySelector('.builder-head').appendChild(cancel);
        }
        showShareModal(data.code, payload.title);
        await loadMySets();
      }
    } catch (e) {
      err.textContent = e.message; err.className = 'form-error show';
      btn.disabled = false; btn.textContent = state.draft.editingCode ? 'Save changes' : 'Save & get code';
    }
  }
  function showShareModal(code, title) {
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal">
        <div class="modal-icon">🎉</div>
        <h2>Your set is ready!</h2>
        <p class="modal-sub">Share this code with your pupils. They enter it on VocabDeck to practise <b>${esc(title || 'this set')}</b>.</p>
        <div class="share-code-box">
          <span class="share-code-label">Set code</span>
          <div class="share-code" id="shareCodeText">${esc(code)}</div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-primary" id="copyCodeBtn">${icon('copy')} Copy code</button>
          <a class="btn btn-outline" href="#/set/${encodeURIComponent(code)}" id="openSetBtn">Open set</a>
        </div>
        <button class="modal-close" id="closeModal" aria-label="Close">&times;</button>
      </div>
    `;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    modal.querySelector('#closeModal').addEventListener('click', close);
    modal.querySelector('#copyCodeBtn').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(code); toast('Code copied!'); }
      catch { fallbackCopy(code); }
    });
    modal.querySelector('#openSetBtn').addEventListener('click', close);
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Code copied!'); } catch { toast('Could not copy. Code: ' + text); }
    ta.remove();
  }

  async function loadMySets() {
    const box = $('#mySetsList');
    if (!box) return;
    box.innerHTML = '<div class="muted-note">Loading...</div>';
    try {
      const data = await api('/api/my-sets');
      const sets = data.sets || [];
      if (!sets.length) {
        box.innerHTML = '<div class="empty-sets">No sets yet. Create your first one on the left.</div>';
        return;
      }
      box.innerHTML = sets.map(s => `
        <div class="my-set-item">
          <button class="my-set-main" data-open="${esc(s.code)}" title="Open set">
            <div class="my-set-top">
              <span class="my-set-code">${esc(s.code)}</span>
              <span class="my-set-count">${s.count} words</span>
            </div>
            <div class="my-set-title">${esc(s.title)}</div>
            <div class="my-set-meta">${esc(s.lang_a)} &rarr; ${esc(s.lang_b)}</div>
          </button>
          <div class="my-set-actions">
            <button class="icon-btn" data-edit="${esc(s.code)}" title="Edit">${icon('write')}</button>
            <button class="icon-btn" data-copy="${esc(s.code)}" title="Copy code">${icon('copy')}</button>
            <button class="icon-btn danger" data-del="${esc(s.code)}" title="Delete">${icon('trash')}</button>
          </div>
        </div>
      `).join('');

      box.querySelectorAll('[data-open]').forEach(btn => btn.addEventListener('click', () => setHash('/set/' + encodeURIComponent(btn.dataset.open))));
      box.querySelectorAll('[data-copy]').forEach(btn => btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try { await navigator.clipboard.writeText(btn.dataset.copy); toast('Code copied!'); } catch { fallbackCopy(btn.dataset.copy); }
      }));
      box.querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          const data = await api('/api/sets/' + encodeURIComponent(btn.dataset.edit));
          const s = data.set;
          state.draft = {
            title: s.title, langA: s.langA, langB: s.langB,
            pairs: s.pairs.length ? s.pairs.map(p => ({term:p.term, translation:p.translation})) : [{term:'',translation:''}],
            editingCode: s.code,
          };
          renderTeacherWorkspace();
          window.scrollTo({top:0, behavior:'smooth'});
          toast('Editing ' + s.code);
        } catch (err) { toast(err.message, 'error'); }
      }));
      box.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const code = btn.dataset.del;
        if (!confirm(`Delete set ${code}? This cannot be undone.`)) return;
        try {
          await api('/api/sets/' + encodeURIComponent(code) + '/delete', { method: 'POST', body: '{}' });
          toast('Set deleted.');
          if (state.draft.editingCode === code) state.draft = defaultDraft();
          loadMySets();
          if (state.draft.editingCode === null) { /* nothing */ }
        } catch (err) { toast(err.message, 'error'); }
      }));
    } catch (e) {
      box.innerHTML = `<div class="form-error show">${esc(e.message)}</div>`;
    }
  }
  // ---------- SET / PRACTICE ----------
  async function renderSet(route) {
    navActive('home');
    app.innerHTML = `
      <div class="loading-page">
        <div class="spinner"></div>
        <p>Loading vocabulary set...</p>
      </div>
    `;
    try {
      const data = await api('/api/sets/' + encodeURIComponent(route.code));
      state.currentSet = data.set;
      saveRecent(data.set);
      renderSetView(route.mode || 'list');
    } catch (e) {
      app.innerHTML = `
        <div class="loading-page">
          <div class="not-found-icon">?</div>
          <h2>Set not found</h2>
          <p class="muted-note" style="max-width:420px;text-align:center;">${esc(e.message)} Check the code and try again.</p>
          <a class="btn btn-primary" href="#/" style="margin-top:14px;">Go back</a>
        </div>
      `;
    }
  }

  function renderSetView(mode) {
    const set = state.currentSet;
    if (!set) return;
    const pairs = set.pairs || [];
    const modeNames = {
      list: 'Word list',
      flashcards: 'Flashcards',
      write: 'Write',
      quiz: 'Quiz',
      match: 'Match',
    };
    navActive('home');
    app.innerHTML = `
      <div class="set-page">
        <div class="set-topbar">
          <div class="set-topbar-left">
            <a class="back-link" href="#/">${icon('back')} All sets</a>
            <div class="set-heading">
              <div class="set-heading-row">
                <h1>${esc(set.title)}</h1>
                <span class="set-code-pill">${esc(set.code)}</span>
              </div>
              <p class="set-sub">${pairs.length} word${pairs.length===1?'':'s'} &middot; ${esc(set.langA)} &rarr; ${esc(set.langB)} &middot; practise at your own pace</p>
            </div>
          </div>
          <div class="set-topbar-right">
            <button class="btn btn-outline btn-sm" id="copySetCodeBtn">${icon('copy')} Copy code</button>
          </div>
        </div>

        <div class="mode-tabs" role="tablist" aria-label="Practice mode">
          ${modeTab('list', 'Word list', icon('list'), mode)}
          ${modeTab('flashcards', 'Flashcards', icon('cards'), mode)}
          ${modeTab('write', 'Write', icon('write'), mode)}
          ${modeTab('quiz', 'Quiz', icon('quiz'), mode)}
          ${modeTab('match', 'Match', icon('match'), mode)}
        </div>

        <div class="mode-panel panel" id="modePanel"></div>
      </div>
    `;

    $('#copySetCodeBtn').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(set.code); toast('Code copied!'); } catch { fallbackCopy(set.code); }
    });
    $$('.mode-tab').forEach(btn => btn.addEventListener('click', () => {
      setHash(`/set/${encodeURIComponent(set.code)}/${btn.dataset.mode}`);
    }));

    const panel = $('#modePanel');
    if (pairs.length === 0) {
      panel.innerHTML = `<div class="empty-mode"><p>This set has no words yet.</p></div>`;
      return;
    }
    if (mode === 'flashcards') renderFlashcards(panel, set);
    else if (mode === 'write') renderWrite(panel, set);
    else if (mode === 'quiz') renderQuiz(panel, set);
    else if (mode === 'match') renderMatch(panel, set);
    else renderList(panel, set);
  }

  function modeTab(mode, label, svg, active) {
    return `<button class="mode-tab ${active===mode?'active':''}" data-mode="${mode}" role="tab" aria-selected="${active===mode?'true':'false'}">
      <span class="mode-tab-icon" aria-hidden="true">${svg}</span><span>${label}</span>
    </button>`;
  }
  // ---------- WORD LIST ----------
  function renderList(panel, set) {
    const pairs = set.pairs;
    let dir = 'ab'; // a->b
    let q = '';
    panel.innerHTML = `
      <div class="mode-inner">
        <div class="mode-head">
          <div>
            <h2>Word list</h2>
            <p>Browse all the words before you practise. You can shuffle or search.</p>
          </div>
          <div class="mode-head-actions">
            <div class="dir-toggle">
              <label class="dir-label">Show</label>
              <select class="select select-sm" id="listDir">
                <option value="ab">${esc(set.langA)} → ${esc(set.langB)}</option>
                <option value="ba">${esc(set.langB)} → ${esc(set.langA)}</option>
              </select>
            </div>
            <button class="btn btn-outline btn-sm" id="shuffleList">Shuffle</button>
          </div>
        </div>
        <div class="list-tools">
          <input class="input" id="listSearch" type="search" placeholder="Search a word..." />
          <span class="muted-note" id="listCount"></span>
        </div>
        <div class="word-table-wrap">
          <table class="word-table">
            <thead><tr><th class="col-num">#</th><th id="thA">${esc(set.langA)}</th><th id="thB">${esc(set.langB)}</th></tr></thead>
            <tbody id="listBody"></tbody>
          </table>
        </div>
      </div>
    `;
    let items = pairs.map((p, i) => ({...p, i}));
    function draw() {
      const query = norm(q);
      const filtered = items.filter(p => !query || norm(p.term).includes(query) || norm(p.translation).includes(query));
      $('#listCount').textContent = `${filtered.length} / ${pairs.length} words`;
      const aLabel = dir === 'ab' ? set.langA : set.langB;
      const bLabel = dir === 'ab' ? set.langB : set.langA;
      $('#thA').textContent = aLabel;
      $('#thB').textContent = bLabel;
      $('#listBody').innerHTML = filtered.map((p, idx) => {
        const left = dir === 'ab' ? p.term : p.translation;
        const right = dir === 'ab' ? p.translation : p.term;
        return `<tr><td class="col-num">${idx+1}</td><td class="word-cell">${esc(left)}</td><td class="word-cell">${esc(right)}</td></tr>`;
      }).join('') || `<tr><td colspan="3" class="empty-row">No words match that search.</td></tr>`;
    }
    $('#listSearch').addEventListener('input', (e) => { q = e.target.value; draw(); });
    $('#listDir').addEventListener('change', (e) => { dir = e.target.value; draw(); });
    $('#shuffleList').addEventListener('click', () => { items = shuffle(items); draw(); });
    draw();
  }
  // ---------- FLASHCARDS ----------
  function renderFlashcards(panel, set) {
    const pairs = set.pairs;
    let dir = 'ab';
    let queue = [];
    let index = 0;
    let flipped = false;
    let known = 0;
    let again = 0;
    let pile = []; // {p, knew}

    panel.innerHTML = `
      <div class="mode-inner">
        <div class="mode-head">
          <div>
            <h2>Flashcards</h2>
            <p>Look at the word, think of the answer, then flip the card.</p>
          </div>
          <div class="mode-head-actions">
            <div class="dir-toggle">
              <label class="dir-label">Direction</label>
              <select class="select select-sm" id="fcDir">
                <option value="ab">${esc(set.langA)} → ${esc(set.langB)}</option>
                <option value="ba">${esc(set.langB)} → ${esc(set.langA)}</option>
                <option value="mix">Mix both</option>
              </select>
            </div>
            <button class="btn btn-outline btn-sm" id="fcRestart">Restart</button>
          </div>
        </div>

        <div class="fc-progress">
          <div class="fc-progress-bar"><div class="fc-progress-fill" id="fcFill"></div></div>
          <div class="fc-progress-stats">
            <span id="fcPos">0 / 0</span>
            <span class="stat-good" id="fcKnown">0 knew</span>
            <span class="stat-bad" id="fcAgain">0 again</span>
          </div>
        </div>

        <div class="fc-stage">
          <button class="fc-card" id="fcCard" aria-label="Flip card">
            <div class="fc-card-inner" id="fcInner">
              <div class="fc-face fc-front">
                <div class="fc-face-label" id="fcFrontLabel"></div>
                <div class="fc-word" id="fcFrontWord"></div>
                <div class="fc-hint">Click to flip</div>
              </div>
              <div class="fc-face fc-back">
                <div class="fc-face-label" id="fcBackLabel"></div>
                <div class="fc-word" id="fcBackWord"></div>
                <div class="fc-hint">Did you know it?</div>
              </div>
            </div>
          </button>
        </div>

        <div class="fc-actions" id="fcActions">
          <button class="btn btn-danger fc-btn" id="fcNo">I didn't know</button>
          <button class="btn btn-outline fc-btn" id="fcFlip">Flip</button>
          <button class="btn btn-primary fc-btn" id="fcYes">I knew this</button>
        </div>
        <div class="fc-keyboard muted-note">Tip: press <kbd>Space</kbd> to flip, <kbd>1</kbd> for "didn't know", <kbd>2</kbd> for "knew".</div>
        <div id="fcDone" class="fc-done" style="display:none"></div>
      </div>
    `;

    function buildQueue() {
      queue = shuffle(pairs.map(p => ({...p})));
      index = 0; flipped = false; known = 0; again = 0; pile = [];
    }
    function current() { return queue[index]; }
    function cardDir() {
      if (dir === 'ab') return 'ab';
      if (dir === 'ba') return 'ba';
      return Math.random() < 0.5 ? 'ab' : 'ba';
    }
    // attach a direction to each card for mix mode consistency
    function ensureDir() { if (current() && !current()._dir) current()._dir = cardDir(); return current() ? current()._dir : 'ab'; }

    function renderCard() {
      const done = index >= queue.length;
      $('#fcDone').style.display = done ? 'block' : 'none';
      $('.fc-stage').style.display = done ? 'none' : 'flex';
      $('#fcActions').style.display = done ? 'none' : 'flex';
      $('.fc-keyboard').style.display = done ? 'block' : 'block';
      const total = queue.length || 1;
      const pos = Math.min(index + (done?0:1), queue.length);
      $('#fcPos').textContent = `${done ? queue.length : pos} / ${queue.length}`;
      $('#fcKnown').textContent = `${known} knew`;
      $('#fcAgain').textContent = `${again} again`;
      $('#fcFill').style.width = (queue.length ? (index / queue.length * 100) : 0) + '%';
      if (done) {
        const totalAnswered = known + again;
        const pct = totalAnswered ? Math.round(known / totalAnswered * 100) : 0;
        const msg = pct === 100 ? 'Perfect! You knew every word.' : pct >= 70 ? 'Nice work! A few more rounds and you’ll have them.' : 'Good start. Try again to lock them in.';
        $('#fcDone').innerHTML = `
          <div class="done-card">
            <div class="done-emoji">${pct === 100 ? '🌟' : pct >= 70 ? '👏' : '💪'}</div>
            <h3>Round complete</h3>
            <p class="done-msg">${msg}</p>
            <div class="done-stats">
              <div class="done-stat"><span class="done-stat-num good">${known}</span><span class="done-stat-label">Knew</span></div>
              <div class="done-stat"><span class="done-stat-num bad">${again}</span><span class="done-stat-label">Need practice</span></div>
              <div class="done-stat"><span class="done-stat-num">${pct}%</span><span class="done-stat-label">Score</span></div>
            </div>
            <div class="done-actions">
              <button class="btn btn-primary" id="fcRestart2">Practise again</button>
              ${again > 0 ? '<button class="btn btn-outline" id="fcPracticeMissed">Practise missed words</button>' : ''}
            </div>
          </div>`;
        $('#fcRestart2').addEventListener('click', () => { buildQueue(); renderCard(); });
        const pm = $('#fcPracticeMissed');
        if (pm) pm.addEventListener('click', () => {
          const missed = pile.filter(x => !x.knew).map(x => ({term:x.p.term, translation:x.p.translation}));
          queue = shuffle(missed);
          index = 0; flipped = false; known = 0; again = 0; pile = [];
          renderCard();
        });
        return;
      }
      const p = current();
      const d = ensureDir();
      const front = d === 'ab' ? p.term : p.translation;
      const back = d === 'ab' ? p.translation : p.term;
      const frontLang = d === 'ab' ? set.langA : set.langB;
      const backLang = d === 'ab' ? set.langB : set.langA;
      $('#fcFrontLabel').textContent = frontLang;
      $('#fcBackLabel').textContent = backLang;
      $('#fcFrontWord').textContent = front;
      $('#fcBackWord').textContent = back;
      flipped = false;
      $('#fcInner').classList.remove('flipped');
    }

    function flip() {
      if (index >= queue.length) return;
      flipped = !flipped;
      $('#fcInner').classList.toggle('flipped', flipped);
    }
    function answer(knew) {
      if (index >= queue.length) return;
      const p = current();
      pile.push({p, knew});
      if (knew) known++; else again++;
      // if didn't know, re-queue it a bit later
      if (!knew) {
        const copy = {term:p.term, translation:p.translation, _dir: p._dir};
        const insertAt = Math.min(queue.length, index + 3 + Math.floor(Math.random()*2));
        queue.splice(insertAt, 0, copy);
      }
      index++;
      renderCard();
    }

    $('#fcCard').addEventListener('click', flip);
    $('#fcFlip').addEventListener('click', flip);
    $('#fcNo').addEventListener('click', () => answer(false));
    $('#fcYes').addEventListener('click', () => answer(true));
    $('#fcRestart').addEventListener('click', () => { buildQueue(); renderCard(); });
    $('#fcDir').addEventListener('change', (e) => { dir = e.target.value; buildQueue(); renderCard(); });

    const keyHandler = (e) => {
      if (!document.body.contains(panel)) { document.removeEventListener('keydown', keyHandler); return; }
      if (e.target.closest('input,textarea,select')) return;
      if (e.code === 'Space') { e.preventDefault(); flip(); }
      if (e.key === '1') answer(false);
      if (e.key === '2') answer(true);
    };
    document.addEventListener('keydown', keyHandler);

    buildQueue();
    renderCard();
  }
  // ---------- WRITE MODE ----------
  function renderWrite(panel, set) {
    const pairs = set.pairs;
    let dir = 'ab';
    let queue = [];
    let index = 0;
    let score = 0;
    let wrong = 0;
    let answered = false;
    let mistakes = [];

    panel.innerHTML = `
      <div class="mode-inner">
        <div class="mode-head">
          <div>
            <h2>Write</h2>
            <p>Type the translation. Spelling counts &mdash; but don't worry about capital letters.</p>
          </div>
          <div class="mode-head-actions">
            <div class="dir-toggle">
              <label class="dir-label">Direction</label>
              <select class="select select-sm" id="wrDir">
                <option value="ab">${esc(set.langA)} → ${esc(set.langB)}</option>
                <option value="ba">${esc(set.langB)} → ${esc(set.langA)}</option>
                <option value="mix">Mix both</option>
              </select>
            </div>
            <button class="btn btn-outline btn-sm" id="wrRestart">Restart</button>
          </div>
        </div>

        <div class="fc-progress">
          <div class="fc-progress-bar"><div class="fc-progress-fill" id="wrFill"></div></div>
          <div class="fc-progress-stats">
            <span id="wrPos">0 / 0</span>
            <span class="stat-good" id="wrScore">0 correct</span>
            <span class="stat-bad" id="wrWrong">0 wrong</span>
          </div>
        </div>

        <div id="wrArea" class="write-area">
          <div class="write-card">
            <div class="write-prompt-label" id="wrPromptLabel"></div>
            <div class="write-prompt" id="wrPrompt"></div>
            <div class="write-answer-row">
              <input class="input input-lg write-input" id="wrInput" type="text" placeholder="Type the answer..." autocomplete="off" spellcheck="false" />
              <button class="btn btn-primary" id="wrCheck">Check</button>
            </div>
            <div id="wrFeedback" class="write-feedback"></div>
            <div class="write-actions">
              <button class="btn btn-ghost btn-sm" id="wrHint">Show hint</button>
              <button class="btn btn-ghost btn-sm" id="wrSkip">Skip</button>
            </div>
          </div>
        </div>
        <div id="wrDone" class="fc-done" style="display:none"></div>
      </div>
    `;

    function build() {
      queue = shuffle(pairs.map(p => ({...p, _dir: dir === 'mix' ? (Math.random()<0.5?'ab':'ba') : dir})));
      index = 0; score = 0; wrong = 0; answered = false; mistakes = [];
    }
    function current() { return queue[index]; }
    function curDir() { const c=current(); return c ? c._dir : (dir==='ba'?'ba':'ab'); }
    function promptOf(p) { const d = curDir(); return d==='ab'?p.term:p.translation; }
    function answerOf(p) { const d = curDir(); return d==='ab'?p.translation:p.term; }
    function promptLang() { const d=curDir(); return d==='ab'?set.langA:set.langB; }
    function answerLang() { const d=curDir(); return d==='ab'?set.langB:set.langA; }

    function renderQ() {
      const done = index >= queue.length;
      $('#wrArea').style.display = done ? 'none' : 'block';
      $('#wrDone').style.display = done ? 'block' : 'none';
      $('#wrPos').textContent = `${Math.min(index + (done?0:1), queue.length)} / ${queue.length}`;
      $('#wrScore').textContent = `${score} correct`;
      $('#wrWrong').textContent = `${wrong} wrong`;
      $('#wrFill').style.width = (queue.length ? (index/queue.length*100) : 0) + '%';
      if (done) {
        const total = score + wrong;
        const pct = total ? Math.round(score/total*100) : 0;
        $('#wrDone').innerHTML = `
          <div class="done-card">
            <div class="done-emoji">${pct===100?'🌟':pct>=70?'👏':'💪'}</div>
            <h3>${pct===100?'Perfect!':pct>=70?'Well done!':'Keep practising!'}</h3>
            <p class="done-msg">You got ${score} out of ${total} right.</p>
            <div class="done-stats">
              <div class="done-stat"><span class="done-stat-num good">${score}</span><span class="done-stat-label">Correct</span></div>
              <div class="done-stat"><span class="done-stat-num bad">${wrong}</span><span class="done-stat-label">Wrong</span></div>
              <div class="done-stat"><span class="done-stat-num">${pct}%</span><span class="done-stat-label">Score</span></div>
            </div>
            ${mistakes.length ? `<div class="missed-list"><h4>Words to practise</h4>${mistakes.slice(0,12).map(m=>`<div class="missed-item"><span>${esc(m.prompt)}</span><span class="missed-arrow">&rarr;</span><span class="missed-answer">${esc(m.answer)}</span></div>`).join('')}</div>` : ''}
            <div class="done-actions">
              <button class="btn btn-primary" id="wrRestart2">Try again</button>
              ${mistakes.length ? '<button class="btn btn-outline" id="wrRetryMissed">Practise missed only</button>' : ''}
            </div>
          </div>`;
        $('#wrRestart2').addEventListener('click', () => { build(); renderQ(); });
        const rm = $('#wrRetryMissed');
        if (rm) rm.addEventListener('click', () => {
          queue = shuffle(mistakes.map(m => ({term:m.term, translation:m.translation, _dir:m._dir})));
          index=0;score=0;wrong=0;answered=false;mistakes=[];
          renderQ();
        });
        return;
      }
      const p = current();
      $('#wrPromptLabel').textContent = `Write in ${answerLang()}`;
      $('#wrPrompt').textContent = promptOf(p);
      $('#wrInput').value = '';
      $('#wrInput').disabled = false;
      $('#wrInput').className = 'input input-lg write-input';
      $('#wrFeedback').innerHTML = '';
      $('#wrFeedback').className = 'write-feedback';
      $('#wrCheck').textContent = 'Check';
      $('#wrCheck').className = 'btn btn-primary';
      answered = false;
      setTimeout(() => $('#wrInput').focus(), 50);
    }

    function acceptableAnswers(p) {
      const a = answerOf(p);
      // allow alternatives separated by / or , or ; or " or "
      return a.split(/\s*\/\s*|\s*;\s*|\s*\bor\b\s*|\s*,\s*/).map(norm).filter(Boolean);
    }

    function check() {
      if (index >= queue.length) return;
      const inp = $('#wrInput');
      if (!answered) {
        const val = norm(inp.value);
        if (!val) { inp.focus(); return; }
        const p = current();
        const ok = acceptableAnswers(p).includes(val);
        answered = true;
        inp.disabled = true;
        if (ok) {
          score++;
          inp.classList.add('is-correct');
          $('#wrFeedback').className = 'write-feedback good';
          $('#wrFeedback').innerHTML = `<span class="fb-icon">✓</span> Correct!`;
        } else {
          wrong++;
          mistakes.push({term:p.term, translation:p.translation, _dir:curDir(), prompt:promptOf(p), answer:answerOf(p)});
          inp.classList.add('is-wrong');
          $('#wrFeedback').className = 'write-feedback bad';
          $('#wrFeedback').innerHTML = `<span class="fb-icon">✗</span> The answer is <b>${esc(answerOf(p))}</b>`;
        }
        $('#wrScore').textContent = `${score} correct`;
        $('#wrWrong').textContent = `${wrong} wrong`;
        $('#wrCheck').textContent = index === queue.length - 1 ? 'See results' : 'Next';
        $('#wrCheck').className = 'btn btn-primary';
        $('#wrCheck').focus();
      } else {
        index++;
        renderQ();
      }
    }

    $('#wrCheck').addEventListener('click', check);
    $('#wrInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); check(); }
    });
    $('#wrHint').addEventListener('click', () => {
      if (index >= queue.length || answered) return;
      const ans = answerOf(current());
      const hint = ans.length <= 2 ? ans[0] + '…' : ans.slice(0, Math.ceil(ans.length * 0.35)) + '…';
      $('#wrFeedback').className = 'write-feedback hint';
      $('#wrFeedback').innerHTML = `Hint: <b>${esc(hint)}</b>`;
      $('#wrInput').focus();
    });
    $('#wrSkip').addEventListener('click', () => {
      if (index >= queue.length) return;
      if (!answered) {
        const p = current();
        wrong++;
        mistakes.push({term:p.term, translation:p.translation, _dir:curDir(), prompt:promptOf(p), answer:answerOf(p)});
        answered = true;
        $('#wrInput').disabled = true;
        $('#wrInput').classList.add('is-wrong');
        $('#wrFeedback').className = 'write-feedback bad';
        $('#wrFeedback').innerHTML = `<span class="fb-icon">→</span> Skipped. The answer is <b>${esc(answerOf(p))}</b>`;
        $('#wrScore').textContent = `${score} correct`;
        $('#wrWrong').textContent = `${wrong} wrong`;
        $('#wrCheck').textContent = index === queue.length - 1 ? 'See results' : 'Next';
        $('#wrCheck').focus();
      } else {
        index++; renderQ();
      }
    });
    $('#wrRestart').addEventListener('click', () => { build(); renderQ(); });
    $('#wrDir').addEventListener('change', (e) => { dir = e.target.value; build(); renderQ(); });

    build(); renderQ();
  }
  // ---------- QUIZ ----------
  function renderQuiz(panel, set) {
    const pairs = set.pairs;
    let dir = 'ab';
    let qType = 'mixed'; // mcq | type | mixed
    let count = Math.min(10, pairs.length);
    let questions = [];
    let qi = 0;
    let score = 0;
    let answered = false;
    let mistakes = [];

    panel.innerHTML = `
      <div class="mode-inner">
        <div id="quizSetup" class="quiz-setup">
          <h2>Quiz</h2>
          <p>Test yourself with quick questions. Pick a quiz type and how many questions you want.</p>
          <div class="setup-grid">
            <div class="setup-group">
              <label>Quiz type</label>
              <div class="option-pills" id="qTypePills">
                <button class="pill active" data-qtype="mixed">Mixed</button>
                <button class="pill" data-qtype="mcq">Multiple choice</button>
                <button class="pill" data-qtype="type">Type the answer</button>
              </div>
            </div>
            <div class="setup-group">
              <label>Direction</label>
              <div class="option-pills" id="qDirPills">
                <button class="pill active" data-qdir="ab">${esc(set.langA)} → ${esc(set.langB)}</button>
                <button class="pill" data-qdir="ba">${esc(set.langB)} → ${esc(set.langA)}</button>
                <button class="pill" data-qdir="mix">Mix both</button>
              </div>
            </div>
            <div class="setup-group">
              <label>Number of questions</label>
              <div class="option-pills" id="qCountPills">
                ${[5,10,15,20].map(n => `<button class="pill ${n===count?'active':''}" data-qcount="${n}">${n}</button>`).join('')}
                <button class="pill" data-qcount="all">All (${pairs.length})</button>
              </div>
            </div>
            <div class="setup-group">
              <label>What you'll practise</label>
              <div class="muted-note" style="padding:10px 0;">${pairs.length} words available. ${pairs.length < 4 ? 'Add more words for multiple choice options.' : 'Multiple choice uses 4 options.'}</div>
            </div>
          </div>
          <div class="start-row">
            <button class="btn btn-primary" id="startQuizBtn">Start quiz</button>
            <span class="muted-note">You’ll see your score at the end.</span>
          </div>
        </div>

        <div id="quizArea" class="quiz-area" style="display:none">
          <div class="quiz-top">
            <div class="quiz-progress-text" id="qProg"></div>
            <div class="quiz-score-text" id="qScore"></div>
          </div>
          <div class="fc-progress" style="margin-bottom:18px;"><div class="fc-progress-bar"><div class="fc-progress-fill" id="qFill"></div></div></div>
          <div class="quiz-question-card" id="qCard"></div>
        </div>

        <div id="quizDone" class="fc-done" style="display:none"></div>
      </div>
    `;

    // setup handlers
    panel.querySelectorAll('[data-qtype]').forEach(btn => btn.addEventListener('click', () => {
      panel.querySelectorAll('[data-qtype]').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active'); qType = btn.dataset.qtype;
    }));
    panel.querySelectorAll('[data-qdir]').forEach(btn => btn.addEventListener('click', () => {
      panel.querySelectorAll('[data-qdir]').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active'); dir = btn.dataset.qdir;
    }));
    panel.querySelectorAll('[data-qcount]').forEach(btn => btn.addEventListener('click', () => {
      panel.querySelectorAll('[data-qcount]').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      count = btn.dataset.qcount === 'all' ? pairs.length : Number(btn.dataset.qcount);
    }));

    function buildQuestions() {
      const pool = shuffle(pairs.slice());
      const n = Math.min(count, pool.length);
      const picked = pool.slice(0, n);
      questions = picked.map(p => {
        const d = dir === 'mix' ? (Math.random()<0.5?'ab':'ba') : dir;
        const kind = qType === 'mixed' ? (Math.random()<0.5 ? 'mcq' : 'type') : qType;
        const prompt = d==='ab' ? p.term : p.translation;
        const answer = d==='ab' ? p.translation : p.term;
        const promptLang = d==='ab' ? set.langA : set.langB;
        const answerLang = d==='ab' ? set.langB : set.langA;
        // build options for mcq
        let options = [];
        if (kind === 'mcq') {
          const others = shuffle(pairs.filter(x => norm(x.translation) !== norm(p.translation) || norm(x.term) !== norm(p.term)))
            .map(x => d==='ab' ? x.translation : x.term)
            .filter(v => norm(v) !== norm(answer));
          const uniq = [];
          const seen = new Set([norm(answer)]);
          for (const o of others) { const k=norm(o); if(!seen.has(k)){seen.add(k); uniq.push(o);} }
          options = shuffle([answer, ...uniq.slice(0,3)]);
          // if not enough options, fall back to type
        }
        const actualKind = (kind === 'mcq' && options.length < 2) ? 'type' : kind;
        return {p, d, kind: actualKind, prompt, answer, promptLang, answerLang, options};
      });
      qi = 0; score = 0; answered = false; mistakes = [];
    }

    function renderQ() {
      const done = qi >= questions.length;
      $('#quizSetup').style.display = 'none';
      $('#quizArea').style.display = done ? 'none' : 'block';
      $('#quizDone').style.display = done ? 'block' : 'none';
      if (done) {
        const total = questions.length;
        const pct = total ? Math.round(score/total*100) : 0;
        $('#quizDone').innerHTML = `
          <div class="done-card">
            <div class="done-emoji">${pct===100?'🏆':pct>=70?'🌟':pct>=40?'👍':'💪'}</div>
            <h3>Quiz finished!</h3>
            <p class="done-msg">You scored ${score} out of ${total} (${pct}%).</p>
            <div class="done-stats">
              <div class="done-stat"><span class="done-stat-num good">${score}</span><span class="done-stat-label">Correct</span></div>
              <div class="done-stat"><span class="done-stat-num bad">${total-score}</span><span class="done-stat-label">Wrong</span></div>
              <div class="done-stat"><span class="done-stat-num">${pct}%</span><span class="done-stat-label">Score</span></div>
            </div>
            ${mistakes.length ? `<div class="missed-list"><h4>Review these</h4>${mistakes.map(m=>`<div class="missed-item"><span>${esc(m.prompt)}</span><span class="missed-arrow">&rarr;</span><span class="missed-answer">${esc(m.answer)}</span></div>`).join('')}</div>` : ''}
            <div class="done-actions">
              <button class="btn btn-primary" id="quizAgain">New quiz</button>
              <button class="btn btn-outline" id="quizRetryMissed" ${mistakes.length?'':'style="display:none"'}>Retry missed</button>
            </div>
          </div>`;
        $('#quizAgain').addEventListener('click', () => {
          $('#quizDone').style.display='none';
          $('#quizSetup').style.display='block';
        });
        const rm = $('#quizRetryMissed');
        if (rm) rm.addEventListener('click', () => {
          const ms = mistakes.slice();
          questions = ms.map(m => {
            const opts = shuffle([m.answer, ...shuffle(pairs.map(x=>m.d==='ab'?x.translation:x.term).filter(v=>norm(v)!==norm(m.answer))).filter((v,i,a)=>a.findIndex(z=>norm(z)===norm(v))===i).slice(0,3)]);
            const kind = (m.kind==='mcq' && opts.length>=2) ? 'mcq' : 'type';
            return {...m, options: opts, kind};
          });
          qi=0;score=0;answered=false;mistakes=[];
          renderQ();
        });
        return;
      }
      const q = questions[qi];
      $('#qProg').textContent = `Question ${qi+1} of ${questions.length}`;
      $('#qScore').textContent = `Score: ${score}`;
      $('#qFill').style.width = (qi/questions.length*100) + '%';
      answered = false;

      if (q.kind === 'mcq') {
        $('#qCard').innerHTML = `
          <div class="q-label">${esc(q.promptLang)} → ${esc(q.answerLang)}</div>
          <div class="q-prompt">${esc(q.prompt)}</div>
          <div class="q-context">Choose the correct translation.</div>
          <div class="q-options">
            ${q.options.map((opt,i)=>`<button class="q-option" data-opt="${i}">${esc(opt)}</button>`).join('')}
          </div>
          <div class="q-feedback" id="qFeedback"></div>
          <div class="q-next-row"><button class="btn btn-primary" id="qNext" style="display:none">Next</button></div>
        `;
        const opts = $$('.q-option', $('#qCard'));
        opts.forEach(btn => btn.addEventListener('click', () => {
          if (answered) return;
          answered = true;
          const chosen = q.options[Number(btn.dataset.opt)];
          const ok = norm(chosen) === norm(q.answer);
          opts.forEach(b => {
            b.disabled = true;
            const val = q.options[Number(b.dataset.opt)];
            if (norm(val) === norm(q.answer)) b.classList.add('correct');
            else if (b === btn) b.classList.add('wrong');
            else b.classList.add('dim');
          });
          const fb = $('#qFeedback');
          if (ok) { score++; fb.className='q-feedback good'; fb.textContent = 'Correct!'; }
          else { mistakes.push(q); fb.className='q-feedback bad'; fb.textContent = `Not quite. The answer is “${q.answer}”.`; }
          $('#qScore').textContent = `Score: ${score}`;
          const next = $('#qNext');
          next.style.display = 'inline-flex';
          next.textContent = qi === questions.length - 1 ? 'See results' : 'Next';
          next.focus();
        }));
        $('#qNext').addEventListener('click', () => { qi++; renderQ(); });
      } else {
        $('#qCard').innerHTML = `
          <div class="q-label">${esc(q.promptLang)} → ${esc(q.answerLang)}</div>
          <div class="q-prompt">${esc(q.prompt)}</div>
          <div class="q-context">Type the translation.</div>
          <div class="q-input-row">
            <input class="input input-lg" id="qInput" type="text" placeholder="Your answer..." autocomplete="off" spellcheck="false" />
            <button class="btn btn-primary" id="qCheck">Check</button>
          </div>
          <div class="q-feedback" id="qFeedback"></div>
          <div class="q-next-row"><button class="btn btn-primary" id="qNext" style="display:none">Next</button></div>
        `;
        const inp = $('#qInput');
        const check = () => {
          if (answered) { qi++; renderQ(); return; }
          const val = norm(inp.value);
          if (!val) { inp.focus(); return; }
          answered = true;
          const ok = acceptable(q.answer, val);
          inp.disabled = true;
          const fb = $('#qFeedback');
          if (ok) { score++; inp.classList.add('is-correct'); fb.className='q-feedback good'; fb.textContent='Correct!'; }
          else { mistakes.push(q); inp.classList.add('is-wrong'); fb.className='q-feedback bad'; fb.textContent = `The answer is “${q.answer}”.`; }
          $('#qScore').textContent = `Score: ${score}`;
          $('#qCheck').textContent = qi === questions.length - 1 ? 'See results' : 'Next';
          $('#qCheck').removeEventListener('click', check);
          $('#qCheck').addEventListener('click', () => { qi++; renderQ(); });
          $('#qCheck').focus();
        };
        $('#qCheck').addEventListener('click', check);
        inp.addEventListener('keydown', (e) => { if (e.key==='Enter') { e.preventDefault(); check(); } });
        setTimeout(()=>inp.focus(), 50);
      }
    }

    function acceptable(answer, value) {
      return answer.split(/\s*\/\s*|\s*;\s*|\s*\bor\b\s*|\s*,\s*/).map(norm).filter(Boolean).includes(value);
    }

    $('#startQuizBtn').addEventListener('click', () => {
      if (pairs.length < 1) { toast('This set has no words.'); return; }
      buildQuestions();
      renderQ();
    });
  }
  // ---------- MATCH ----------
  function renderMatch(panel, set) {
    const allPairs = set.pairs;
    let dir = 'ab';
    let roundPairs = [];
    let left = [];
    let right = [];
    let selectedLeft = null;
    let selectedRight = null;
    let matched = new Set();
    let wrongFlash = null;
    let attempts = 0;
    let solved = 0;
    let startTime = null;

    panel.innerHTML = `
      <div class="mode-inner">
        <div class="match-top">
          <div>
            <h2>Match</h2>
            <p>Match each word with its translation. Pick one from each column.</p>
          </div>
          <div class="mode-head-actions">
            <div class="dir-toggle">
              <label class="dir-label">Direction</label>
              <select class="select select-sm" id="mDir">
                <option value="ab">${esc(set.langA)} → ${esc(set.langB)}</option>
                <option value="ba">${esc(set.langB)} → ${esc(set.langA)}</option>
              </select>
            </div>
            <button class="btn btn-outline btn-sm" id="mRestart">New round</button>
          </div>
        </div>
        <div class="match-stats">
          <span id="mSolved">0 / 0 matched</span>
          <span id="mAttempts">0 tries</span>
        </div>
        <div class="match-area" style="margin-top:16px;">
          <div class="match-grid">
            <div class="match-col">
              <div class="match-col-title" id="mLeftTitle"></div>
              <div id="mLeft"></div>
            </div>
            <div class="match-col">
              <div class="match-col-title" id="mRightTitle"></div>
              <div id="mRight"></div>
            </div>
          </div>
          <div class="match-done" id="mDone">
            <span id="mDoneText"></span>
            <button class="btn btn-primary btn-sm" id="mAgain">Play again</button>
          </div>
        </div>
      </div>
    `;

    function newRound() {
      const n = Math.min(6, allPairs.length);
      roundPairs = shuffle(allPairs).slice(0, n).map((p, i) => ({...p, id: String(i)}));
      left = shuffle(roundPairs.map(p => ({ id: p.id, text: dir==='ab' ? p.term : p.translation })));
      right = shuffle(roundPairs.map(p => ({ id: p.id, text: dir==='ab' ? p.translation : p.term })));
      selectedLeft = null; selectedRight = null; matched = new Set(); wrongFlash = null; attempts = 0; solved = 0; startTime = Date.now();
      $('#mLeftTitle').textContent = dir==='ab' ? set.langA : set.langB;
      $('#mRightTitle').textContent = dir==='ab' ? set.langB : set.langA;
      draw();
    }

    function draw() {
      $('#mSolved').textContent = `${solved} / ${roundPairs.length} matched`;
      $('#mAttempts').textContent = `${attempts} ${attempts===1?'try':'tries'}`;
      const done = solved === roundPairs.length && roundPairs.length > 0;
      $('#mDone').className = 'match-done' + (done ? ' show' : '');
      if (done) {
        const secs = Math.max(1, Math.round((Date.now()-startTime)/1000));
        $('#mDoneText').textContent = `All matched in ${attempts} tries (${secs}s). Nice!`;
      }

      const leftBox = $('#mLeft');
      leftBox.innerHTML = left.map(item => {
        const isMatched = matched.has(item.id);
        const isSel = selectedLeft === item.id;
        const isWrong = wrongFlash && wrongFlash.left === item.id;
        return `<button class="match-tile ${isMatched?'matched':''} ${isSel?'selected':''} ${isWrong?'wrong':''}" data-left="${esc(item.id)}" ${isMatched?'disabled':''}>${esc(item.text)}</button>`;
      }).join('');
      const rightBox = $('#mRight');
      rightBox.innerHTML = right.map(item => {
        const isMatched = matched.has(item.id);
        const isSel = selectedRight === item.id;
        const isWrong = wrongFlash && wrongFlash.right === item.id;
        return `<button class="match-tile ${isMatched?'matched':''} ${isSel?'selected':''} ${isWrong?'wrong':''}" data-right="${esc(item.id)}" ${isMatched?'disabled':''}>${esc(item.text)}</button>`;
      }).join('');

      leftBox.querySelectorAll('[data-left]').forEach(btn => btn.addEventListener('click', () => {
        if (matched.has(btn.dataset.left)) return;
        selectedLeft = btn.dataset.left;
        wrongFlash = null;
        tryMatch();
      }));
      rightBox.querySelectorAll('[data-right]').forEach(btn => btn.addEventListener('click', () => {
        if (matched.has(btn.dataset.right)) return;
        selectedRight = btn.dataset.right;
        wrongFlash = null;
        tryMatch();
      }));
    }

    function tryMatch() {
      if (!selectedLeft || !selectedRight) { draw(); return; }
      attempts++;
      if (selectedLeft === selectedRight) {
        matched.add(selectedLeft);
        solved++;
        selectedLeft = null; selectedRight = null; wrongFlash = null;
        draw();
      } else {
        wrongFlash = { left: selectedLeft, right: selectedRight };
        const l = selectedLeft, r = selectedRight;
        selectedLeft = null; selectedRight = null;
        draw();
        setTimeout(() => { if (wrongFlash && wrongFlash.left === l && wrongFlash.right === r) { wrongFlash = null; draw(); } }, 650);
      }
    }

    $('#mRestart').addEventListener('click', newRound);
    $('#mAgain').addEventListener('click', newRound);
    $('#mDir').addEventListener('change', (e) => { dir = e.target.value; newRound(); });
    newRound();
  }
  // ---------- BOOT ----------
  async function boot() {
    try {
      const data = await api('/api/me');
      state.teacher = data.teacher;
    } catch { state.teacher = null; }
    renderTeacherBadge();
    window.addEventListener('hashchange', route);
    route();
  }

  function route() {
    try {
      state.route = parseRoute();
      const r = state.route;
      if (r.name === 'teacher') renderTeacher();
      else if (r.name === 'set') renderSet(r);
      else renderHome();
      window.scrollTo({top: 0, behavior: 'instant'});
    } catch (e) {
      console.error(e);
      const app = $('#app');
      if (app) app.innerHTML = `<div class="panel panel-pad" style="max-width:760px;margin:24px auto;"><h2 style="margin:0 0 8px;font-family:Fraunces,serif;">Something went wrong</h2><p class="muted-note">${esc(e && e.message ? e.message : String(e))}</p><p class="muted-note">Try a hard refresh (Ctrl+Shift+R). If opened as a file, use <b>http://localhost:5173</b> instead.</p></div>`;
    }
  }

  boot();
})();
