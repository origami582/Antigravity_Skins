window.__SHITTIM_LAZY_BOOT__ = function (api) {
  const HOST_ID = 'shittim-boot-host';
  const existing = document.getElementById(HOST_ID);
  if (existing) existing.remove();

  const st = api.getState();
  const theme = api.getActiveTheme();
  const aronaUrl = api.resolveMediaUrl(st.aronaCustomSprite || theme.agentAvatar || 'assets/arona/arona-full.png');
  const classroomUrl = api.resolveMediaUrl(st.customWallpaper || theme.wallpaper || 'assets/bg/shittim-classroom.jpg');

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:auto;';
  const shadow = host.attachShadow({ mode: 'open' });

  const sensei = api.escapeHtml(st.senseiName || 'Origami Sensei');
  const uid = api.escapeHtml(st.senseiUid || 'SCHALE-001');
  const lvl = Number(st.senseiLevel) || 99;

  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: "Segoe UI", "Noto Sans Thai", system-ui, sans-serif; }
      .boot-root {
        position: fixed;
        inset: 0;
        background: linear-gradient(135deg, #e0f4ff 0%, #7dd3fc 52%, #128afa 100%);
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 1;
        transition: opacity 0.45s ease, transform 0.45s ease;
        cursor: pointer;
      }
      .boot-root.fade-out {
        opacity: 0;
        transform: scale(1.03);
        pointer-events: none;
      }
      .boot-bg {
        position: absolute;
        inset: 0;
        background: url("${classroomUrl}") center / cover no-repeat;
        opacity: 0.24;
        filter: blur(2px);
      }
      .boot-diag {
        position: absolute;
        inset: -20% -10%;
        background: linear-gradient(112deg, transparent 42%, rgba(255,255,255,0.58) 42.3%, rgba(255,255,255,0.58) 76%, rgba(18,138,250,0.28) 76.3%);
        pointer-events: none;
      }
      .boot-card {
        position: relative;
        z-index: 2;
        width: min(760px, 92vw);
        display: grid;
        grid-template-columns: 1.15fr 0.85fr;
        align-items: center;
        gap: 20px;
        padding: 32px 36px;
        border-radius: 22px;
        background: rgba(255, 255, 255, 0.90);
        border: 2px solid rgba(255, 255, 255, 0.95);
        box-shadow: 0 24px 64px rgba(14, 65, 130, 0.28);
        animation: cardIn 0.55s cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      @keyframes cardIn {
        from { opacity: 0; transform: translateY(22px) scale(0.97); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .sensei-pill {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        padding: 6px 16px;
        background: #1e3a5f;
        color: #ffffff;
        border-radius: 6px;
        transform: skewX(-10deg);
        font-weight: 800;
        font-size: 13px;
        margin-bottom: 14px;
        box-shadow: 0 6px 16px rgba(30, 58, 95, 0.26);
      }
      .sensei-pill > span { transform: skewX(10deg); }
      .lv-tag { color: #fde047; }
      .title {
        font-size: 30px;
        font-weight: 900;
        color: #153052;
        letter-spacing: -0.02em;
        line-height: 1.12;
      }
      .title span { color: #128afa; }
      .subtitle {
        margin-top: 8px;
        font-size: 13.5px;
        color: #456891;
        font-weight: 600;
      }
      .quote {
        margin-top: 16px;
        padding: 12px 14px;
        background: linear-gradient(135deg, rgba(18,138,250,0.10), rgba(56,189,248,0.16));
        border-left: 4px solid #128afa;
        border-radius: 0 12px 12px 0;
        color: #153052;
        font-size: 13.5px;
        line-height: 1.5;
        font-weight: 600;
      }
      .progress-wrap {
        margin-top: 18px;
      }
      .progress-meta {
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        font-weight: 800;
        color: #128afa;
        letter-spacing: 0.08em;
        margin-bottom: 6px;
      }
      .progress-track {
        height: 8px;
        border-radius: 999px;
        background: rgba(18, 138, 250, 0.16);
        overflow: hidden;
      }
      .progress-bar {
        height: 100%;
        width: 0%;
        border-radius: 999px;
        background: linear-gradient(90deg, #128afa, #38bdf8, #fde047);
        transition: width 2.1s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .arona-stage {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        height: 270px;
      }
      .halo-ring {
        position: absolute;
        width: 210px;
        height: 210px;
        border-radius: 50%;
        border: 3px dashed rgba(56, 189, 248, 0.55);
        animation: spin 12s linear infinite;
      }
      @keyframes spin { to { transform: rotate(360deg); } }
      .arona-img {
        position: relative;
        z-index: 2;
        max-height: 268px;
        width: auto;
        filter: drop-shadow(0 12px 22px rgba(18, 138, 250, 0.28));
        animation: aronaFloat 2.6s ease-in-out infinite;
      }
      @keyframes aronaFloat {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-7px); }
      }
      .skip-hint {
        position: absolute;
        bottom: 22px;
        right: 28px;
        z-index: 3;
        font-size: 12px;
        font-weight: 700;
        color: #1e3a5f;
        background: rgba(255,255,255,0.85);
        padding: 6px 14px;
        border-radius: 999px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.12);
      }
    </style>
    <div class="boot-root" id="boot-root" title="Click anywhere or press Esc to skip">
      <div class="boot-bg"></div>
      <div class="boot-diag"></div>
      <div class="boot-card">
        <div>
          <div class="sensei-pill"><span class="lv-tag">Lv.${lvl}</span><span>${sensei}</span><span style="opacity:0.7">| ${uid}</span></div>
          <div class="title">SHITTIM <span>CHEST</span></div>
          <div class="subtitle">SCHALE OS • ANTIGRAVITY INTERFACE</div>
          <div class="quote">
            “ยินดีต้อนรับกลับมาค่ะ ${sensei}! อโรนาเตรียมห้องเรียน Shittim Chest กับระบบทั้งหมดไว้พร้อมแล้วค่ะ~”
          </div>
          <div class="progress-wrap">
            <div class="progress-meta"><span>SYNCHRONIZING HALO LINK</span><span id="boot-pct">100%</span></div>
            <div class="progress-track"><div class="progress-bar" id="boot-bar"></div></div>
          </div>
        </div>
        <div class="arona-stage">
          <div class="halo-ring"></div>
          <img class="arona-img" src="${aronaUrl}" alt="Arona" />
        </div>
      </div>
      <div class="skip-hint">คลิกที่ใดก็ได้ หรือกด Esc เพื่อเข้าใช้งานทันที ▸</div>
    </div>
  `;

  document.body.appendChild(host);
  api.playSfx('boot');

  const root = shadow.getElementById('boot-root');
  const bar = shadow.getElementById('boot-bar');
  requestAnimationFrame(() => { if (bar) bar.style.width = '100%'; });

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    window.removeEventListener('keydown', onKey, true);
    if (root) root.classList.add('fade-out');
    setTimeout(() => { if (host.isConnected) host.remove(); }, 460);
  };
  const onKey = (e) => {
    if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
      dismiss();
    }
  };
  window.addEventListener('keydown', onKey, true);
  if (root) root.addEventListener('click', dismiss);

  const timer = setTimeout(dismiss, 2700);
  api.registerCleanup(() => {
    clearTimeout(timer);
    dismiss();
  });
};
