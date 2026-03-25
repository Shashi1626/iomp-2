
import os
import io
import base64
import uuid
import sqlite3
from datetime import datetime

from flask import Flask, render_template, request, jsonify, g
from flask_cors import CORS
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from PIL import Image
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

# ── App setup ──────────────────────────────────────────────────────────────────
app = Flask(__name__)
CORS(app)
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024

limiter = Limiter(
    key_func=get_remote_address,
    app=app,
    default_limits=[],
    storage_uri='memory://',
)

# ── SQLite ─────────────────────────────────────────────────────────────────────
DB_PATH = os.environ.get('VAULT_DB', 'vault.db')

def get_db():
    if 'db' not in g:
        g.db = sqlite3.connect(DB_PATH, detect_types=sqlite3.PARSE_DECLTYPES)
        g.db.row_factory = sqlite3.Row
    return g.db

@app.teardown_appcontext
def close_db(exc=None):
    db = g.pop('db', None)
    if db: db.close()

def init_db():
    with app.app_context():
        db = get_db()
        db.execute('''
            CREATE TABLE IF NOT EXISTS images (
                id         TEXT PRIMARY KEY,
                data       BLOB NOT NULL,
                salt       BLOB NOT NULL,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
        ''')
        db.commit()

# ── Crypto ─────────────────────────────────────────────────────────────────────
def _derive_key(password: str, salt: bytes) -> bytes:
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32, salt=salt, iterations=100_000,
    )
    return base64.urlsafe_b64encode(kdf.derive(password.encode()))

def encrypt_image(image_bytes: bytes, password: str) -> tuple[bytes, bytes]:
    salt = os.urandom(16)
    ciphertext = Fernet(_derive_key(password, salt)).encrypt(image_bytes)
    return ciphertext, salt

def decrypt_image(ciphertext: bytes, salt: bytes, password: str) -> bytes | None:
    try:
        return Fernet(_derive_key(password, salt)).decrypt(ciphertext)
    except (InvalidToken, Exception):
        return None

# ── Image helpers ──────────────────────────────────────────────────────────────
def b64_to_png_bytes(data_url: str) -> bytes:
    _, encoded = data_url.split(',', 1)
    raw = base64.b64decode(encoded)
    image = Image.open(io.BytesIO(raw)).convert('RGB')
    buf = io.BytesIO()
    image.save(buf, format='PNG', optimize=True)
    return buf.getvalue()

def png_bytes_to_b64(png_bytes: bytes) -> str:
    return 'data:image/png;base64,' + base64.b64encode(png_bytes).decode()

# ── Routes ─────────────────────────────────────────────────────────────────────
@app.route('/')
def index():
    return render_template('index.html')

@app.route('/store_image', methods=['POST'])
@limiter.limit('20 per minute')
def store_image():
    try:
        payload    = request.get_json(force=True)
        image_data = payload.get('image', '')
        password   = payload.get('password', '')

        if not image_data or not password:
            return jsonify({'success': False, 'error': 'Image and password are required.'}), 400
        if not image_data.startswith('data:image/'):
            return jsonify({'success': False, 'error': 'Invalid image format.'}), 400

        png_bytes          = b64_to_png_bytes(image_data)
        ciphertext, salt   = encrypt_image(png_bytes, password)
        image_id           = str(uuid.uuid4())
        created_at         = datetime.utcnow().isoformat()

        db = get_db()
        db.execute(
            'INSERT INTO images (id, data, salt, size_bytes, created_at) VALUES (?, ?, ?, ?, ?)',
            (image_id, ciphertext, salt, len(png_bytes), created_at),
        )
        db.commit()
        return jsonify({'success': True, 'image_id': image_id, 'created_at': created_at})

    except Exception:
        app.logger.exception('store_image error')
        return jsonify({'success': False, 'error': 'An unexpected error occurred.'}), 500

@app.route('/retrieve_image', methods=['POST'])
@limiter.limit('10 per minute')
def retrieve_image():
    try:
        payload   = request.get_json(force=True)
        image_id  = payload.get('image_id', '').strip()
        password  = payload.get('password', '')

        if not image_id or not password:
            return jsonify({'success': False, 'error': 'Image ID and password are required.'}), 400

        db  = get_db()
        row = db.execute('SELECT data, salt FROM images WHERE id = ?', (image_id,)).fetchone()

        if row is None:
            return jsonify({'success': False, 'error': 'Image ID not found.'}), 404

        png_bytes = decrypt_image(bytes(row['data']), bytes(row['salt']), password)
        if png_bytes is None:
            return jsonify({'success': False, 'error': 'Incorrect password.'}), 401

        return jsonify({'success': True, 'image': png_bytes_to_b64(png_bytes)})

    except Exception:
        app.logger.exception('retrieve_image error')
        return jsonify({'success': False, 'error': 'An unexpected error occurred.'}), 500

@app.route('/stats', methods=['GET'])
def stats():
    """Dashboard stats — total images, total size, most recent entry."""
    try:
        db  = get_db()
        row = db.execute('''
            SELECT
                COUNT(*)        AS total_images,
                SUM(size_bytes) AS total_bytes,
                MAX(created_at) AS last_stored
            FROM images
        ''').fetchone()

        # Recent vault entries (id + timestamp only — no data)
        recent = db.execute(
            'SELECT id, size_bytes, created_at FROM images ORDER BY created_at DESC LIMIT 20'
        ).fetchall()

        return jsonify({
            'success':      True,
            'total_images': row['total_images'] or 0,
            'total_bytes':  row['total_bytes']  or 0,
            'last_stored':  row['last_stored'],
            'recent':       [{'id': r['id'], 'size_bytes': r['size_bytes'], 'created_at': r['created_at']} for r in recent],
        })
    except Exception:
        app.logger.exception('stats error')
        return jsonify({'success': False, 'error': 'Could not load stats.'}), 500

@app.errorhandler(413)
def request_too_large(e):
    return jsonify({'success': False, 'error': 'File too large. Maximum size is 16 MB.'}), 413

@app.errorhandler(429)
def rate_limited(e):
    return jsonify({'success': False, 'error': 'Too many requests. Please slow down.'}), 429

# ── Entry ──────────────────────────────────────────────────────────────────────
if __name__ == '__main__':
    init_db()
    debug = os.environ.get('FLASK_DEBUG', 'false').lower() == 'true'
    app.run(debug=debug, port=5000)