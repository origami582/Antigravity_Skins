const quoteEl = document.getElementById('arona-quote');
const bondEl = document.getElementById('bond-count');
const syncStatusEl = document.getElementById('sync-status');
const aronaBtn = document.getElementById('arona-click');
const modelGrid = document.getElementById('model-grid');

const MOOD_QUOTES = {
  happy: [
    '“Origami เซนเซ! วันนี้มาลุยโปรเจกต์ให้เต็มที่เลยนะคะ! อโรนาจะช่วยเชียร์อยู่ตรงนี้เลย~”',
    '“ในแผง Shittim Chest Sidecar กว้างสบายมากเลยค่ะ! อโรนาซ่อนตัวฝั่ง Overlay ให้เรียบร้อยแล้วนะ~”'
  ],
  pout: [
    '“งื้อออ~ ถ้า Origami เซนเซไม่ให้กินเค้ก อโรนาจะแก้มป่องใส่จริงๆ ด้วยนะคะ!”',
    '“ห้ามลดขนมอโรนานะคะเซนเซ! พลังประมวลผลของ Shittim Chest มาจากน้ำตาลน้า~”'
  ],
  blush: [
    '“อ๊ะ! Origami เซนเซมาลูบหัวอโรนาอีกแล้ว~ เขินนะคะ... แต่ก็ชอบค่ะ! ///”',
    '“อย่าจ้องอโรนาใกล้ขนาดนั้นสิคะเซนเซ! Halo อโรนาร้อนหมดแล้ว~”'
  ],
  sparkle: [
    '“ว้าว!! พุดดิ้งกับเค้กสตรอว์เบอร์รี!! ตาอโรนาเป็นประกายเลยค่ะเซนเซ!! ✨”',
    '“ไอเดียของ Origami เซนเซสุดยอดไปเลยค่ะ! พร้อมเขียนโค้ดแล้ว!”'
  ]
};

let currentMood = 'happy';
let bondPoints = 100;

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function bounceArona(symbol) {
  aronaBtn.classList.remove('bounce');
  void aronaBtn.offsetWidth;
  aronaBtn.classList.add('bounce');
  for (let i = 0; i < 4; i++) {
    const sp = document.createElement('span');
    sp.className = 'spark';
    sp.textContent = symbol;
    sp.style.left = `${35 + Math.random() * 55}%`;
    sp.style.top = `${25 + Math.random() * 45}%`;
    sp.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 70)}px`);
    aronaBtn.appendChild(sp);
    setTimeout(() => sp.remove(), 880);
  }
}

async function sendSync(payload, useBeacon = false) {
  const body = JSON.stringify(payload);
  if (useBeacon && navigator.sendBeacon) {
    try {
      navigator.sendBeacon('/api/sync', new Blob([body], { type: 'application/json' }));
      return;
    } catch {}
  }
  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true
    });
    const data = await res.json();
    if (data && data.ok) {
      if (typeof data.bondPoints === 'number') {
        bondPoints = data.bondPoints;
        bondEl.textContent = String(bondPoints);
      }
      syncStatusEl.textContent = '● ซิงก์กับ Rust Daemon แล้ว (Overlay ซ่อนอัตโนมัติ)';
    } else {
      syncStatusEl.textContent = '○ โหมด Stand-alone (ยังไม่พบ Shittim Daemon)';
    }
  } catch {
    syncStatusEl.textContent = '○ โหมด Stand-alone (ยังไม่พบ Shittim Daemon)';
  }
}

function setMood(mood, customLine) {
  currentMood = mood;
  document.querySelectorAll('.expr-card').forEach((c) => {
    c.classList.toggle('active', c.dataset.mood === mood);
  });
  quoteEl.textContent = customLine || pick(MOOD_QUOTES[mood] || MOOD_QUOTES.happy);
  sendSync({ open: !document.hidden, mood });
}

document.querySelectorAll('.expr-card').forEach((btn) => {
  btn.addEventListener('click', () => {
    bounceArona('✨');
    setMood(btn.dataset.mood);
  });
});

aronaBtn.addEventListener('click', () => {
  bounceArona('💙');
  setMood('blush');
  sendSync({ open: true, addBond: 5, mood: 'blush', event: 'sidecar_pat' });
});

document.getElementById('btn-pat').addEventListener('click', () => {
  bounceArona('💙');
  setMood('blush');
  sendSync({ open: true, addBond: 5, mood: 'blush', event: 'sidecar_pat' });
});

document.getElementById('btn-pudding').addEventListener('click', () => {
  bounceArona('🍮');
  setMood('sparkle', '“ง่ำๆ! พุดดิ้งคาราเมลจาก Origami เซนเซอร่อยที่สุดเลยค่ะ!! +10 Bond 🍮✨”');
  sendSync({ open: true, addBond: 10, mood: 'sparkle', event: 'sidecar_pudding' });
});

document.getElementById('btn-cake').addEventListener('click', () => {
  bounceArona('🍰');
  setMood('sparkle', '“เค้กสตรอว์เบอร์รี!! อโรนายอมแพ้ไดเอตแล้วค่ะเซนเซ~ ขอบคุณนะคะ!! +15 Bond 🍰💙”');
  sendSync({ open: true, addBond: 15, mood: 'sparkle', event: 'sidecar_cake' });
});

async function loadModels() {
  modelGrid.innerHTML = '<div class="model-empty">กำลังดึงรายชื่อโมเดลจาก Antigravity...</div>';
  try {
    const res = await fetch('/api/models');
    const data = await res.json();
    const list = Array.isArray(data.models) ? data.models : [];
    if (!list.length) {
      modelGrid.innerHTML = '<div class="model-empty">เปิดแชตใน Antigravity แล้วใช้ปุ่มเลือกโมเดล Campaign ได้เลยค่ะ!</div>';
      return;
    }
    modelGrid.innerHTML = '';
    list.slice(0, 8).forEach((m) => {
      const card = document.createElement('div');
      card.className = 'model-card';
      card.innerHTML = `<div><b>${escapeHtml(m.label)}</b><span>${escapeHtml(m.recommended ? '★ Recommended' : 'Ready')}</span></div>`;
      modelGrid.appendChild(card);
    });
  } catch {
    modelGrid.innerHTML = '<div class="model-empty">ไม่พบข้อมูลโมเดลสดในขณะนี้</div>';
  }
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.getElementById('btn-refresh').addEventListener('click', loadModels);

// ==================== MUTUAL EXCLUSION HEARTBEAT ====================
function reportVisibility() {
  const isOpen = !document.hidden;
  sendSync({ open: isOpen, mood: currentMood }, !isOpen);
}

document.addEventListener('visibilitychange', reportVisibility);
window.addEventListener('pagehide', () => sendSync({ open: false }, true));
window.addEventListener('beforeunload', () => sendSync({ open: false }, true));

// Keep heartbeat fresh every 1.5s while visible so Overlay stays hidden
setInterval(() => {
  if (!document.hidden) {
    sendSync({ open: true, mood: currentMood });
  }
}, 1500);

// Initial load
(async () => {
  try {
    const res = await fetch('/api/daemon-state');
    const st = await res.json();
    if (typeof st.bondPoints === 'number') {
      bondPoints = st.bondPoints;
      bondEl.textContent = String(bondPoints);
    }
  } catch {}
  reportVisibility();
  loadModels();
})();
