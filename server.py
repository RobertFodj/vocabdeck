#!/usr/bin/env python3
import json
import os
import sqlite3
import hashlib
import secrets
import string
import re
import base64
import io
import html
import ctypes
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from datetime import datetime
try:
    from PIL import Image, ImageOps, ImageEnhance, ImageFilter
except Exception:
    Image = None
    ImageOps = ImageEnhance = ImageFilter = None

try:
    import psycopg2
    from psycopg2.extras import RealDictCursor
except Exception:
    psycopg2 = None
    RealDictCursor = None

BASE = os.path.dirname(os.path.abspath(__file__))
DB = os.environ.get('VOCABDECK_DB') or os.path.join(BASE, 'vocabdeck.db')
DATABASE_URL = (os.environ.get('DATABASE_URL') or '').strip()
STATIC = os.path.join(BASE, 'static')
PORT = int(os.environ.get('PORT', '5173'))
HOST = os.environ.get('HOST', '0.0.0.0')

SQLITE_SCHEMA = '''
    CREATE TABLE IF NOT EXISTS teachers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        teacher_id INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS sets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        lang_a TEXT NOT NULL DEFAULT 'Language A',
        lang_b TEXT NOT NULL DEFAULT 'Language B',
        teacher_id INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS pairs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        set_id INTEGER NOT NULL,
        term TEXT NOT NULL,
        translation TEXT NOT NULL,
        pos INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY(set_id) REFERENCES sets(id) ON DELETE CASCADE
    );
'''

PG_SCHEMA = '''
    CREATE TABLE IF NOT EXISTS teachers (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sets (
        id SERIAL PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        lang_a TEXT NOT NULL DEFAULT 'Language A',
        lang_b TEXT NOT NULL DEFAULT 'Language B',
        teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pairs (
        id SERIAL PRIMARY KEY,
        set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
        term TEXT NOT NULL,
        translation TEXT NOT NULL,
        pos INTEGER NOT NULL DEFAULT 0
    );
'''

class PgCursor:
    def __init__(self, cur=None, lastrowid=None, rows=None):
        self._cur = cur
        self.lastrowid = lastrowid
        self._rows = rows
    def fetchone(self):
        if self._rows is not None:
            return self._rows.pop(0) if self._rows else None
        return self._cur.fetchone() if self._cur else None
    def fetchall(self):
        if self._rows is not None:
            rows = self._rows
            self._rows = []
            return rows
        return self._cur.fetchall() if self._cur else []

class PgConn:
    """Small sqlite3-like wrapper around psycopg2 (used when DATABASE_URL is set)."""
    def __init__(self, url):
        if psycopg2 is None:
            raise RuntimeError('psycopg2 is not installed; cannot use DATABASE_URL')
        if url.startswith('postgres://'):
            url = 'postgresql://' + url[len('postgres://'):]
        self.conn = psycopg2.connect(url)
        self.conn.autocommit = False
    def execute(self, sql, params=()):
        s = sql.replace('?', '%s')
        if re.match(r'^\s*INSERT\s+INTO\s+(teachers|sets)\b', s, re.I) and 'RETURNING' not in s.upper():
            s = s.rstrip().rstrip(';') + ' RETURNING id'
            cur = self.conn.cursor(cursor_factory=RealDictCursor)
            cur.execute(s, params)
            row = cur.fetchone()
            cur.close()
            return PgCursor(lastrowid=(row['id'] if row else None), rows=[])
        cur = self.conn.cursor(cursor_factory=RealDictCursor)
        cur.execute(s, params)
        return PgCursor(cur=cur)
    def executescript(self, script):
        for stmt in script.split(';'):
            if stmt.strip():
                self.execute(stmt)
    def commit(self):
        self.conn.commit()
    def close(self):
        self.conn.close()

def db():
    if DATABASE_URL:
        return PgConn(DATABASE_URL)
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys=ON')
    return conn

def init_db():
    conn = db()
    if DATABASE_URL:
        conn.executescript(PG_SCHEMA)
    else:
        conn.executescript(SQLITE_SCHEMA)
    conn.commit()
    conn.close()

def now(): return datetime.utcnow().isoformat() + 'Z'

def hash_pw(password, salt=None):
    salt = salt or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt.encode('utf-8'), 120000).hex()
    return h, salt

def make_code(conn):
    chars = string.ascii_uppercase + string.digits
    chars = chars.replace('O','').replace('0','').replace('I','').replace('1','').replace('L','')
    for _ in range(200):
        code = 'VD-' + ''.join(secrets.choice(chars) for _ in range(4))
        exists = conn.execute('SELECT 1 FROM sets WHERE code=?', (code,)).fetchone()
        if not exists:
            return code
    return 'VD-' + secrets.token_hex(3).upper()

def json_body(handler):
    length = int(handler.headers.get('Content-Length', 0))
    raw = handler.rfile.read(length) if length else b''
    if not raw:
        return {}
    return json.loads(raw.decode('utf-8'))

def get_cookie(handler, name):
    cookie = handler.headers.get('Cookie', '')
    for part in cookie.split(';'):
        part = part.strip()
        if part.startswith(name + '='):
            return part[len(name)+1:]
    return None

def current_teacher(handler, conn):
    token = get_cookie(handler, 'vocabdeck_session')
    if not token:
        return None
    row = conn.execute('SELECT t.id, t.email FROM sessions s JOIN teachers t ON t.id=s.teacher_id WHERE s.token=?', (token,)).fetchone()
    return dict(row) if row else None

def send_json(handler, status, data, headers=None):
    body = json.dumps(data).encode('utf-8')
    handler.send_response(status)
    handler.send_header('Content-Type', 'application/json; charset=utf-8')
    handler.send_header('Content-Length', str(len(body)))
    handler.send_header('Cache-Control', 'no-store')
    if headers:
        for k,v in headers.items():
            handler.send_header(k, v)
    handler.end_headers()
    handler.wfile.write(body)

def send_file(handler, path):
    if not os.path.isfile(path):
        return False
    ext = os.path.splitext(path)[1].lower()
    types = {
        '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
        '.js':'application/javascript; charset=utf-8', '.svg':'image/svg+xml',
        '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg',
        '.ico':'image/x-icon', '.json':'application/json; charset=utf-8',
        '.webmanifest':'application/manifest+json'
    }
    ctype = types.get(ext, 'application/octet-stream')
    data = open(path, 'rb').read()
    handler.send_response(200)
    handler.send_header('Content-Type', ctype)
    handler.send_header('Content-Length', str(len(data)))
    # dev-friendly: avoid stale app code/CSS causing blank screen
    if ext in ('.html', '.css', '.js', '.svg', '.json', '.webmanifest'):
        handler.send_header('Cache-Control', 'no-store')
    else:
        handler.send_header('Cache-Control', 'public, max-age=3600')
    handler.end_headers()
    handler.wfile.write(data)
    return True

def _find_tessdata():
    candidates = [
        '/usr/share/tesseract/tessdata',
        '/usr/share/tesseract-ocr/5/tessdata',
        '/usr/share/tesseract-ocr/4.00/tessdata',
        '/usr/share/tessdata',
        '/usr/local/share/tessdata',
    ]
    for path in candidates:
        if os.path.isfile(os.path.join(path, 'eng.traineddata')):
            return path
    return '/usr/share/tesseract/tessdata'

def _load_tesseract():
    # Use system libtesseract via ctypes (open-source). Works without pip packages.
    lib_path = os.environ.get('VOCABDECK_TESSERACT_LIB') or ''
    candidates = [lib_path] if lib_path else []
    candidates += [
        '/usr/lib64/libtesseract.so.5.5', '/usr/lib64/libtesseract.so.5', '/usr/lib64/libtesseract.so.4',
        '/usr/lib/x86_64-linux-gnu/libtesseract.so.5', '/usr/lib/x86_64-linux-gnu/libtesseract.so.4',
        'libtesseract.so.5', 'libtesseract.so'
    ]
    lib = None
    for name in candidates:
        if not name:
            continue
        try:
            lib = ctypes.CDLL(name)
            break
        except Exception:
            continue
    if lib is None:
        raise RuntimeError('Tesseract library not found')
    # signatures
    lib.TessBaseAPICreate.restype = ctypes.c_void_p
    lib.TessBaseAPIInit3.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_char_p]
    lib.TessBaseAPIInit3.restype = ctypes.c_int
    lib.TessBaseAPISetImage.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int]
    lib.TessBaseAPIGetUTF8Text.argtypes = [ctypes.c_void_p]
    lib.TessBaseAPIGetUTF8Text.restype = ctypes.c_void_p
    lib.TessBaseAPIGetHOCRText.argtypes = [ctypes.c_void_p, ctypes.c_int]
    lib.TessBaseAPIGetHOCRText.restype = ctypes.c_void_p
    lib.TessBaseAPIDelete.argtypes = [ctypes.c_void_p]
    lib.TessDeleteText.argtypes = [ctypes.c_void_p]
    lib.TessBaseAPISetPageSegMode.argtypes = [ctypes.c_void_p, ctypes.c_int]
    lib.TessBaseAPISetVariable.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_char_p]
    lib.TessBaseAPISetVariable.restype = ctypes.c_int
    return lib

def _tesseract_available():
    try:
        _load_tesseract()
        return True
    except Exception:
        return False

def _image_from_data_url(image_data_url):
    if not image_data_url:
        raise ValueError('Missing image')
    m = re.match(r'^data:image/[\w.+-]+;base64,(.+)$', image_data_url, flags=re.S)
    raw = base64.b64decode(m.group(1) if m else image_data_url)
    img = Image.open(io.BytesIO(raw))
    # normalize
    try:
        from PIL import ImageOps
        img = ImageOps.exif_transpose(img)
    except Exception:
        pass
    if img.mode not in ('RGB','L'):
        img = img.convert('RGB')
    return img

def _preprocess_for_tesseract(img):
    # Simple, dependency-free preprocessing with Pillow for better OCR on photos.
    from PIL import ImageOps, ImageEnhance, ImageFilter
    img = img.convert('L')
    # upscale small images
    w,h = img.size
    scale = 1
    if max(w,h) < 1400:
        scale = 2
    elif max(w,h) < 900:
        scale = 3
    if scale != 1:
        img = img.resize((w*scale, h*scale), Image.LANCZOS)
    img = ImageOps.autocontrast(img)
    img = ImageEnhance.Contrast(img).enhance(1.8)
    img = ImageEnhance.Sharpness(img).enhance(2.0)
    # light denoise
    img = img.filter(ImageFilter.MedianFilter(size=3))
    # binarize (adaptive-ish by global threshold after autocontrast)
    # choose threshold via histogram median
    hist = img.histogram()
    total = sum(hist)
    accum = 0
    thresh = 160
    for i, c in enumerate(hist):
        accum += c
        if accum >= total/2:
            thresh = min(200, max(120, i))
            break
    img = img.point(lambda p: 255 if p > thresh else 0)
    return img

def _parse_hocr_words(hocr):
    # Extract words with bounding boxes from hOCR.
    words = []
    # spans like: <span class='ocrx_word' id='word_1_1' title='bbox 10 20 30 40; x_wconf 95'>apple</span>
    for m in re.finditer(r"<span[^>]*class='[^']*ocrx_word[^']*'[^>]*title='([^']+)'[^>]*>(.*?)</span>", hocr, flags=re.S|re.I):
        title = m.group(1)
        text = re.sub(r'<[^>]+>', '', m.group(2))
        text = html.unescape(text).strip()
        if not text:
            continue
        bm = re.search(r'bbox\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)', title)
        if not bm:
            continue
        x1,y1,x2,y2 = map(int, bm.groups())
        conf_m = re.search(r'x_wconf\s+([0-9.]+)', title)
        conf = float(conf_m.group(1)) if conf_m else 0.0
        # ignore very low-confidence junk
        if conf and conf < 25 and len(text) <= 2:
            continue
        words.append({'text': text, 'x1':x1,'y1':y1,'x2':x2,'y2':y2,'conf':conf})
    return words

def _group_words_into_lines(words, y_tol=None):
    if not words:
        return []
    words = sorted(words, key=lambda w: ((w['y1']+w['y2'])/2, w['x1']))
    heights = [max(1, w['y2']-w['y1']) for w in words]
    med_h = sorted(heights)[len(heights)//2]
    tol = y_tol if y_tol is not None else max(6, med_h * 0.6)
    lines = []
    for w in words:
        yc = (w['y1']+w['y2'])/2
        placed = False
        for line in lines:
            ly = sum((x['y1']+x['y2'])/2 for x in line) / len(line)
            if abs(yc - ly) <= tol:
                line.append(w); placed = True; break
        if not placed:
            lines.append([w])
    # sort lines by y, words by x
    out = []
    for line in lines:
        line.sort(key=lambda w: w['x1'])
        y1=min(w['y1'] for w in line); y2=max(w['y2'] for w in line)
        out.append({'y1':y1,'y2':y2,'words':line, 'text':' '.join(w['text'] for w in line).strip()})
    out.sort(key=lambda l: (l['y1'], l['words'][0]['x1'] if l['words'] else 0))
    return out

def _split_line_two_columns(line, global_split_x=None):
    words = line.get('words', [])
    if len(words) < 2:
        return None

    # If we have a global split x (learned from whole image), use it.
    if global_split_x is not None:
        left = [w for w in words if ((w['x1']+w['x2'])/2) < global_split_x]
        right = [w for w in words if ((w['x1']+w['x2'])/2) >= global_split_x]
        if left and right:
            a = ' '.join(w['text'] for w in left).strip()
            b = ' '.join(w['text'] for w in right).strip()
            if a and b:
                return (a,b)

    gaps = []
    for i in range(len(words)-1):
        gap = words[i+1]['x1'] - words[i]['x2']
        gaps.append((gap, i))
    if not gaps:
        return None
    line_left = min(w['x1'] for w in words)
    line_right = max(w['x2'] for w in words)
    mid = (line_left + line_right) / 2
    widths = [max(1, w['x2']-w['x1']) for w in words]
    med_w = sorted(widths)[len(widths)//2]
    line_width = max(1, line_right - line_left)
    ranked = sorted(gaps, key=lambda gi: (-(gi[0]), abs(((words[gi[1]]['x2'] + words[gi[1]+1]['x1'])/2) - mid)))
    gap, idx = ranked[0]
    threshold = max(12, med_w * 0.6, line_width * 0.06)

    # Special case: exactly 2 words -> split even on small gap (common in vocab photos)
    if len(words) == 2:
        left = words[0]['text'].strip()
        right = words[1]['text'].strip()
        if left and right:
            return (left, right)

    if gap < threshold:
        # fallback: try split into 2 roughly equal word-count halves when there are >=2 words
        if len(words) >= 4:
            mid_idx = len(words)//2 - 1
            left = ' '.join(w['text'] for w in words[:mid_idx+1]).strip()
            right = ' '.join(w['text'] for w in words[mid_idx+1:]).strip()
            if left and right:
                return (left, right)
        return None

    left = ' '.join(w['text'] for w in words[:idx+1]).strip()
    right = ' '.join(w['text'] for w in words[idx+1:]).strip()
    if not left or not right:
        return None
    return (left, right)

def _detect_global_split_x(lines):
    # Learn a common column boundary from lines that clearly have 2+ clusters.
    candidates = []
    for line in lines:
        words = line.get('words', [])
        if len(words) < 2:
            continue
        gaps = []
        for i in range(len(words)-1):
            gap = words[i+1]['x1'] - words[i]['x2']
            midx = (words[i]['x2'] + words[i+1]['x1']) / 2
            gaps.append((gap, midx, i))
        if not gaps:
            continue
        gap, midx, idx = max(gaps, key=lambda x: x[0])
        widths = [max(1,w['x2']-w['x1']) for w in words]
        med_w = sorted(widths)[len(widths)//2]
        line_width = max(1, max(w['x2'] for w in words) - min(w['x1'] for w in words))
        if gap >= max(18, med_w*0.8, line_width*0.08):
            # only keep plausible two-side splits
            left_count = idx+1
            right_count = len(words)-left_count
            if left_count>=1 and right_count>=1:
                candidates.append(midx)
    if len(candidates) < 2:
        return None
    # use median split point
    candidates.sort()
    return candidates[len(candidates)//2]

def _pairs_from_ocr_lines(lines):
    pairs = []
    # 1) try explicit delimiter in line text
    for line in lines:
        text = line['text'].strip()
        if not text: continue
        m = re.match(r'^(.+?)\s*(?:=|:|;|–|—|\t|\s-\s+)\s+(.+)$', text)
        if m:
            a,b = m.group(1).strip(), m.group(2).strip()
            if a and b:
                pairs.append({'term':a,'translation':b})
    if len(pairs) >= 2:
        return pairs

    # 2) geometry: two-column split by big x gap (learn global split first)
    global_split_x = _detect_global_split_x(lines)
    geo = []
    for line in lines:
        text = line['text'].strip()
        if not text: continue
        split = _split_line_two_columns(line, global_split_x=global_split_x)
        if split:
            a,b = split
            if a and b:
                geo.append({'term':a,'translation':b})
    # accept geometric split if it found enough rows
    if len(geo) >= 2:
        # drop probable header row (language names) - only when it really looks like labels
        if len(geo) > 2:
            first = geo[0]
            a,b = first['term'].strip(), first['translation'].strip()
            lang_words = {'english','swedish','finnish','german','french','spanish','suomi','ruotsi','englanti','saksa','ranska','espanja','word','translation','term','definition','kieli','language'}
            a0 = re.sub(r'[^A-Za-zÀ-ÿÄÖÅäöå]','',a).lower()
            b0 = re.sub(r'[^A-Za-zÀ-ÿÄÖÅäöå]','',b).lower()
            looks_like_header = (a0 in lang_words or b0 in lang_words)
            looks_numbered = bool(re.match(r'^\d+\s+\S', a))  # "1 Mojlighet" is data, not header
            if looks_like_header and not looks_numbered:
                geo = geo[1:]
        return geo

    # 3) fallback: try splitting each line by 2+ spaces
    space_pairs = []
    for line in lines:
        text = line['text'].strip()
        if not text: continue
        parts = re.split(r'\s{2,}', text)
        if len(parts) == 2:
            a,b = parts[0].strip(), parts[1].strip()
            if a and b:
                space_pairs.append({'term':a,'translation':b})
    if len(space_pairs) >= 2:
        return space_pairs

    # 4) alternating lines (single column)
    texts = [l['text'].strip() for l in lines if l['text'].strip()]
    if len(texts) >= 4 and len(texts) % 2 == 0:
        alt = []
        ok = True
        for i in range(0,len(texts),2):
            a,b = texts[i], texts[i+1]
            if not a or not b: ok=False; break
            alt.append({'term':a,'translation':b})
        if ok and alt:
            return alt

    return pairs or geo or space_pairs

def local_ocr_extract(image_data_url, lang_a='Language A', lang_b='Language B'):
    try:
        import ctypes
        from PIL import Image, ImageOps, ImageEnhance, ImageFilter
    except Exception as e:
        raise ValueError('Local OCR needs Pillow and system Tesseract library.') from e
    try:
        lib = _load_tesseract()
    except Exception as e:
        raise ValueError('Local OCR is not available (Tesseract library not found on this system).')

    img = _image_from_data_url(image_data_url)
    proc = _preprocess_for_tesseract(img)
    w,h = proc.size
    buf = proc.tobytes()

    api = lib.TessBaseAPICreate()
    tessdata = os.environ.get('VOCABDECK_TESSDATA') or _find_tessdata()
    lang = os.environ.get('VOCABDECK_TESS_LANG', 'eng')
    rc = lib.TessBaseAPIInit3(api, tessdata.encode('utf-8'), lang.encode('utf-8'))
    if rc != 0:
        lib.TessBaseAPIDelete(api)
        raise ValueError(f'Could not initialize Tesseract (lang={lang}, tessdata={tessdata}).')
    try:
        lib.TessBaseAPISetPageSegMode(api, 6) # uniform block
        lib.TessBaseAPISetVariable(api, b'preserve_interword_spaces', b'1')
        lib.TessBaseAPISetImage(api, buf, w, h, 1, w)
        text_ptr = lib.TessBaseAPIGetUTF8Text(api)
        text = ctypes.string_at(text_ptr).decode('utf-8', errors='ignore') if text_ptr else ''
        if text_ptr:
            lib.TessDeleteText(text_ptr)
        hocr_ptr = lib.TessBaseAPIGetHOCRText(api, 0)
        hocr = ctypes.string_at(hocr_ptr).decode('utf-8', errors='ignore') if hocr_ptr else ''
        if hocr_ptr:
            lib.TessDeleteText(hocr_ptr)
    finally:
        lib.TessBaseAPIDelete(api)

    words = _parse_hocr_words(hocr)
    lines = _group_words_into_lines(words)
    pairs = _pairs_from_ocr_lines(lines)
    pairs = clean_pairs(pairs)
    # fallback to text-line parsing if geometry failed
    if not pairs:
        # basic line split fallback
        for line in text.splitlines():
            line=line.strip()
            if not line: continue
            # remove bullets/numbers
            line2 = re.sub(r'^[\-\*\•\u2022\d]+[\.)\]]\s*', '', line).strip()
            parts = re.split(r'\s{2,}|\t|=|:|;|–|—|\s-\s+|\s+-\s+', line2, maxsplit=1)
            if len(parts)==2:
                a,b=parts[0].strip(' -:;•'), parts[1].strip(' -:;•')
                if a and b: pairs.append({'term':a,'translation':b})
                continue
            # two-token line fallback (common in simple vocab lists)
            toks = line2.split()
            if len(toks) == 2 and all(re.search(r'[A-Za-zÀ-ÿÄÖÅäöå]', t) for t in toks):
                pairs.append({'term': toks[0], 'translation': toks[1]})
        pairs = clean_pairs(pairs)
    # if still nothing, expose detected lines as text so user can smart-split/edit
    result = {'pairs': pairs, 'text': text.strip(), 'langA': lang_a, 'langB': lang_b}
    return result
    return {'pairs': pairs, 'text': text.strip(), 'langA': lang_a, 'langB': lang_b}

def _clean_token(s):
    s = str(s or '').strip()
    s = re.sub(r'^[\-\*\•\u2022]+\\s*', '', s).strip()
    # strip leading list numbering like "1 " or "1." but keep "2Pac" style (no space/dot)
    s = re.sub(r'^(\d{1,3})[\.)\]]\s+(?=[A-Za-zÀ-ÿÄÖÅäöå])', '', s).strip()
    s = re.sub(r'\s+', ' ', s).strip(' -:;|')
    return s

def clean_pairs(pairs):
    out = []
    seen = set()
    for p in pairs or []:
        if not isinstance(p, dict):
            continue
        term = _clean_token(p.get('term', ''))
        trans = _clean_token(p.get('translation', ''))
        # drop obvious junk
        if not term or not trans:
            continue
        if len(term) > 120 or len(trans) > 120:
            continue
        k = (term.lower(), trans.lower())
        if k in seen:
            continue
        seen.add(k)
        out.append({'term': term, 'translation': trans})
    return out

def _parse_ai_pairs_text(text, lang_a, lang_b):
    if isinstance(text, list):
        text = ''.join([p.get('text','') for p in text if isinstance(p, dict)])
    text = str(text).strip()
    text = re.sub(r'^```(?:json)?\s*', '', text, flags=re.I).strip()
    text = re.sub(r'\s*```$', '', text).strip()
    m = re.search(r'\{.*\}', text, flags=re.S)
    if m:
        text = m.group(0)
    try:
        obj = json.loads(text)
    except Exception:
        # last resort: parse lines like word - translation
        pairs = []
        for line in str(text).splitlines():
            line = line.strip().strip('-*').strip()
            m2 = re.match(r'^(.+?)\s*(?:=|:|;|\t|–|—|\s-\s+)\s+(.+)$', line)
            if m2:
                a,b = m2.group(1).strip(), m2.group(2).strip()
                if a and b:
                    pairs.append({'term':a,'translation':b})
        if pairs:
            return {'pairs': clean_pairs(pairs), 'langA': lang_a, 'langB': lang_b}
        raise ValueError('AI could not return readable JSON. Try again.')
    pairs = clean_pairs(obj.get('pairs', []))
    out_lang_a = str(obj.get('langA') or lang_a).strip() or lang_a
    out_lang_b = str(obj.get('langB') or lang_b).strip() or lang_b
    return {'pairs': pairs, 'langA': out_lang_a, 'langB': out_lang_b}

def _ollama_base():
    return (os.environ.get('VOCABDECK_OLLAMA_URL') or 'http://localhost:11434').rstrip('/')

def _pick_local_vision_model(preferred=None):
    preferred = (preferred or os.environ.get('VOCABDECK_AI_MODEL') or '').strip()
    candidates = [preferred] if preferred else []
    candidates += ['llama3.2-vision', 'llava', 'llava-llama3', 'minicpm-v', 'moondream', 'granite3.2-vision', 'bakllava']
    # de-dupe while preserving order
    seen=set(); cand=[]
    for c in candidates:
        if c and c not in seen:
            seen.add(c); cand.append(c)
    try:
        req = urllib.request.Request(_ollama_base() + '/api/tags', method='GET')
        with urllib.request.urlopen(req, timeout=3) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        names = [m.get('name','') for m in (data.get('models') or []) if m.get('name')]
        if not names:
            return cand[0] if cand else 'llama3.2-vision'
        lower = {n.lower(): n for n in names}
        # exact/tag match
        for c in cand:
            if c.lower() in lower: return lower[c.lower()]
            if (c.lower()+':latest') in lower: return lower[c.lower()+':latest']
            for n in names:
                if n.lower().startswith(c.lower()+':') or n.lower() == c.lower():
                    return n
        # any model that looks vision-capable
        for n in names:
            nl=n.lower()
            if any(k in nl for k in ['vision','llava','moondream','minicpm-v','bakllava']):
                return n
        # fall back to preferred or first candidate (will give helpful error)
        return cand[0] if cand else names[0]
    except Exception:
        return cand[0] if cand else 'llama3.2-vision'

def ai_extract_pairs(image_data_url, lang_a='Language A', lang_b='Language B', ocr_text='', api_key=None):
    key = (api_key or os.environ.get('VOCABDECK_AI_API_KEY') or os.environ.get('OPENAI_API_KEY') or '').strip()
    # Default to local Ollama when no API key is given
    local = not key
    if local:
        model = _pick_local_vision_model(os.environ.get('VOCABDECK_AI_MODEL'))
        base = (_ollama_base() + '/v1').rstrip('/')
    else:
        base = (os.environ.get('VOCABDECK_AI_BASE_URL') or os.environ.get('OPENAI_BASE_URL') or 'https://api.openai.com/v1').rstrip('/')
        model = (os.environ.get('VOCABDECK_AI_MODEL') or 'gpt-4o-mini').strip()

    if image_data_url and not str(image_data_url).startswith('data:'):
        image_data_url = 'data:image/jpeg;base64,' + str(image_data_url)

    prompt = (
        "You extract vocabulary word pairs from a photo of a vocabulary list.\n"
        "Return ONLY valid JSON with this shape:\n"
        '{"pairs":[{"term":"...","translation":"..."}], "langA":"...", "langB":"..."}\n\n'
        "Rules:\n"
        "- The list may have NO separators like - or =. It may be two columns, spaced columns, or alternating lines.\n"
        "- Use the visual layout to understand which text is the word and which is its translation.\n"
        f"- Left/first language is \"{lang_a}\" (term). Right/second language is \"{lang_b}\" (translation) unless the image clearly shows different labels.\n"
        "- Ignore titles, page numbers, instructions, names, dates, and extra notes.\n"
        "- Keep the actual words/phrases only; do not include numbering/bullets.\n"
        "- If a row is unclear, skip it.\n"
        "- Do not add markdown fences or explanation."
    )
    content = [{"type":"text","text": prompt}]
    if ocr_text:
        content.append({"type":"text","text":"OCR text (may be messy, use as hint only):\n" + str(ocr_text)[:12000]})
    content.append({"type":"image_url","image_url":{"url": image_data_url}})

    payload = {
        "model": model,
        "temperature": 0.1,
        "stream": False,
        "messages": [
            {"role":"system","content":"You extract vocabulary pairs from images and return strict JSON only."},
            {"role":"user","content": content}
        ]
    }
    headers = {'Content-Type': 'application/json'}
    if key:
        headers['Authorization'] = 'Bearer ' + key

    # Try OpenAI-compatible endpoint first, then Ollama native endpoint.
    errors = []
    endpoints = [base + '/chat/completions']
    if local:
        endpoints.append(_ollama_base() + '/api/chat')
    for endpoint in endpoints:
        try:
            req_payload = payload
            if endpoint.rstrip('/').endswith('/api/chat'):
                # Ollama native format
                req_payload = {
                    "model": model,
                    "stream": False,
                    "format": "json",
                    "messages": [
                        {"role":"system","content":"You extract vocabulary pairs from images and return strict JSON only."},
                        {"role":"user","content": prompt + ("\n\nOCR hint:\n"+str(ocr_text)[:8000] if ocr_text else ''), "images":[image_data_url.split(',',1)[-1]]}
                    ]
                }
            req = urllib.request.Request(endpoint, data=json.dumps(req_payload).encode('utf-8'), headers=headers, method='POST')
            with urllib.request.urlopen(req, timeout=180) as resp:
                raw = resp.read().decode('utf-8')
            data = json.loads(raw)
            # OpenAI format
            if isinstance(data, dict) and 'choices' in data:
                text = data['choices'][0]['message']['content']
            # Ollama native format
            elif isinstance(data, dict) and 'message' in data:
                text = data['message'].get('content','')
            else:
                text = raw
            return _parse_ai_pairs_text(text, lang_a, lang_b)
        except urllib.error.HTTPError as e:
            body = e.read().decode('utf-8', errors='ignore')
            msg = body[:500]
            try:
                j = json.loads(body)
                msg = (j.get('error',{}) or {}).get('message') or j.get('error') or msg
            except Exception:
                pass
            errors.append(f'{endpoint}: {e.code} {msg}')
            if local and 'model' in str(msg).lower() and ('not found' in str(msg).lower() or 'pull' in str(msg).lower() or 'missing' in str(msg).lower()):
                raise ValueError(f'Local AI model "{model}" not found. Install a vision model with: ollama pull llama3.2-vision')
        except urllib.error.URLError as e:
            errors.append(f'{endpoint}: {e.reason}')
        except ValueError:
            raise
        except Exception as e:
            errors.append(f'{endpoint}: {e}')

    joined = ' | '.join(errors)
    if local and ('Connection refused' in joined or 'No route to host' in joined or '111' in joined or 'Errno 111' in joined):
        raise ValueError('Local AI (Ollama) is not running. Install Ollama, run: ollama pull llama3.2-vision, then start Ollama and try again.')
    if local:
        raise ValueError('Local AI request failed. ' + ('; '.join(errors[-2:])) + f'  (Tip: make sure Ollama is running and a vision model is installed, e.g. `ollama pull llama3.2-vision`.)')
    raise ValueError('AI request failed. ' + ('; '.join(errors[-2:])))


class Handler(BaseHTTPRequestHandler):
    server_version = 'VocabDeck/1.0'

    def log_message(self, fmt, *args):
        # quieter
        pass

    def _route(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)
        return path, qs

    def do_GET(self):
        path, qs = self._route()
        if path == '/api/health':
            return send_json(self, 200, {'ok': True, 'name': 'VocabDeck'})
        if path == '/api/me':
            conn = db()
            t = current_teacher(self, conn)
            conn.close()
            return send_json(self, 200, {'teacher': t})
        if path == '/api/my-sets':
            conn = db()
            t = current_teacher(self, conn)
            if not t:
                conn.close(); return send_json(self, 401, {'error': 'Login required'})
            rows = conn.execute('''SELECT s.code, s.title, s.lang_a, s.lang_b, s.created_at, s.updated_at,
                (SELECT COUNT(*) FROM pairs p WHERE p.set_id=s.id) as count
                FROM sets s WHERE s.teacher_id=? ORDER BY s.updated_at DESC''', (t['id'],)).fetchall()
            conn.close()
            return send_json(self, 200, {'sets': [dict(r) for r in rows]})
        if path == '/api/ai/status':
            base = _ollama_base()
            status = {'ok': True, 'local': {'available': False, 'base': base, 'models': [], 'visionModels': [], 'recommended': 'llama3.2-vision'}}
            try:
                req = urllib.request.Request(base + '/api/tags', method='GET')
                with urllib.request.urlopen(req, timeout=2) as resp:
                    payload = json.loads(resp.read().decode('utf-8'))
                names = [m.get('name','') for m in (payload.get('models') or []) if m.get('name')]
                vision = [n for n in names if any(k in n.lower() for k in ['vision','llava','moondream','minicpm-v','bakllava'])]
                status['local']['available'] = True
                status['local']['models'] = names[:30]
                status['local']['visionModels'] = vision
            except Exception as e:
                status['local']['error'] = str(e)
            return send_json(self, 200, status)
        if path.startswith('/api/sets/'):
            code = path.split('/')[-1].upper().strip()
            conn = db()
            s = conn.execute('SELECT id, code, title, lang_a, lang_b, created_at, updated_at, teacher_id FROM sets WHERE UPPER(code)=?', (code,)).fetchone()
            if not s:
                conn.close(); return send_json(self, 404, {'error': 'Vocabulary set not found'})
            pairs = conn.execute('SELECT term, translation FROM pairs WHERE set_id=? ORDER BY pos, id', (s['id'],)).fetchall()
            t = current_teacher(self, conn)
            owner = bool(t and t['id'] == s['teacher_id'])
            conn.close()
            return send_json(self, 200, {'set': {
                'code': s['code'], 'title': s['title'], 'langA': s['lang_a'], 'langB': s['lang_b'],
                'createdAt': s['created_at'], 'updatedAt': s['updated_at'],
                'pairs': [dict(p) for p in pairs], 'isOwner': owner
            }})
        # static
        if path == '/':
            path = '/index.html'
        # spa routes
        if not os.path.splitext(path)[1] and not path.startswith('/api/'):
            path = '/index.html'
        safe = os.path.normpath(os.path.join(STATIC, path.lstrip('/')))
        if not safe.startswith(os.path.normpath(STATIC)):
            return send_json(self, 403, {'error': 'Forbidden'})
        if send_file(self, safe):
            return
        # fallback to index
        if send_file(self, os.path.join(STATIC, 'index.html')):
            return
        send_json(self, 404, {'error': 'Not found'})

    def do_POST(self):
        path, _ = self._route()
        try:
            data = json_body(self)
        except Exception:
            return send_json(self, 400, {'error': 'Invalid JSON'})

        if path == '/api/register':
            email = str(data.get('email','')).strip().lower()
            password = str(data.get('password',''))
            if not re.match(r'^[^@\s]+@[^@\s]+\.[^@\s]+$', email):
                return send_json(self, 400, {'error': 'Please enter a valid email address.'})
            if len(password) < 6:
                return send_json(self, 400, {'error': 'Password must be at least 6 characters.'})
            conn = db()
            exists = conn.execute('SELECT id FROM teachers WHERE email=?', (email,)).fetchone()
            if exists:
                conn.close(); return send_json(self, 409, {'error': 'An account with this email already exists. Try logging in.'})
            pw_hash, salt = hash_pw(password)
            cur = conn.execute('INSERT INTO teachers(email,password_hash,salt,created_at) VALUES (?,?,?,?)', (email, pw_hash, salt, now()))
            token = secrets.token_hex(24)
            conn.execute('INSERT INTO sessions(token,teacher_id,created_at) VALUES (?,?,?)', (token, cur.lastrowid, now()))
            conn.commit(); conn.close()
            return send_json(self, 200, {'ok': True, 'teacher': {'id': cur.lastrowid, 'email': email}},
                             {'Set-Cookie': f'vocabdeck_session={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000'})

        if path == '/api/login':
            email = str(data.get('email','')).strip().lower()
            password = str(data.get('password',''))
            conn = db()
            row = conn.execute('SELECT id,email,password_hash,salt FROM teachers WHERE email=?', (email,)).fetchone()
            if not row:
                conn.close(); return send_json(self, 401, {'error': 'Wrong email or password.'})
            pw_hash, _ = hash_pw(password, row['salt'])
            if not secrets.compare_digest(pw_hash, row['password_hash']):
                conn.close(); return send_json(self, 401, {'error': 'Wrong email or password.'})
            token = secrets.token_hex(24)
            conn.execute('INSERT INTO sessions(token,teacher_id,created_at) VALUES (?,?,?)', (token, row['id'], now()))
            conn.commit(); conn.close()
            return send_json(self, 200, {'ok': True, 'teacher': {'id': row['id'], 'email': row['email']}},
                             {'Set-Cookie': f'vocabdeck_session={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000'})

        if path == '/api/logout':
            token = get_cookie(self, 'vocabdeck_session')
            conn = db()
            if token:
                conn.execute('DELETE FROM sessions WHERE token=?', (token,))
                conn.commit()
            conn.close()
            return send_json(self, 200, {'ok': True}, {'Set-Cookie': 'vocabdeck_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'})

        if path == '/api/ai/extract':
            conn = db()
            t = current_teacher(self, conn)
            conn.close()
            if not t:
                return send_json(self, 401, {'error': 'Login required'})
            image_data_url = str(data.get('imageDataUrl', '')).strip()
            lang_a = str(data.get('langA', 'Language A')).strip() or 'Language A'
            lang_b = str(data.get('langB', 'Language B')).strip() or 'Language B'
            ocr_text = str(data.get('ocrText', '')).strip()
            api_key = str(data.get('apiKey', '')).strip() or None
            if not image_data_url:
                return send_json(self, 400, {'error': 'Missing image.'})
            # basic size guard (~8MB base64)
            if len(image_data_url) > 8_000_000:
                return send_json(self, 400, {'error': 'Image is too large. Try a smaller/cropped photo.'})
            try:
                result = ai_extract_pairs(image_data_url, lang_a, lang_b, ocr_text, api_key=api_key)
                return send_json(self, 200, {'ok': True, **result})
            except ValueError as e:
                return send_json(self, 400, {'error': str(e)})
            except Exception as e:
                return send_json(self, 500, {'error': 'AI extraction failed: ' + str(e)})

        if path == '/api/ocr/extract':
            conn = db()
            t = current_teacher(self, conn)
            conn.close()
            if not t:
                return send_json(self, 401, {'error': 'Login required'})
            image_data_url = str(data.get('imageDataUrl', '')).strip()
            lang_a = str(data.get('langA', 'Language A')).strip() or 'Language A'
            lang_b = str(data.get('langB', 'Language B')).strip() or 'Language B'
            if not image_data_url:
                return send_json(self, 400, {'error': 'Missing image.'})
            if len(image_data_url) > 8_000_000:
                return send_json(self, 400, {'error': 'Image is too large. Try a smaller/cropped photo.'})
            try:
                result = local_ocr_extract(image_data_url, lang_a, lang_b)
                # also return a friendly summary
                lines = [l for l in (result.get('text') or '').splitlines() if l.strip()]
                result['lineCount'] = len(lines)
                result['engine'] = 'tesseract-local'
                return send_json(self, 200, {'ok': True, **result})
            except ValueError as e:
                return send_json(self, 400, {'error': str(e)})
            except Exception as e:
                return send_json(self, 500, {'error': 'Local OCR failed: ' + str(e)})

        if path == '/api/ai/status':
            # Local Ollama status (no secrets exposed)
            base = _ollama_base()
            status = {'ok': True, 'local': {'available': False, 'base': base, 'models': [], 'visionModels': [], 'recommended': 'llama3.2-vision'}}
            try:
                req = urllib.request.Request(base + '/api/tags', method='GET')
                with urllib.request.urlopen(req, timeout=2) as resp:
                    payload = json.loads(resp.read().decode('utf-8'))
                names = [m.get('name','') for m in (payload.get('models') or []) if m.get('name')]
                vision = [n for n in names if any(k in n.lower() for k in ['vision','llava','moondream','minicpm-v','bakllava'])]
                status['local']['available'] = True
                status['local']['models'] = names[:30]
                status['local']['visionModels'] = vision
            except Exception as e:
                status['local']['error'] = str(e)
            return send_json(self, 200, status)

        if path == '/api/sets':
            conn = db()
            t = current_teacher(self, conn)
            if not t:
                conn.close(); return send_json(self, 401, {'error': 'Login required'})
            title = str(data.get('title','')).strip() or 'Untitled vocabulary'
            lang_a = str(data.get('langA','')).strip() or 'Language A'
            lang_b = str(data.get('langB','')).strip() or 'Language B'
            pairs = clean_pairs(data.get('pairs', []))
            if len(pairs) < 1:
                conn.close(); return send_json(self, 400, {'error': 'Add at least one word pair.'})
            code = make_code(conn)
            ts = now()
            cur = conn.execute('INSERT INTO sets(code,title,lang_a,lang_b,teacher_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
                               (code, title, lang_a, lang_b, t['id'], ts, ts))
            set_id = cur.lastrowid
            for i, p in enumerate(pairs):
                conn.execute('INSERT INTO pairs(set_id,term,translation,pos) VALUES (?,?,?,?)', (set_id, p['term'], p['translation'], i))
            conn.commit(); conn.close()
            return send_json(self, 200, {'ok': True, 'code': code, 'set': {'code': code, 'title': title, 'langA': lang_a, 'langB': lang_b, 'count': len(pairs)}})

        # update
        if path.startswith('/api/sets/') and path.endswith('/update'):
            code = path.split('/')[3].upper().strip()
            conn = db()
            t = current_teacher(self, conn)
            if not t:
                conn.close(); return send_json(self, 401, {'error': 'Login required'})
            s = conn.execute('SELECT id, teacher_id FROM sets WHERE UPPER(code)=?', (code,)).fetchone()
            if not s:
                conn.close(); return send_json(self, 404, {'error': 'Set not found'})
            if s['teacher_id'] != t['id']:
                conn.close(); return send_json(self, 403, {'error': 'Not your set'})
            title = str(data.get('title','')).strip() or 'Untitled vocabulary'
            lang_a = str(data.get('langA','')).strip() or 'Language A'
            lang_b = str(data.get('langB','')).strip() or 'Language B'
            pairs = clean_pairs(data.get('pairs', []))
            if len(pairs) < 1:
                conn.close(); return send_json(self, 400, {'error': 'Add at least one word pair.'})
            conn.execute('UPDATE sets SET title=?, lang_a=?, lang_b=?, updated_at=? WHERE id=?', (title, lang_a, lang_b, now(), s['id']))
            conn.execute('DELETE FROM pairs WHERE set_id=?', (s['id'],))
            for i, p in enumerate(pairs):
                conn.execute('INSERT INTO pairs(set_id,term,translation,pos) VALUES (?,?,?,?)', (s['id'], p['term'], p['translation'], i))
            conn.commit(); conn.close()
            return send_json(self, 200, {'ok': True, 'code': code})

        if path.startswith('/api/sets/') and path.endswith('/delete'):
            code = path.split('/')[3].upper().strip()
            conn = db()
            t = current_teacher(self, conn)
            if not t:
                conn.close(); return send_json(self, 401, {'error': 'Login required'})
            s = conn.execute('SELECT id, teacher_id FROM sets WHERE UPPER(code)=?', (code,)).fetchone()
            if not s:
                conn.close(); return send_json(self, 404, {'error': 'Set not found'})
            if s['teacher_id'] != t['id']:
                conn.close(); return send_json(self, 403, {'error': 'Not your set'})
            conn.execute('DELETE FROM sets WHERE id=?', (s['id'],))
            conn.commit(); conn.close()
            return send_json(self, 200, {'ok': True})

        return send_json(self, 404, {'error': 'Not found'})

    def do_PUT(self):
        # allow PUT as update
        return self.do_POST()

    def do_DELETE(self):
        return self.do_POST()

if __name__ == '__main__':
    os.makedirs(STATIC, exist_ok=True)
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f'VocabDeck running on http://{HOST}:{PORT}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
