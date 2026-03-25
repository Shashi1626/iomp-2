
'use strict';

/* ─────────────────────────────────────────────────────────────────────────────
   VAULT — script.js  (dashboard edition)
───────────────────────────────────────────────────────────────────────────── */

/* ── State ── */
let selectedImage    = null;
let selectedFileName = '';
let selectedFileSize = 0;

/* ── DOM refs ── */
const uploadZone      = document.getElementById('uploadZone');
const fileInput       = document.getElementById('fileInput');
const previewWrap     = document.getElementById('previewWrap');
const previewImg      = document.getElementById('previewImg');
const imgMeta         = document.getElementById('imgMeta');
const clearBtn        = document.getElementById('clearBtn');
const storeBtn        = document.getElementById('storeBtn');
const storeResultCard = document.getElementById('storeResultCard');
const retrieveBtn     = document.getElementById('retrieveBtn');
const retrieveResult  = document.getElementById('retrieveResult');
const retrievedWrap   = document.getElementById('retrievedWrap');
const retrievedImg    = document.getElementById('retrievedImg');
const downloadBtn     = document.getElementById('downloadBtn');
const retrieveIdle    = document.getElementById('retrieveIdle');
const topbarLabel     = document.getElementById('topbarLabel');
const topbarTime      = document.getElementById('topbarTime');
const strengthWrap    = document.getElementById('strengthWrap');
const strengthBar     = document.getElementById('strengthBar');
const strengthLabel   = document.getElementById('strengthLabel');

/* ─────────────────────────────────────────────────────────────────────────────
   LIVE CLOCK
───────────────────────────────────────────────────────────────────────────── */
function updateClock() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  topbarTime.textContent =
    `${now.getUTCFullYear()}-${pad(now.getUTCMonth()+1)}-${pad(now.getUTCDate())} ` +
    `${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())} UTC`;
}
updateClock();
setInterval(updateClock, 1000);

/* ─────────────────────────────────────────────────────────────────────────────
   TAB NAVIGATION
───────────────────────────────────────────────────────────────────────────── */
const TAB_LABELS = {
  overview: 'Overview',
  store:    'Store Image',
  retrieve: 'Retrieve Image',
};

document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    switchTab(tab);
  });
});

function switchTab(tab) {
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tab}`));
  topbarLabel.textContent = TAB_LABELS[tab] || tab;

  if (tab === 'overview') loadStats();
}

/* ─────────────────────────────────────────────────────────────────────────────
   OVERVIEW — load stats
───────────────────────────────────────────────────────────────────────────── */
async function loadStats() {
  try {
    const res  = await fetch('/stats');
    const data = await res.json();
    if (!data.success) return;

    document.getElementById('statTotal').textContent = data.total_images;
    document.getElementById('statSize').textContent  = formatBytes(data.total_bytes);

    const card = document.getElementById('lastStoredCard');
    if (data.last_stored) {
      card.innerHTML = `
        <div style="font-family:var(--mono);font-size:10px;letter-spacing:2px;text-transform:uppercase;color:var(--muted);margin-bottom:10px">Most Recent Image</div>
        <div class="vault-id" style="font-size:13px">${data.recent[0]?.id || '—'}</div>
        <div style="margin-top:8px;font-family:var(--mono);font-size:11px;color:var(--muted)">
          Stored: ${formatDate(data.last_stored)} &nbsp;·&nbsp; Size: ${formatBytes(data.recent[0]?.size_bytes || 0)}
        </div>
      `;
    } else {
      card.innerHTML = `<span class="muted">No images stored yet.</span>`;
    }
  } catch { /* silent fail on overview */ }
}

/* ─────────────────────────────────────────────────────────────────────────────
   UPLOAD ZONE
───────────────────────────────────────────────────────────────────────────── */
uploadZone.addEventListener('click', () => fileInput.click());
uploadZone.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
});
uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('dragover'); });
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
uploadZone.addEventListener('drop', e => {
  e.preventDefault(); uploadZone.classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file) validateAndLoad(file);
});
fileInput.addEventListener('change', e => { if (e.target.files[0]) validateAndLoad(e.target.files[0]); });

function validateAndLoad(file) {
  const MAX = 16 * 1024 * 1024;
  if (!file.type.startsWith('image/')) return showStoreError('Only image files are supported.');
  if (file.size > MAX)                 return showStoreError('File exceeds 16 MB limit.');

  selectedFileName = file.name;
  selectedFileSize = file.size;

  const reader = new FileReader();
  reader.onload = e => {
    selectedImage    = e.target.result;
    previewImg.src   = selectedImage;
    imgMeta.textContent = `${file.name} · ${formatBytes(file.size)}`;
    uploadZone.classList.add('hidden');
    previewWrap.classList.remove('hidden');
    resetStoreResult();
  };
  reader.readAsDataURL(file);
}

clearBtn.addEventListener('click', () => {
  selectedImage = null; fileInput.value = ''; previewImg.src = '';
  uploadZone.classList.remove('hidden');
  previewWrap.classList.add('hidden');
  resetStoreResult();
});

/* ─────────────────────────────────────────────────────────────────────────────
   PASSWORD STRENGTH
───────────────────────────────────────────────────────────────────────────── */
document.getElementById('storePass').addEventListener('input', function () {
  const val = this.value;
  if (!val) { strengthWrap.classList.add('hidden'); return; }
  strengthWrap.classList.remove('hidden');

  const score = getStrength(val);
  const levels = [
    { label: 'Weak',   w: '25%',  c: '#ff3e6c' },
    { label: 'Fair',   w: '50%',  c: '#ffd166' },
    { label: 'Good',   w: '75%',  c: '#00d4ff' },
    { label: 'Strong', w: '100%', c: '#00ffb3' },
  ];
  const lvl = levels[score];
  strengthBar.style.setProperty('--w', lvl.w);
  strengthBar.style.setProperty('--c', lvl.c);
  strengthLabel.textContent = lvl.label;
  strengthLabel.style.color = lvl.c;
});

function getStrength(p) {
  let s = 0;
  if (p.length >= 8)  s++;
  if (p.length >= 14) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return Math.min(s, 3);
}

/* ─────────────────────────────────────────────────────────────────────────────
   STORE
───────────────────────────────────────────────────────────────────────────── */
storeBtn.addEventListener('click', async () => {
  const password = document.getElementById('storePass').value;
  if (!selectedImage)        return showStoreError('Select an image first.');
  if (!password)             return showStoreError('Enter a password.');
  if (password.length < 6)   return showStoreError('Password must be at least 6 characters.');

  setBusy(storeBtn, true);
  try {
    const res  = await fetch('/store_image', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: selectedImage, password }),
    });
    if (res.status === 429) return showStoreError('Too many requests. Wait a moment.');
    if (res.status === 413) return showStoreError('File too large. Max 16 MB.');
    const data = await res.json();

    if (data.success) {
      showStoreSuccess(data.image_id, data.created_at);
      loadStats(); // refresh badge
    } else {
      showStoreError(data.error || 'Failed to store image.');
    }
  } catch {
    showStoreError('Network error — is the server running?');
  } finally {
    setBusy(storeBtn, false, '🔐', 'Encrypt &amp; Store');
  }
});

function showStoreSuccess(id, created_at) {
  storeResultCard.innerHTML = `
    <div class="card-label">Result</div>
    <div class="id-success-label">Encrypted &amp; Stored</div>
    <span class="id-chip-large" id="idChip" tabindex="0" role="button" aria-label="Copy ID">${id}</span>
    <div class="id-hint">Click the ID to copy it. You need this + your password to retrieve.</div>
    <div style="margin-top:20px;font-family:var(--mono);font-size:10px;color:var(--muted);line-height:2">
      <div>Stored at: ${formatDate(created_at)}</div>
      <div>Size: ${formatBytes(selectedFileSize)} (PNG)</div>
    </div>
  `;
  const chip = document.getElementById('idChip');
  const copy = () => {
    navigator.clipboard.writeText(id).catch(() => {});
    chip.classList.add('flash');
    setTimeout(() => chip.classList.remove('flash'), 900);
  };
  chip.addEventListener('click', copy);
  chip.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') copy(); });
}

function showStoreError(msg) {
  const existing = storeResultCard.querySelector('.store-error');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.className = 'result error store-error';
  el.style.marginTop = '16px';
  el.textContent = msg;
  storeResultCard.appendChild(el);
}

function resetStoreResult() {
  storeResultCard.innerHTML = `
    <div class="card-label">Result</div>
    <div class="result-idle">
      <div class="result-idle-icon">⬡</div>
      <p>Your encrypted image ID will appear here after storing.</p>
    </div>
  `;
}

/* ─────────────────────────────────────────────────────────────────────────────
   RETRIEVE
───────────────────────────────────────────────────────────────────────────── */
retrieveBtn.addEventListener('click', async () => {
  const imageId  = document.getElementById('imageId').value.trim();
  const password = document.getElementById('retrievePass').value;
  if (!imageId)  return showResult(retrieveResult, 'Enter an image ID.', 'error');
  if (!password) return showResult(retrieveResult, 'Enter the password.', 'error');

  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidRe.test(imageId)) return showResult(retrieveResult, 'Invalid image ID format.', 'error');

  setBusy(retrieveBtn, true);
  retrievedWrap.classList.add('hidden');
  retrieveIdle.classList.remove('hidden');

  try {
    const res  = await fetch('/retrieve_image', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_id: imageId, password }),
    });
    if (res.status === 429) return showResult(retrieveResult, 'Too many requests. Wait a moment.', 'error');
    const data = await res.json();

    if (data.success) {
      showResult(retrieveResult, 'Image decrypted successfully ✓', 'success');
      retrievedImg.src = data.image;
      downloadBtn.href = data.image;
      retrievedWrap.classList.remove('hidden');
      retrieveIdle.classList.add('hidden');
    } else {
      showResult(retrieveResult, data.error || 'Failed to retrieve.', 'error');
    }
  } catch {
    showResult(retrieveResult, 'Network error — is the server running?', 'error');
  } finally {
    setBusy(retrieveBtn, false, '🔓', 'Decrypt &amp; Retrieve');
  }
});

/* ─────────────────────────────────────────────────────────────────────────────
   PASSWORD TOGGLE
───────────────────────────────────────────────────────────────────────────── */
document.querySelectorAll('.eye-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.target);
    const isText = input.type === 'text';
    input.type = isText ? 'password' : 'text';
    btn.textContent = isText ? '👁' : '👁\u200D🗨';
    btn.setAttribute('aria-label', isText ? 'Show password' : 'Hide password');
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────────────────────────────────────── */
function showResult(el, message, type) {
  el.innerHTML = message;
  el.className = `result ${type}`;
  el.classList.remove('hidden');
  if (type === 'success') setTimeout(() => el.classList.add('hidden'), 12000);
}

function setBusy(btn, busy, emoji = '', label = '') {
  btn.disabled  = busy;
  btn.innerHTML = busy
    ? '<div class="spinner"></div><span>Processing…</span>'
    : `<span class="btn-icon" aria-hidden="true">${emoji}</span><span>${label}</span>`;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return (bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
}

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())} ` +
         `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/* ─────────────────────────────────────────────────────────────────────────────
   INIT
───────────────────────────────────────────────────────────────────────────── */
loadStats(); // populate badge + overview on load