window.__SHITTIM_LAZY_ARONA_OVERLAY__ = function (api) {
  const HOST_ID = 'shittim-arona-overlay-host';
  const prev = document.getElementById(HOST_ID);
  if (prev) prev.remove();

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;right:14px;bottom:86px;z-index:2147482000;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });

  const MOODS = [
    { id: 'happy', icon: '＞＜', label: 'ร่าเริง', color: '#128afa' },
    { id: 'blush', icon: '///', label: 'เขิน~', color: '#f472b6' },
    { id: 'sparkle', icon: '✦', label: 'ตาเป็นประกาย', color: '#f59e0b' },
    { id: 'pout', icon: '・ε・', label: 'งอแงขอขนม', color: '#6366f1' }
  ];

  const IDLE_LINES = [
    'Origami เซนเซ~ วันนี้มีเค้กสตรอว์เบอร์รีให้อโรนามั้ยคะ? 🍰',
    'อโรนาคอยเฝ้า Shittim Chest อยู่ข้างขวาให้ตลอดเลยนะคะ!',
    'ถ้าเปิดแผง Shittim Sidecar ด้านขวา อโรนาจะวาร์ปเข้าไปอยู่ในแผงนั้นทันทีเลยค่ะ~',
    'พักสายตานิดนึงก็ได้นะคะ Origami เซนเซ อโรนาเป็นห่วงน้า~',
    'กดลูบหัวอโรนา หรือป้อนพุดดิ้งก็ได้นะคะ! 🍮'
  ];
  const PAT_LINES = [
    'อ๊ะ! ลูบหัวอโรนาอีกแล้ว~ เขินนะคะ Origami เซนเซ! ///',
    'ฮิฮิ~ มือเซนเซอุ่นจังเลยค่ะ! อโรนาจะมีแรงช่วยโค้ดเต็มร้อย!',
    'งื้อ~ ลูบอีกนิดนึงได้มั้ยคะเซนเซ~ ✨',
    'Bond Level เพิ่มขึ้นแล้วค่ะ! เซนเซใจดีที่สุดเลย~'
  ];
  const PUDDING_LINES = [
    'ง่ำๆ! พุดดิ้งคาราเมลอร่อยที่สุดในคิโวทอสเลยค่ะ!! 🍮✨',
    'ลืมเรื่องไดเอตไปก่อนนะคะเซนเซ! ของหวานคือพลังใจของอโรนา~',
    'ขอบคุณสำหรับพุดดิ้งค่ะ Origami เซนเซ! อโรนาพร้อมลุยงานต่อแล้ว!'
  ];
  const THINKING_LINES = [
    'กำลังประมวลผลให้อยู่ค่ะ Origami เซนเซ! Halo Link เต็มกำลัง! ⚡',
    'อโรนากำลังช่วยคิดคำตอบให้เซนเซอย่างสุดความสามารถเลยค่ะ~'
  ];
  const DONE_LINES = [
    'เสร็จเรียบร้อยแล้วค่ะ Origami เซนเซ! เก่งมากเลยค่ะ~ 🎉',
    'ภารกิจสำเร็จ! ขอพุดดิ้งเป็นรางวัลได้มั้ยคะเซนเซ? 🍮'
  ];

  let moodIdx = 0;
  let collapsed = false;
  let sidecarOpen = false;
  let bondPoints = Number(api.getState().bondPoints) || 100;
  let lastBusy = false;
  let bubbleTimer = 0;

  function renderHtml() {
    const st = api.getState();
    const theme = api.getActiveTheme();
    const aronaUrl = api.resolveMediaUrl(st.aronaCustomSprite || theme.agentAvatar || 'assets/arona/arona-full.png');
    const scale = Math.max(70, Math.min(135, Number(st.aronaScale) || 100)) / 100;

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; font-family: "Segoe UI", "Noto Sans Thai", system-ui, sans-serif; }
        .wrap {
          pointer-events: none;
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 8px;
          transition: opacity 0.26s ease, transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
          transform-origin: bottom right;
        }
        .wrap.hidden-sync {
          opacity: 0 !important;
          transform: translateX(42px) scale(0.92) !important;
          pointer-events: none !important;
        }
        .bubble {
          pointer-events: auto;
          max-width: 235px;
          background: rgba(255, 255, 255, 0.95);
          color: #153052;
          border: 1.5px solid #38bdf8;
          border-radius: 14px 14px 4px 14px;
          padding: 9px 12px;
          font-size: 12px;
          font-weight: 700;
          line-height: 1.45;
          box-shadow: 0 10px 26px rgba(18, 86, 168, 0.20);
          opacity: 0;
          transform: translateY(8px);
          transition: opacity 0.22s ease, transform 0.22s ease;
        }
        .bubble.show { opacity: 1; transform: translateY(0); }

        .stage {
          pointer-events: auto;
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: center;
          transform: scale(${scale});
          transform-origin: bottom right;
          user-select: none;
        }
        .stage.collapsed .full-body,
        .stage.collapsed .actions,
        .stage.collapsed .bond-pill { display: none; }
        .stage:not(.collapsed) .mini-orb { display: none; }

        .full-body {
          position: relative;
          width: 152px;
          height: 248px;
          display: flex;
          align-items: flex-end;
          justify-content: center;
          cursor: pointer;
        }
        .halo-aura {
          position: absolute;
          top: 12px;
          width: 96px;
          height: 96px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(56,189,248,0.42) 0%, rgba(18,138,250,0.0) 70%);
          transition: transform 0.3s ease, opacity 0.3s ease;
          pointer-events: none;
        }
        .full-body.thinking .halo-aura {
          background: radial-gradient(circle, rgba(250,204,21,0.52) 0%, rgba(56,189,248,0.24) 45%, transparent 72%);
          animation: pulseAura 1.1s ease-in-out infinite;
        }
        @keyframes pulseAura {
          0%, 100% { transform: scale(1); opacity: 0.75; }
          50% { transform: scale(1.24); opacity: 1; }
        }
        .arona-img {
          position: relative;
          z-index: 2;
          max-height: 240px;
          width: auto;
          object-fit: contain;
          filter: drop-shadow(0 10px 18px rgba(18, 86, 168, 0.28));
          animation: breathe 3.4s ease-in-out infinite;
          transition: transform 0.16s ease;
        }
        .full-body.thinking .arona-img {
          animation: thinkBob 1.1s ease-in-out infinite;
        }
        .full-body.pat-bounce .arona-img {
          animation: patSquish 0.42s cubic-bezier(0.22, 1, 0.36, 1);
        }
        @keyframes breathe {
          0%, 100% { transform: translateY(0) scaleY(1); }
          50% { transform: translateY(-4px) scaleY(1.012); }
        }
        @keyframes thinkBob {
          0%, 100% { transform: translateY(0) rotate(-1.5deg); }
          50% { transform: translateY(-7px) rotate(1.5deg); }
        }
        @keyframes patSquish {
          0% { transform: scale(1, 1); }
          35% { transform: scale(1.08, 0.91); }
          70% { transform: scale(0.96, 1.05); }
          100% { transform: scale(1, 1); }
        }

        .mood-chip {
          position: absolute;
          top: 8px;
          right: 2px;
          z-index: 4;
          padding: 3px 8px;
          border-radius: 999px;
          background: #128afa;
          color: #ffffff;
          font-size: 10.5px;
          font-weight: 900;
          box-shadow: 0 4px 10px rgba(0,0,0,0.18);
          border: 1.5px solid #ffffff;
        }

        .bond-pill {
          margin-top: 2px;
          padding: 3px 10px;
          border-radius: 6px;
          background: rgba(30, 58, 95, 0.90);
          color: #ffffff;
          font-size: 10.5px;
          font-weight: 800;
          transform: skewX(-8deg);
          border: 1px solid rgba(125, 211, 252, 0.55);
          box-shadow: 0 4px 12px rgba(0,0,0,0.22);
        }
        .bond-pill span { display: inline-block; transform: skewX(8deg); }
        .bond-pill b { color: #fde047; }

        .actions {
          margin-top: 6px;
          display: flex;
          gap: 5px;
          opacity: 0.25;
          transition: opacity 0.18s ease;
        }
        .stage:hover .actions { opacity: 1; }
        .act-btn {
          border: 1.5px solid rgba(255,255,255,0.92);
          background: rgba(18, 138, 250, 0.92);
          color: #ffffff;
          border-radius: 8px;
          padding: 4px 8px;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
          box-shadow: 0 4px 10px rgba(18, 86, 168, 0.26);
          transition: transform 0.12s ease, filter 0.12s ease;
        }
        .act-btn:hover { transform: translateY(-2px); filter: brightness(1.08); }
        .act-btn.pink { background: #f472b6; }
        .act-btn.navy { background: #1e3a5f; }

        /* Collapsed circular Arona icon (Image 2 Guide Mission badge style!) */
        .mini-orb {
          width: 62px;
          height: 62px;
          border-radius: 999px;
          border: 2.5px solid #ffffff;
          background: linear-gradient(135deg, #38bdf8, #128afa);
          box-shadow: 0 8px 22px rgba(18, 138, 250, 0.42);
          cursor: pointer;
          position: relative;
          overflow: hidden;
          display: grid;
          place-items: center;
          transition: transform 0.16s ease;
        }
        .mini-orb:hover { transform: scale(1.08); }
        .mini-orb img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          object-position: center top;
        }
        .mini-tag {
          position: absolute;
          bottom: 0;
          left: 0;
          right: 0;
          background: rgba(30, 58, 95, 0.88);
          color: #fde047;
          font-size: 9px;
          font-weight: 900;
          text-align: center;
          padding: 2px 0;
        }

        .spark {
          position: absolute;
          pointer-events: none;
          font-size: 16px;
          z-index: 8;
          animation: floatSpark 0.9s ease-out forwards;
        }
        @keyframes floatSpark {
          0% { opacity: 1; transform: translate(0, 0) scale(0.8); }
          100% { opacity: 0; transform: translate(var(--dx), -54px) scale(1.25); }
        }
      </style>
      <div class="wrap" id="wrap">
        <div class="bubble" id="bubble"></div>
        <div class="stage" id="stage">
          <div class="full-body" id="arona-body" title="คลิกลูบหัวอโรนา หรือ ลากขึ้น-ลงเพื่อย้ายตำแหน่ง">
            <div class="halo-aura"></div>
            <span class="mood-chip" id="mood-chip">＞＜</span>
            <img class="arona-img" src="${aronaUrl}" alt="Arona Companion" draggable="false" />
          </div>
          <div class="bond-pill"><span>ARONA • Bond <b id="bond-val">${bondPoints}</b></span></div>
          <div class="actions">
            <button type="button" class="act-btn pink" id="btn-pudding" title="ป้อนพุดดิ้งให้อโรนา (+10 Bond)">🍮 พุดดิ้ง</button>
            <button type="button" class="act-btn" id="btn-mood" title="เปลี่ยนสีหน้าอโรนา">✨ สีหน้า</button>
            <button type="button" class="act-btn navy" id="btn-studio" title="เปิด Shittim Studio">🎨</button>
            <button type="button" class="act-btn navy" id="btn-collapse" title="พับเป็นไอคอนกลม">—</button>
          </div>
          <button type="button" class="mini-orb" id="btn-expand" title="เรียกอโรนาออกมา!">
            <img src="${aronaUrl}" alt="Arona" />
            <span class="mini-tag">ARONA</span>
          </button>
        </div>
      </div>
    `;

    wireEvents();
    applyVisibility();
    syncMoodBadge();
  }

  function showBubble(text, ms = 4200) {
    const el = shadow.getElementById('bubble');
    if (!el || collapsed || sidecarOpen) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  function spawnParticles(symbol) {
    const body = shadow.getElementById('arona-body');
    if (!body) return;
    for (let i = 0; i < 4; i++) {
      const s = document.createElement('span');
      s.className = 'spark';
      s.textContent = symbol;
      s.style.left = `${45 + Math.random() * 60}px`;
      s.style.top = `${40 + Math.random() * 60}px`;
      s.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 60)}px`);
      body.appendChild(s);
      setTimeout(() => s.remove(), 920);
    }
  }

  function syncMoodBadge() {
    const chip = shadow.getElementById('mood-chip');
    const m = MOODS[moodIdx % MOODS.length];
    if (chip && m) {
      chip.textContent = m.icon;
      chip.style.background = m.color;
      chip.title = m.label;
    }
  }

  function addBond(delta, eventName) {
    bondPoints += delta;
    const bv = shadow.getElementById('bond-val');
    if (bv) bv.textContent = String(bondPoints);
    api.saveState({ bondPoints }, { skipRemote: false });
    fetch(`${api.mediaBaseUrl()}/api/sidecar/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        addBond: delta,
        mood: MOODS[moodIdx % MOODS.length].id,
        event: eventName
      })
    }).catch(() => {});
  }

  function wireEvents() {
    const body = shadow.getElementById('arona-body');
    const stage = shadow.getElementById('stage');

    // Vertical drag along right edge + click to headpat
    if (body) {
      let dragStartY = 0;
      let startBottom = 86;
      let moved = false;
      body.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        dragStartY = e.clientY;
        startBottom = parseInt(host.style.bottom, 10) || 86;
        moved = false;
        body.setPointerCapture(e.pointerId);
      });
      body.addEventListener('pointermove', (e) => {
        if (!body.hasPointerCapture(e.pointerId)) return;
        const dy = dragStartY - e.clientY;
        if (Math.abs(dy) > 6) moved = true;
        if (moved) {
          const next = Math.max(24, Math.min(window.innerHeight - 280, startBottom + dy));
          host.style.bottom = `${next}px`;
        }
      });
      body.addEventListener('pointerup', (e) => {
        if (body.hasPointerCapture(e.pointerId)) body.releasePointerCapture(e.pointerId);
        if (!moved) {
          api.playSfx('pat');
          body.classList.remove('pat-bounce');
          void body.offsetWidth;
          body.classList.add('pat-bounce');
          moodIdx = 1; // blush!
          syncMoodBadge();
          spawnParticles('💙');
          addBond(5, 'headpat');
          showBubble(PAT_LINES[Math.floor(Math.random() * PAT_LINES.length)]);
        }
      });
    }

    const puddingBtn = shadow.getElementById('btn-pudding');
    if (puddingBtn) {
      puddingBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        api.playSfx('done');
        moodIdx = 2; // sparkle!
        syncMoodBadge();
        spawnParticles('🍮');
        addBond(10, 'pudding');
        showBubble(PUDDING_LINES[Math.floor(Math.random() * PUDDING_LINES.length)]);
      });
    }

    const moodBtn = shadow.getElementById('btn-mood');
    if (moodBtn) {
      moodBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        api.playSfx('click');
        moodIdx = (moodIdx + 1) % MOODS.length;
        syncMoodBadge();
        const m = MOODS[moodIdx];
        showBubble(`เปลี่ยนโหมดสีหน้าเป็น “${m.label}” แล้วค่ะ Origami เซนเซ!`, 2600);
      });
    }

    const studioBtn = shadow.getElementById('btn-studio');
    if (studioBtn) {
      studioBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        api.playSfx('open');
        api.openStudio();
      });
    }

    const collapseBtn = shadow.getElementById('btn-collapse');
    if (collapseBtn) {
      collapseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        api.playSfx('click');
        collapsed = true;
        if (stage) stage.classList.add('collapsed');
      });
    }

    const expandBtn = shadow.getElementById('btn-expand');
    if (expandBtn) {
      expandBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        api.playSfx('open');
        collapsed = false;
        if (stage) stage.classList.remove('collapsed');
        showBubble('อโรนากลับมาแล้วค่ะ Origami เซนเซ! มีอะไรให้ช่วยบอกได้เลย~', 3400);
      });
    }
  }

  // ==================== MUTUAL EXCLUSION SYNC (OVERLAY <-> OFFICIAL SIDECAR) ====================
  function detectSidecarOpenInDom() {
    // Check if an Antigravity right-side auxiliary/sidecar panel containing Shittim/Arona is visibly open
    const sideBodies = document.querySelectorAll('[data-side-panel-body], [data-pane-id*="sidecar"], iframe');
    for (const el of sideBodies) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 120 || rect.height < 120) continue;
      if (el.tagName === 'IFRAME') {
        const src = String(el.getAttribute('src') || '').toLowerCase();
        const title = String(el.getAttribute('title') || '').toLowerCase();
        if (src.includes('arona') || src.includes('shittim') || title.includes('arona') || title.includes('shittim')) {
          return true;
        }
      }
    }
    return false;
  }

  function applyVisibility() {
    const wrap = shadow.getElementById('wrap');
    if (!wrap) return;
    const enabled = api.getState().aronaOverlay !== false;
    const shouldHide = !enabled || sidecarOpen;
    wrap.classList.toggle('hidden-sync', shouldHide);
  }

  async function pollSidecarState() {
    let remoteOpen = false;
    try {
      const res = await fetch(`${api.mediaBaseUrl()}/api/sidecar/state`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        remoteOpen = Boolean(data && data.open);
        if (typeof data.bondPoints === 'number' && data.bondPoints > bondPoints) {
          bondPoints = data.bondPoints;
          const bv = shadow.getElementById('bond-val');
          if (bv) bv.textContent = String(bondPoints);
        }
      }
    } catch (e) {}

    const nextOpen = remoteOpen || detectSidecarOpenInDom();
    if (nextOpen !== sidecarOpen) {
      sidecarOpen = nextOpen;
      applyVisibility();
    }
  }

  // ==================== LIVE ANTIGRAVITY BUSY/DONE OBSERVER ====================
  function checkAgentBusy() {
    if (sidecarOpen || collapsed) return;
    const stopBtn = document.querySelector('button[aria-label*="Stop"], button[title*="Stop"], [data-testid="stop-button"]');
    const isBusy = Boolean(stopBtn && stopBtn.offsetParent !== null);
    const body = shadow.getElementById('arona-body');
    if (body) body.classList.toggle('thinking', isBusy);

    if (isBusy && !lastBusy) {
      showBubble(THINKING_LINES[Math.floor(Math.random() * THINKING_LINES.length)], 3600);
    } else if (!isBusy && lastBusy) {
      api.playSfx('done');
      spawnParticles('✨');
      showBubble(DONE_LINES[Math.floor(Math.random() * DONE_LINES.length)], 4500);
    }
    lastBusy = isBusy;
  }

  document.body.appendChild(host);
  renderHtml();

  const onStateChanged = () => renderHtml();
  window.addEventListener('shittim:state-changed', onStateChanged);

  const pollTimer = setInterval(pollSidecarState, 1200);
  const busyTimer = setInterval(checkAgentBusy, 900);
  const idleTimer = setInterval(() => {
    if (!sidecarOpen && !collapsed && !lastBusy && Math.random() < 0.45) {
      showBubble(IDLE_LINES[Math.floor(Math.random() * IDLE_LINES.length)], 4000);
    }
  }, 45000);

  pollSidecarState();
  setTimeout(() => {
    if (!sidecarOpen && api.getState().aronaOverlay !== false) {
      showBubble('อโรนามารายงานตัวด้านขวามือแล้วค่ะ Origami เซนเซ! 💙', 4200);
    }
  }, 1400);

  api.registerCleanup(() => {
    clearInterval(pollTimer);
    clearInterval(busyTimer);
    clearInterval(idleTimer);
    clearTimeout(bubbleTimer);
    window.removeEventListener('shittim:state-changed', onStateChanged);
    if (host.isConnected) host.remove();
  });
};
