// VocabDeck API on Cloudflare Workers + D1.
// Mirrors the Python server's JSON API so the same frontend works unchanged.

const COOKIE_NAME = 'vocabdeck_session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const PBKDF2_ITERATIONS = 10000;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        console.error('API error:', err && err.stack ? err.stack : err);
        return json({ error: 'Server error' }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

async function readJson(request) {
  try {
    const text = await request.text();
    if (!text) return {};
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function now() {
  return new Date().toISOString();
}

function getCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const p = part.trim();
    if (p.startsWith(name + '=')) return p.slice(name.length + 1);
  }
  return null;
}

function sessionCookie(token, url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}${secure}`;
}

function expiredCookie(url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomCode(length) {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  let out = '';
  for (const b of buf) out += CODE_CHARS[b % CODE_CHARS.length];
  return out;
}

async function hashPassword(password, salt) {
  salt = salt || randomHex(16);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  const hash = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
  return { hash, salt };
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function currentTeacher(request, env) {
  const token = getCookie(request, COOKIE_NAME);
  if (!token) return null;
  return env.DB
    .prepare('SELECT t.id, t.email FROM sessions s JOIN teachers t ON t.id=s.teacher_id WHERE s.token=?')
    .bind(token)
    .first();
}

function cleanToken(value) {
  let s = String(value ?? '').trim();
  s = s.replace(/^[-*•\u2022]+\s*/, '').trim();
  s = s.replace(/^(\d{1,3})[.)\]]\s+(?=[A-Za-zÀ-ÿÄÖÅäöå])/, '').trim();
  s = s.replace(/\s+/g, ' ').replace(/^[\s\-:;|]+|[\s\-:;|]+$/g, '');
  return s;
}

function cleanPairs(pairs) {
  const out = [];
  const seen = new Set();
  for (const p of Array.isArray(pairs) ? pairs : []) {
    if (!p || typeof p !== 'object') continue;
    const term = cleanToken(p.term);
    const translation = cleanToken(p.translation);
    if (!term || !translation) continue;
    if (term.length > 120 || translation.length > 120) continue;
    const key = term.toLowerCase() + '\u0000' + translation.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ term, translation });
  }
  return out;
}

async function makeCode(env) {
  for (let i = 0; i < 200; i++) {
    const code = 'VD-' + randomCode(4);
    const existing = await env.DB.prepare('SELECT 1 AS x FROM sets WHERE code=?').bind(code).first();
    if (!existing) return code;
  }
  return 'VD-' + randomHex(3).toUpperCase();
}

async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method;

  if (method === 'GET') {
    if (path === '/api/health') {
      return json({ ok: true, name: 'VocabDeck', hosted: true, serverOcr: false });
    }

    if (path === '/api/me') {
      const teacher = await currentTeacher(request, env);
      return json({ teacher: teacher || null });
    }

    if (path === '/api/my-sets') {
      const teacher = await currentTeacher(request, env);
      if (!teacher) return json({ error: 'Login required' }, 401);
      const result = await env.DB.prepare(
        `SELECT s.code, s.title, s.lang_a, s.lang_b, s.created_at, s.updated_at,
          (SELECT COUNT(*) FROM pairs p WHERE p.set_id=s.id) AS count
         FROM sets s WHERE s.teacher_id=? ORDER BY s.updated_at DESC`,
      ).bind(teacher.id).all();
      return json({ sets: result.results || [] });
    }

    if (path === '/api/ai/status') {
      return json({
        ok: true,
        local: { available: false, hosted: true, models: [], visionModels: [], recommended: 'llama3.2-vision' },
      });
    }

    if (path.startsWith('/api/sets/')) {
      const code = path.split('/').filter(Boolean).pop().toUpperCase().trim();
      const set = await env.DB.prepare(
        'SELECT id, code, title, lang_a, lang_b, created_at, updated_at, teacher_id FROM sets WHERE UPPER(code)=?',
      ).bind(code).first();
      if (!set) return json({ error: 'Vocabulary set not found' }, 404);
      const pairs = await env.DB.prepare(
        'SELECT term, translation FROM pairs WHERE set_id=? ORDER BY pos, id',
      ).bind(set.id).all();
      const teacher = await currentTeacher(request, env);
      return json({
        set: {
          code: set.code,
          title: set.title,
          langA: set.lang_a,
          langB: set.lang_b,
          createdAt: set.created_at,
          updatedAt: set.updated_at,
          pairs: (pairs.results || []).map((p) => ({ term: p.term, translation: p.translation })),
          isOwner: Boolean(teacher && teacher.id === set.teacher_id),
        },
      });
    }

    return json({ error: 'Not found' }, 404);
  }

  if (method === 'POST' || method === 'PUT' || method === 'DELETE') {
    const body = await readJson(request);
    if (body === null) return json({ error: 'Invalid JSON' }, 400);

    if (path === '/api/register') {
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return json({ error: 'Please enter a valid email address.' }, 400);
      }
      if (password.length < 6) {
        return json({ error: 'Password must be at least 6 characters.' }, 400);
      }
      const existing = await env.DB.prepare('SELECT id FROM teachers WHERE email=?').bind(email).first();
      if (existing) {
        return json({ error: 'An account with this email already exists. Try logging in.' }, 409);
      }
      const { hash, salt } = await hashPassword(password);
      let inserted;
      try {
        inserted = await env.DB.prepare(
          'INSERT INTO teachers(email,password_hash,salt,created_at) VALUES (?,?,?,?)',
        ).bind(email, hash, salt, now()).run();
      } catch (err) {
        return json({ error: 'An account with this email already exists. Try logging in.' }, 409);
      }
      const teacherId = inserted.meta.last_row_id;
      const token = randomHex(24);
      await env.DB.prepare('INSERT INTO sessions(token,teacher_id,created_at) VALUES (?,?,?)')
        .bind(token, teacherId, now())
        .run();
      return json(
        { ok: true, teacher: { id: teacherId, email } },
        200,
        { 'Set-Cookie': sessionCookie(token, url) },
      );
    }

    if (path === '/api/login') {
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const row = await env.DB.prepare(
        'SELECT id, email, password_hash, salt FROM teachers WHERE email=?',
      ).bind(email).first();
      if (!row) return json({ error: 'Wrong email or password.' }, 401);
      const { hash } = await hashPassword(password, row.salt);
      if (!safeEqual(hash, row.password_hash)) {
        return json({ error: 'Wrong email or password.' }, 401);
      }
      const token = randomHex(24);
      await env.DB.prepare('INSERT INTO sessions(token,teacher_id,created_at) VALUES (?,?,?)')
        .bind(token, row.id, now())
        .run();
      return json(
        { ok: true, teacher: { id: row.id, email: row.email } },
        200,
        { 'Set-Cookie': sessionCookie(token, url) },
      );
    }

    if (path === '/api/logout') {
      const token = getCookie(request, COOKIE_NAME);
      if (token) {
        await env.DB.prepare('DELETE FROM sessions WHERE token=?').bind(token).run();
      }
      return json({ ok: true }, 200, { 'Set-Cookie': expiredCookie(url) });
    }

    if (path === '/api/ocr/extract') {
      const teacher = await currentTeacher(request, env);
      if (!teacher) return json({ error: 'Login required' }, 401);
      return json(
        { error: 'Server photo reading is not available on this site. The browser will read the photo instead.' },
        501,
      );
    }

    if (path === '/api/ai/extract' || path === '/api/ai/status') {
      return json({ error: 'AI photo reading is only available when VocabDeck runs on your own computer.' }, 501);
    }

    if (path === '/api/sets') {
      const teacher = await currentTeacher(request, env);
      if (!teacher) return json({ error: 'Login required' }, 401);
      const title = String(body.title ?? '').trim() || 'Untitled vocabulary';
      const langA = String(body.langA ?? '').trim() || 'Language A';
      const langB = String(body.langB ?? '').trim() || 'Language B';
      const pairs = cleanPairs(body.pairs);
      if (pairs.length < 1) return json({ error: 'Add at least one word pair.' }, 400);
      const code = await makeCode(env);
      const ts = now();
      const inserted = await env.DB.prepare(
        'INSERT INTO sets(code,title,lang_a,lang_b,teacher_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
      ).bind(code, title, langA, langB, teacher.id, ts, ts).run();
      const setId = inserted.meta.last_row_id;
      const statements = pairs.map((p, i) =>
        env.DB.prepare('INSERT INTO pairs(set_id,term,translation,pos) VALUES (?,?,?,?)')
          .bind(setId, p.term, p.translation, i),
      );
      if (statements.length) await env.DB.batch(statements);
      return json({
        ok: true,
        code,
        set: { code, title, langA, langB, count: pairs.length },
      });
    }

    if (path.startsWith('/api/sets/') && path.endsWith('/update')) {
      const code = path.split('/')[3].toUpperCase().trim();
      const teacher = await currentTeacher(request, env);
      if (!teacher) return json({ error: 'Login required' }, 401);
      const set = await env.DB.prepare('SELECT id, teacher_id FROM sets WHERE UPPER(code)=?').bind(code).first();
      if (!set) return json({ error: 'Set not found' }, 404);
      if (set.teacher_id !== teacher.id) return json({ error: 'Not your set' }, 403);
      const title = String(body.title ?? '').trim() || 'Untitled vocabulary';
      const langA = String(body.langA ?? '').trim() || 'Language A';
      const langB = String(body.langB ?? '').trim() || 'Language B';
      const pairs = cleanPairs(body.pairs);
      if (pairs.length < 1) return json({ error: 'Add at least one word pair.' }, 400);
      const statements = [
        env.DB.prepare('UPDATE sets SET title=?, lang_a=?, lang_b=?, updated_at=? WHERE id=?')
          .bind(title, langA, langB, now(), set.id),
        env.DB.prepare('DELETE FROM pairs WHERE set_id=?').bind(set.id),
        ...pairs.map((p, i) =>
          env.DB.prepare('INSERT INTO pairs(set_id,term,translation,pos) VALUES (?,?,?,?)')
            .bind(set.id, p.term, p.translation, i),
        ),
      ];
      await env.DB.batch(statements);
      return json({ ok: true, code });
    }

    if (path.startsWith('/api/sets/') && path.endsWith('/delete')) {
      const code = path.split('/')[3].toUpperCase().trim();
      const teacher = await currentTeacher(request, env);
      if (!teacher) return json({ error: 'Login required' }, 401);
      const set = await env.DB.prepare('SELECT id, teacher_id FROM sets WHERE UPPER(code)=?').bind(code).first();
      if (!set) return json({ error: 'Set not found' }, 404);
      if (set.teacher_id !== teacher.id) return json({ error: 'Not your set' }, 403);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM pairs WHERE set_id=?').bind(set.id),
        env.DB.prepare('DELETE FROM sets WHERE id=?').bind(set.id),
      ]);
      return json({ ok: true });
    }

    return json({ error: 'Not found' }, 404);
  }

  return json({ error: 'Not found' }, 404);
}
