window.__SHITTIM_LAZY_STUDIO__ = function (api) {
  const HOST_ID = 'shittim-studio-host';
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    existing.remove();
    return;
  }

  const host = document.createElement('div');
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: 'open' });

  let userMedia = window.__SHITTIM_USER_MEDIA__ || { images: [], videos: [], arona: [] };

  function detectMediaType(url, explicitType = 'auto') {
    if (api.extractYouTubeId && api.extractYouTubeId(url)) return 'youtube';
    if (explicitType === 'image' || explicitType === 'video' || explicitType === 'youtube') return explicitType;
    const clean = String(url || '').split('?')[0].split('#')[0].toLowerCase();
    if (/\.(mp4|webm|mov|m4v|ogv)$/.test(clean)) return 'video';
    return 'image';
  }

  function deriveNameFromUrl(url) {
    try {
      const u = new URL(url);
      const seg = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname);
      return seg.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 32) || u.hostname;
    } catch {
      const seg = String(url).split('/').filter(Boolean).pop() || 'Saved Wallpaper';
      return seg.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 32);
    }
  }

  async function refreshUserMedia() {
    try {
      const res = await fetch(`${api.mediaBaseUrl()}/api/media`, { cache: 'no-store' });
      if (res.ok) {
        userMedia = await res.json();
        window.__SHITTIM_USER_MEDIA__ = userMedia;
        renderSavedGallery();
        renderAronaList();
      }
    } catch (e) {}
  }

  async function uploadFile(file, kind) {
    if (!file) return null;
    const status = shadow.getElementById('upload-status');
    if (status) status.textContent = `กำลังอัปโหลด ${file.name}...`;
    try {
      const buf = await file.arrayBuffer();
      const res = await fetch(`${api.mediaBaseUrl()}/api/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent(file.name),
          'X-Media-Kind': kind
        },
        body: buf
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Upload failed');
      if (status) status.textContent = `อัปโหลดสำเร็จ: ${data.name} ✓`;
      api.playSfx('select');
      await refreshUserMedia();
      return data;
    } catch (err) {
      if (status) status.textContent = `อัปโหลดไม่สำเร็จ: ${err.message}`;
      return null;
    }
  }

  function getSavedWallpapers() {
    const list = api.getState().savedWallpapers;
    return Array.isArray(list) ? list : [];
  }

  async function addSavedWallpaper({ name, url, type, applyNow }) {
    const trimmedUrl = String(url || '').trim();
    if (!trimmedUrl) return;
    const finalType = detectMediaType(trimmedUrl, type);
    const finalName = String(name || '').trim() || deriveNameFromUrl(trimmedUrl);
    const status = shadow.getElementById('upload-status');

    let localUrl = '';
    let thumb = '';
    if (finalType === 'youtube' && api.importYouTubeVideo) {
      if (status) status.textContent = `กำลังดึงวิดีโอ 1080p จาก YouTube (${finalName})...`;
      const imp = await api.importYouTubeVideo(trimmedUrl);
      if (imp && imp.ok && imp.url) {
        localUrl = imp.url;
        thumb = imp.thumb || '';
      } else if (status) {
        status.textContent = `โหลดวิดีโอไม่สำเร็จ: ${(imp && imp.error) || 'unknown'}`;
      }
    }

    const existingList = getSavedWallpapers();
    const dupIdx = existingList.findIndex((item) => item.url === trimmedUrl);
    let nextList;
    if (dupIdx >= 0) {
      nextList = existingList.map((item, idx) =>
        idx === dupIdx ? { ...item, name: finalName, type: finalType, localUrl: localUrl || item.localUrl, thumb: thumb || item.thumb } : item
      );
    } else {
      const entry = {
        id: `wp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: finalName,
        url: trimmedUrl,
        localUrl,
        thumb,
        type: finalType,
        addedAt: Date.now()
      };
      nextList = [entry, ...existingList];
    }

    const patch = { savedWallpapers: nextList };
    if (applyNow) {
      patch.wpEnabled = true;
      if (finalType === 'youtube' && localUrl) {
        patch.wpMode = 'video';
        patch.customVideo = localUrl;
      } else if (finalType === 'video' || finalType === 'youtube') {
        patch.wpMode = finalType;
        patch.customVideo = trimmedUrl;
      } else {
        patch.wpMode = 'image';
        patch.customWallpaper = trimmedUrl;
      }
    }
    api.saveState(patch);
    api.playSfx('select');
    if (status) status.textContent = applyNow ? `บันทึกและเล่นวิดีโอ “${finalName}” (HD) แล้ว ✓` : `บันทึก “${finalName}” เข้าคลังแล้ว ✓`;
    syncControls();
    renderSavedGallery();
  }

  function removeSavedWallpaper(url, isLocalUpload) {
    const nextList = getSavedWallpapers().filter((item) => item.url !== url);
    const s = api.getState();
    const patch = { savedWallpapers: nextList };
    if (s.customWallpaper === url) patch.customWallpaper = '';
    if (s.customVideo === url) patch.customVideo = '';
    api.saveState(patch);

    if (isLocalUpload && url.startsWith('user_media/')) {
      fetch(`${api.mediaBaseUrl()}/api/media?file=${encodeURIComponent(url)}`, { method: 'DELETE' })
        .then(() => refreshUserMedia())
        .catch(() => {});
    } else {
      renderSavedGallery();
    }
    api.playSfx('click');
  }

  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: "Segoe UI", "Noto Sans Thai", system-ui, sans-serif; }
      dialog.st-dialog {
        margin: auto;
        width: min(880px, 94vw);
        max-height: 90vh;
        border: 2px solid #ffffff;
        border-radius: 18px;
        padding: 0;
        overflow: hidden;
        background: #f4faff;
        color: #153052;
        box-shadow: 0 28px 72px rgba(8, 35, 76, 0.45);
      }
      dialog.st-dialog:modal { overscroll-behavior: contain; }
      dialog.st-dialog::backdrop {
        background: rgba(10, 28, 56, 0.56);
        backdrop-filter: blur(4px);
        overflow: hidden;
        overscroll-behavior: contain;
      }
      .st-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 15px 22px;
        background: linear-gradient(120deg, #128afa 0%, #38bdf8 100%);
        color: #ffffff;
      }
      .st-head h1 { font-size: 18px; font-weight: 900; letter-spacing: 0.01em; }
      .st-head p { font-size: 11.5px; opacity: 0.92; margin-top: 2px; }
      .st-close {
        width: 34px; height: 34px; border-radius: 999px; border: none;
        background: rgba(255,255,255,0.22); color: #fff; font-size: 16px; font-weight: 900; cursor: pointer;
      }
      .st-close:hover { background: rgba(255,255,255,0.36); }

      .st-tabs {
        display: flex; gap: 8px; padding: 10px 22px 0; background: #e8f4fd; border-bottom: 1.5px solid rgba(18,138,250,0.18);
      }
      .st-tab {
        border: none; background: transparent; color: #456891; font-weight: 800; font-size: 13px;
        padding: 9px 16px; border-radius: 10px 10px 0 0; cursor: pointer;
      }
      .st-tab.active {
        background: #f4faff; color: #128afa; box-shadow: 0 -2px 0 #128afa inset;
      }

      .st-body {
        padding: 16px 22px 22px;
        overflow-y: auto;
        max-height: calc(90vh - 130px);
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .panel { display: none; flex-direction: column; gap: 14px; }
      .panel.active { display: flex; }

      .section {
        background: #ffffff;
        border: 1.5px solid rgba(56, 189, 248, 0.28);
        border-radius: 14px;
        padding: 14px 16px;
      }
      .sec-title {
        font-size: 13px; font-weight: 900; color: #1e3a5f; margin-bottom: 10px;
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
      }

      .theme-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .theme-card {
        border: 2px solid rgba(18,138,250,0.20); border-radius: 12px; padding: 11px 12px;
        cursor: pointer; background: #f8fcff; text-align: left; transition: all 0.14s ease;
      }
      .theme-card.active { border-color: #128afa; background: rgba(18,138,250,0.10); box-shadow: 0 4px 14px rgba(18,138,250,0.18); }
      .theme-card b { display: block; font-size: 13.5px; color: #153052; }
      .theme-card span { font-size: 11px; color: #456891; }

      .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 0; flex-wrap: wrap; }
      .row label { font-size: 12.5px; font-weight: 700; color: #153052; }
      .seg { display: inline-flex; gap: 6px; flex-wrap: wrap; }
      .btn {
        border: 1.5px solid rgba(18,138,250,0.35); background: #ffffff; color: #1e3a5f;
        padding: 6px 11px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;
        transition: all 0.12s ease;
      }
      .btn:hover { filter: brightness(0.97); }
      .btn.active, .btn.primary { background: #128afa; color: #ffffff; border-color: #128afa; }
      .btn.pink { background: #f472b6; color: #ffffff; border-color: #f472b6; }
      .btn.navy { background: #1e3a5f; color: #ffffff; border-color: #1e3a5f; }

      input[type="text"], input[type="url"], select {
        border: 1.5px solid rgba(18,138,250,0.32); border-radius: 8px; padding: 7px 10px;
        font-size: 12.5px; color: #153052; background: #f8fcff;
      }
      input[type="range"] { width: 170px; accent-color: #128afa; }
      input[type="checkbox"] { width: 18px; height: 18px; accent-color: #128afa; cursor: pointer; }

      /* URL Save Form */
      .url-form {
        display: grid;
        grid-template-columns: 1.8fr 1fr auto;
        gap: 8px;
        margin-bottom: 10px;
      }
      .url-actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        margin-bottom: 12px;
      }

      /* Visual Saved Wallpaper Gallery */
      .wp-gallery {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px;
      }
      .wp-card {
        position: relative;
        border: 2px solid rgba(18, 138, 250, 0.22);
        border-radius: 12px;
        overflow: hidden;
        background: #eef7ff;
        cursor: pointer;
        transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
        display: flex;
        flex-direction: column;
      }
      .wp-card:hover {
        transform: translateY(-2px);
        border-color: #128afa;
        box-shadow: 0 8px 18px rgba(18, 138, 250, 0.18);
      }
      .wp-card.active {
        border-color: #f472b6;
        box-shadow: 0 0 0 2px rgba(244, 114, 182, 0.30), 0 8px 20px rgba(18, 138, 250, 0.22);
      }
      .wp-thumb {
        position: relative;
        height: 92px;
        background: linear-gradient(135deg, #1e3a5f, #128afa);
        overflow: hidden;
        display: grid;
        place-items: center;
      }
      .wp-thumb img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .wp-thumb-vid {
        color: #ffffff;
        font-size: 12px;
        font-weight: 900;
        letter-spacing: 0.04em;
        text-align: center;
        padding: 6px;
      }
      .wp-type-pill {
        position: absolute;
        top: 6px;
        left: 6px;
        padding: 2px 7px;
        border-radius: 5px;
        font-size: 9.5px;
        font-weight: 900;
        background: rgba(30, 58, 95, 0.86);
        color: #fde047;
      }
      .wp-active-pill {
        position: absolute;
        bottom: 6px;
        left: 6px;
        padding: 2px 7px;
        border-radius: 5px;
        font-size: 9.5px;
        font-weight: 900;
        background: #f472b6;
        color: #ffffff;
      }
      .wp-del {
        position: absolute;
        top: 5px;
        right: 5px;
        width: 22px;
        height: 22px;
        border-radius: 999px;
        border: none;
        background: rgba(15, 23, 42, 0.72);
        color: #ffffff;
        font-size: 11px;
        font-weight: 900;
        cursor: pointer;
        display: grid;
        place-items: center;
      }
      .wp-del:hover { background: #ef4444; }
      .wp-meta {
        padding: 7px 9px;
        display: flex;
        flex-direction: column;
        gap: 2px;
        background: #ffffff;
      }
      .wp-name {
        font-size: 12px;
        font-weight: 800;
        color: #153052;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wp-sub {
        font-size: 10px;
        color: #5b7ba0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .media-list { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
      .media-chip {
        display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px;
        border-radius: 8px; border: 1px solid rgba(18,138,250,0.32); background: #f0f8ff;
        font-size: 11.5px; font-weight: 700; cursor: pointer;
      }
      .media-chip.active { background: #128afa; color: #ffffff; }
      .status-bar { font-size: 11.5px; font-weight: 800; color: #128afa; min-height: 18px; }

      @media (max-width: 680px) {
        .url-form { grid-template-columns: 1fr; }
        .wp-gallery { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    </style>
    <dialog class="st-dialog" id="st-dialog" aria-labelledby="st-title">
      <div class="st-head">
        <div>
          <h1 id="st-title">Shittim Chest Studio — Blue Archive</h1>
          <p>บันทึกคลังวอลเปเปอร์ URL / ไฟล์ภาพนิ่ง-วิดีโอ, หน้าเลือกโมเดล Campaign และน้องอโรนาค่ะ!</p>
        </div>
        <button type="button" class="st-close" id="st-close" aria-label="Close Studio">✕</button>
      </div>
      <div class="st-tabs">
        <button type="button" class="st-tab active" data-tab="wp">🎨 คลังวอลเปเปอร์ & ธีม</button>
        <button type="button" class="st-tab" data-tab="arona">🎀 อโรนา & ตัวเลือกโมเดล</button>
      </div>
      <div class="st-body">
        <div class="panel active" id="panel-wp">
          <div class="section">
            <div class="sec-title"><span>พรีเซ็ตโทนสี Shittim Chest</span></div>
            <div class="theme-grid" id="theme-grid"></div>
          </div>

          <div class="section">
            <div class="sec-title">
              <span>💾 บันทึกวอลเปเปอร์จาก URL หรืออัปโหลดไฟล์ (เก็บไว้เลือกซ้ำได้ตลอด!)</span>
              <span class="status-bar" id="upload-status"></span>
            </div>
            <div class="url-form">
              <input type="url" id="in-wp-url" placeholder="วางลิงก์รูปภาพ, วิดีโอ (.mp4/.webm) หรือ YouTube URL..." />
              <input type="text" id="in-wp-name" placeholder="ตั้งชื่อ (ไม่ใส่ก็ได้ค่ะ)" />
              <select id="in-wp-type" aria-label="Media type">
                <option value="auto">Auto</option>
                <option value="image">รูปภาพ</option>
                <option value="video">วิดีโอ</option>
                <option value="youtube">YouTube</option>
              </select>
            </div>
            <div class="url-actions">
              <div class="seg">
                <button type="button" class="btn primary" id="btn-save-apply">✨ บันทึก & ใช้งานทันที</button>
                <button type="button" class="btn navy" id="btn-save-only">💾 บันทึกเก็บเข้าคลัง</button>
              </div>
              <div class="seg">
                <button type="button" class="btn" id="btn-up-img">+ อัปโหลดรูป</button>
                <button type="button" class="btn pink" id="btn-up-vid">+ อัปโหลดวิดีโอ</button>
              </div>
            </div>
            <input type="file" id="in-img" accept="image/*" hidden />
            <input type="file" id="in-vid" accept="video/mp4,video/webm" hidden />

            <div class="wp-gallery" id="wp-gallery"></div>
          </div>

          <div class="section">
            <div class="sec-title"><span>ตั้งค่าการแสดงผลพื้นหลัง & เอฟเฟกต์เคลื่อนไหว</span></div>
            <div class="row">
              <label>โหมดพื้นหลัง</label>
              <div class="seg" id="wp-mode-seg">
                <button type="button" class="btn" data-mode="image">ภาพนิ่ง</button>
                <button type="button" class="btn" data-mode="video">วิดีโอเคลื่อนไหว</button>
                <button type="button" class="btn" data-mode="pure">สีไล่ระดับสะอาด</button>
              </div>
            </div>
            <div class="row">
              <label>เอฟเฟกต์ Live Canvas ทับพื้นหลัง</label>
              <div class="seg" id="canvas-seg">
                <button type="button" class="btn" data-cv="shittim_water">คลื่นน้ำ Shittim</button>
                <button type="button" class="btn" data-cv="shittim_stars">ละอองดาว Schale</button>
                <button type="button" class="btn" data-cv="none">ปิด</button>
              </div>
            </div>
            <div class="row">
              <label for="dim-range">ความเข้มฉากหลัง (Dimming): <b id="dim-val"></b>%</label>
              <input id="dim-range" type="range" min="0" max="85" step="2" />
            </div>
          </div>
        </div>

        <div class="panel" id="panel-arona">
          <div class="section">
            <div class="sec-title"><span>น้องอโรนา & การสลับโหมดอัตโนมัติ (Overlay ↔ Sidecar)</span></div>
            <div class="row">
              <label for="chk-arona">แสดงอโรนา Overlay ด้านขวา (ซ่อนอัตโนมัติเมื่อเปิด Official Sidecar)</label>
              <input type="checkbox" id="chk-arona" />
            </div>
            <div class="row">
              <label for="arona-scale">ขนาดน้องอโรนา: <b id="scale-val"></b>%</label>
              <input id="arona-scale" type="range" min="70" max="135" step="5" />
            </div>
            <div class="row">
              <label>เปลี่ยนรูป/สไปรต์น้องอโรนา (PNG/WebP/GIF พื้นใส)</label>
              <div class="seg">
                <button type="button" class="btn primary" id="btn-up-arona">+ อัปโหลดรูปอโรนาใหม่</button>
                <button type="button" class="btn" id="btn-reset-arona">ใช้ภาพเริ่มต้น</button>
              </div>
            </div>
            <input type="file" id="in-arona" accept="image/*" hidden />
            <div class="media-list" id="arona-media-list"></div>
          </div>

          <div class="section">
            <div class="sec-title"><span>Campaign Model Picker & หน้าเปิดแอป</span></div>
            <div class="row">
              <label for="chk-momo">💬 โหมดแชตสไตล์ MomoTalk (รูปโปรไฟล์อโรนา + บับเบิลเซนเซ)</label>
              <input type="checkbox" id="chk-momo" />
            </div>
            <div class="row">
              <label for="chk-picker">ใช้ตัวเลือกโมเดล Gemini สไตล์ Blue Archive Campaign</label>
              <input type="checkbox" id="chk-picker" />
            </div>
            <div class="row">
              <label for="chk-boot">แสดงฉากเปิดแอป Shittim Chest Boot Intro</label>
              <input type="checkbox" id="chk-boot" />
            </div>
            <div class="row">
              <label for="chk-sfx">เปิดเสียงเอฟเฟกต์ Shittim UI</label>
              <input type="checkbox" id="chk-sfx" />
            </div>
            <div class="row">
              <label for="in-sensei">ชื่อ Sensei บนหน้า Boot</label>
              <input type="text" id="in-sensei" />
            </div>
            <div class="row">
              <label for="in-uid">รหัส UID</label>
              <input type="text" id="in-uid" />
            </div>
          </div>
        </div>
      </div>
    </dialog>
  `;

  document.body.appendChild(host);
  const dialog = shadow.getElementById('st-dialog');

  function syncControls() {
    const s = api.getState();
    const theme = api.getActiveTheme();

    const tg = shadow.getElementById('theme-grid');
    tg.innerHTML = '';
    api.THEME_KEYS.forEach((key) => {
      const t = api.THEMES[key];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-card' + (s.themeKey === key ? ' active' : '');
      btn.innerHTML = `<b>${api.escapeHtml(key)}</b><span>${api.escapeHtml(t.concept || '')}</span>`;
      btn.addEventListener('click', () => {
        api.playSfx('select');
        api.saveState({ themeKey: key, dimming: null, canvasPreset: t.canvasPreset || 'shittim_water' });
        syncControls();
        renderSavedGallery();
      });
      tg.appendChild(btn);
    });

    shadow.querySelectorAll('#wp-mode-seg .btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === (s.wpMode || 'image'));
    });
    shadow.querySelectorAll('#canvas-seg .btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.cv === (s.canvasPreset || 'shittim_water'));
    });

    const dim = s.dimming !== null && s.dimming !== undefined ? s.dimming : (theme.dimming ?? 14);
    shadow.getElementById('dim-range').value = String(dim);
    shadow.getElementById('dim-val').textContent = String(dim);

    shadow.getElementById('chk-arona').checked = s.aronaOverlay !== false;
    shadow.getElementById('arona-scale').value = String(s.aronaScale || 100);
    shadow.getElementById('scale-val').textContent = String(s.aronaScale || 100);
    shadow.getElementById('chk-momo').checked = s.momotalkChat !== false;
    shadow.getElementById('chk-picker').checked = s.campaignPicker !== false;
    shadow.getElementById('chk-boot').checked = s.bootIntro !== false;
    shadow.getElementById('chk-sfx').checked = s.sfxEnabled !== false;
    shadow.getElementById('in-sensei').value = s.senseiName || 'Origami Sensei';
    shadow.getElementById('in-uid').value = s.senseiUid || 'SCHALE-001';
  }

  function renderSavedGallery() {
    const s = api.getState();
    const theme = api.getActiveTheme();
    const gallery = shadow.getElementById('wp-gallery');
    if (!gallery) return;
    gallery.innerHTML = '';

    const items = [];
    const seen = new Set();

    // 1. Default Shittim Classroom preset
    const defaultUrl = theme.wallpaper || 'assets/bg/shittim-classroom.jpg';
    items.push({
      name: 'Shittim Classroom (Default)',
      url: '',
      previewUrl: api.resolveMediaUrl(defaultUrl),
      type: 'image',
      source: 'DEFAULT',
      removable: false,
      active: s.wpMode === 'image' && !s.customWallpaper
    });

    // 2. Saved URLs & bookmarked wallpapers (persisted in theme_config.json!)
    for (const entry of getSavedWallpapers()) {
      if (!entry || !entry.url || seen.has(entry.url)) continue;
      seen.add(entry.url);
      if (entry.localUrl) seen.add(entry.localUrl);
      const ytId = api.extractYouTubeId ? api.extractYouTubeId(entry.url) : '';
      const isYt = Boolean(ytId) || entry.type === 'youtube';
      const isVid = !isYt && entry.type === 'video';
      const isActive = isYt
        ? ((s.wpMode === 'video' && entry.localUrl && s.customVideo === entry.localUrl) ||
           ((s.wpMode === 'youtube' || s.wpMode === 'video') && (s.customVideo === entry.url || s.customWallpaper === entry.url)))
        : isVid
          ? (s.wpMode === 'video' && s.customVideo === entry.url)
          : (s.wpMode === 'image' && s.customWallpaper === entry.url);
      items.push({
        name: entry.name || deriveNameFromUrl(entry.url),
        url: entry.url,
        localUrl: entry.localUrl || '',
        previewUrl: isYt ? (entry.thumb || api.getYouTubeThumbUrl(ytId)) : api.resolveMediaUrl(entry.url),
        type: isYt ? 'youtube' : (isVid ? 'video' : 'image'),
        source: isYt ? 'YOUTUBE' : (entry.url.startsWith('user_media/') ? 'UPLOAD' : 'URL'),
        removable: true,
        isLocalUpload: entry.url.startsWith('user_media/'),
        active: isActive
      });
    }

    // 3. Any local uploaded files not yet in savedWallpapers
    for (const img of (userMedia.images || [])) {
      if (seen.has(img.url)) continue;
      seen.add(img.url);
      items.push({
        name: img.name,
        url: img.url,
        previewUrl: api.resolveMediaUrl(img.url),
        type: 'image',
        source: 'UPLOAD',
        removable: true,
        isLocalUpload: true,
        active: s.wpMode === 'image' && s.customWallpaper === img.url
      });
    }
    for (const vid of (userMedia.videos || [])) {
      if (seen.has(vid.url)) continue;
      seen.add(vid.url);
      items.push({
        name: vid.name,
        url: vid.url,
        previewUrl: api.resolveMediaUrl(vid.url),
        type: 'video',
        source: 'UPLOAD',
        removable: true,
        isLocalUpload: true,
        active: s.wpMode === 'video' && s.customVideo === vid.url
      });
    }

    items.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'wp-card' + (item.active ? ' active' : '');
      card.title = item.url || 'Shittim Classroom Default';

      const thumbHtml = item.type === 'video'
        ? `<div class="wp-thumb-vid">🎬 LIVE VIDEO<br/><span style="font-size:10px;opacity:0.85">${api.escapeHtml(item.source)}</span></div>`
        : `<img src="${api.escapeHtml(item.previewUrl)}" alt="${api.escapeHtml(item.name)}" loading="lazy" />`;

      card.innerHTML = `
        <div class="wp-thumb">
          ${thumbHtml}
          <span class="wp-type-pill">${item.type === 'youtube' ? '▶ YOUTUBE' : (item.type === 'video' ? 'VIDEO' : item.source)}</span>
          ${item.active ? '<span class="wp-active-pill">✓ ใช้งานอยู่</span>' : ''}
          ${item.removable ? '<button type="button" class="wp-del" title="ลบออกจากคลัง">✕</button>' : ''}
        </div>
        <div class="wp-meta">
          <div class="wp-name">${api.escapeHtml(item.name)}</div>
          <div class="wp-sub">${api.escapeHtml(item.url || 'ค่าเริ่มต้น Shittim Chest')}</div>
        </div>
      `;

      card.addEventListener('click', async (ev) => {
        if (ev.target.closest('.wp-del')) {
          ev.stopPropagation();
          removeSavedWallpaper(item.url, item.isLocalUpload);
          return;
        }
        api.playSfx('select');
        if (item.source === 'DEFAULT') {
          api.saveState({ wpEnabled: true, wpMode: 'image', customWallpaper: '' });
        } else if (item.type === 'youtube') {
          if (item.localUrl) {
            api.saveState({ wpEnabled: true, wpMode: 'video', customVideo: item.localUrl });
          } else {
            const stBar = shadow.getElementById('upload-status');
            if (stBar) stBar.textContent = `กำลังโหลดวิดีโอ HD 1080p: ${item.name}...`;
            const imp = await api.importYouTubeVideo(item.url);
            if (imp && imp.ok && imp.url) {
              api.saveState({ wpEnabled: true, wpMode: 'video', customVideo: imp.url });
              if (stBar) stBar.textContent = `พร้อมเล่น HD แล้ว: ${item.name} ✓`;
            } else if (stBar) {
              stBar.textContent = `โหลดวิดีโอไม่สำเร็จ: ${(imp && imp.error) || 'error'}`;
            }
          }
        } else if (item.type === 'video') {
          api.saveState({ wpEnabled: true, wpMode: 'video', customVideo: item.url });
        } else {
          api.saveState({ wpEnabled: true, wpMode: 'image', customWallpaper: item.url });
        }
        syncControls();
        renderSavedGallery();
      });

      gallery.appendChild(card);
    });
  }

  function renderAronaList() {
    const s = api.getState();
    const aronaList = shadow.getElementById('arona-media-list');
    if (!aronaList) return;
    aronaList.innerHTML = '';
    (userMedia.arona || []).forEach((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'media-chip' + (s.aronaCustomSprite === item.url ? ' active' : '');
      b.textContent = `🎀 ${item.name}`;
      b.addEventListener('click', () => {
        api.playSfx('select');
        api.saveState({ aronaCustomSprite: item.url });
        renderAronaList();
      });
      aronaList.appendChild(b);
    });
  }

  // Tabs
  shadow.querySelectorAll('.st-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      api.playSfx('click');
      shadow.querySelectorAll('.st-tab').forEach((t) => t.classList.toggle('active', t === tab));
      shadow.getElementById('panel-wp').classList.toggle('active', tab.dataset.tab === 'wp');
      shadow.getElementById('panel-arona').classList.toggle('active', tab.dataset.tab === 'arona');
    });
  });

  // URL Save buttons
  const handleUrlSave = (applyNow) => {
    const urlInput = shadow.getElementById('in-wp-url');
    const nameInput = shadow.getElementById('in-wp-name');
    const typeSelect = shadow.getElementById('in-wp-type');
    const rawUrl = urlInput.value.trim();
    if (!rawUrl) {
      shadow.getElementById('upload-status').textContent = 'กรุณาวางลิงก์ URL ก่อนนะคะเซนเซ!';
      urlInput.focus();
      return;
    }
    addSavedWallpaper({
      name: nameInput.value.trim(),
      url: rawUrl,
      type: typeSelect.value,
      applyNow
    });
    urlInput.value = '';
    nameInput.value = '';
  };

  shadow.getElementById('btn-save-apply').addEventListener('click', () => handleUrlSave(true));
  shadow.getElementById('btn-save-only').addEventListener('click', () => handleUrlSave(false));
  shadow.getElementById('in-wp-url').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleUrlSave(true);
  });

  // Mode & Canvas controls
  shadow.querySelectorAll('#wp-mode-seg .btn').forEach((b) => {
    b.addEventListener('click', () => {
      api.playSfx('click');
      api.saveState({ wpEnabled: true, wpMode: b.dataset.mode });
      syncControls();
      renderSavedGallery();
    });
  });
  shadow.querySelectorAll('#canvas-seg .btn').forEach((b) => {
    b.addEventListener('click', () => {
      api.playSfx('click');
      api.saveState({ canvasPreset: b.dataset.cv });
      syncControls();
    });
  });
  shadow.getElementById('dim-range').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    shadow.getElementById('dim-val').textContent = String(v);
    api.saveState({ dimming: v });
  });

  // File Uploads (auto-save to gallery too!)
  shadow.getElementById('btn-up-img').addEventListener('click', () => shadow.getElementById('in-img').click());
  shadow.getElementById('btn-up-vid').addEventListener('click', () => shadow.getElementById('in-vid').click());
  shadow.getElementById('btn-up-arona').addEventListener('click', () => shadow.getElementById('in-arona').click());

  shadow.getElementById('in-img').addEventListener('change', async (e) => {
    const data = await uploadFile(e.target.files[0], 'image');
    if (data) addSavedWallpaper({ name: data.name, url: data.url, type: 'image', applyNow: true });
    e.target.value = '';
  });
  shadow.getElementById('in-vid').addEventListener('change', async (e) => {
    const data = await uploadFile(e.target.files[0], 'video');
    if (data) addSavedWallpaper({ name: data.name, url: data.url, type: 'video', applyNow: true });
    e.target.value = '';
  });
  shadow.getElementById('in-arona').addEventListener('change', async (e) => {
    const data = await uploadFile(e.target.files[0], 'arona');
    if (data) { api.saveState({ aronaCustomSprite: data.url }); syncControls(); }
    e.target.value = '';
  });
  shadow.getElementById('btn-reset-arona').addEventListener('click', () => {
    api.playSfx('click');
    api.saveState({ aronaCustomSprite: '' });
    renderAronaList();
  });

  shadow.getElementById('chk-arona').addEventListener('change', (e) => api.saveState({ aronaOverlay: e.target.checked }));
  shadow.getElementById('arona-scale').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    shadow.getElementById('scale-val').textContent = String(v);
    api.saveState({ aronaScale: v });
  });
  shadow.getElementById('chk-momo').addEventListener('change', (e) => api.saveState({ momotalkChat: e.target.checked }));
  shadow.getElementById('chk-picker').addEventListener('change', (e) => api.saveState({ campaignPicker: e.target.checked }));
  shadow.getElementById('chk-boot').addEventListener('change', (e) => api.saveState({ bootIntro: e.target.checked }));
  shadow.getElementById('chk-sfx').addEventListener('change', (e) => api.saveState({ sfxEnabled: e.target.checked }));
  shadow.getElementById('in-sensei').addEventListener('change', (e) => api.saveState({ senseiName: e.target.value.trim() || 'Origami Sensei' }));
  shadow.getElementById('in-uid').addEventListener('change', (e) => api.saveState({ senseiUid: e.target.value.trim() || 'SCHALE-001' }));

  shadow.getElementById('st-close').addEventListener('click', () => {
    api.playSfx('click');
    dialog.close('close');
  });
  api.attachDialogLightDismiss(dialog, Date.now());
  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
    if (host.isConnected) host.remove();
  });

  syncControls();
  renderSavedGallery();
  renderAronaList();
  refreshUserMedia();
  dialog.showModal();
};
