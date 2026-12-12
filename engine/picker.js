window.__SHITTIM_LAZY_PICKER__ = function (api) {
  const HOST_ID = 'shittim-picker-host';

  function isModelContextCandidate(obj) {
    return Boolean(
      obj &&
      typeof obj === 'object' &&
      Array.isArray(obj.modelOptions) &&
      typeof obj.setSelectedModel === 'function'
    );
  }

  function findModelContext(triggerBtn) {
    if (!triggerBtn) return null;
    try {
      let fiber = null;
      let el = triggerBtn;
      for (let d = 0; el && d < 6 && !fiber; d++) {
        const fk = Object.keys(el).find(
          (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')
        );
        if (fk) fiber = el[fk];
        else el = el.parentElement;
      }
      if (!fiber) return null;
      let cur = fiber;
      let guard = 0;
      while (cur && guard < 190) {
        guard++;
        const p = cur.memoizedProps;
        if (p) {
          if (isModelContextCandidate(p.value)) return p.value;
          if (isModelContextCandidate(p)) return p;
        }
        let dep = cur.dependencies && cur.dependencies.firstContext;
        let dg = 0;
        while (dep && dg < 32) {
          const v = dep.context && dep.context._currentValue;
          if (isModelContextCandidate(v)) return v;
          dep = dep.next;
          dg++;
        }
        let st = cur.memoizedState;
        let sg = 0;
        while (st && sg < 32) {
          const val = st.memoizedState;
          if (isModelContextCandidate(val)) return val;
          if (Array.isArray(val) && isModelContextCandidate(val[0])) return val[0];
          st = st.next;
          sg++;
        }
        cur = cur.return;
      }
    } catch (e) {}
    return null;
  }

  function parseModel(label) {
    const raw = String(label || '').trim();
    let effort = '';
    let base = raw;
    const m = raw.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (m && /^(low|medium|med|high|minimal|max|thinking|fast|standard)$/i.test(m[2].trim())) {
      base = m[1].trim();
      effort = m[2].trim();
      effort = effort.charAt(0).toUpperCase() + effort.slice(1).toLowerCase();
      if (effort === 'Med') effort = 'Medium';
    } else {
      const m2 = raw.match(/^(.*?)\s+(Low|Medium|High|Minimal|Max)$/i);
      if (m2) {
        base = m2[1].trim();
        effort = m2[2].charAt(0).toUpperCase() + m2[2].slice(1).toLowerCase();
      }
    }
    return { raw, base, effort };
  }

  function readCatalog(triggerBtn) {
    const ctx = findModelContext(triggerBtn);
    if (!ctx) return { ctx: null, groups: [], activeLabel: '' };

    const rawOpts = [];
    const seen = new Set();
    const push = (opt) => {
      if (!opt || !opt.label) return;
      const key = String(opt.modelId || opt.value || opt.label);
      if (seen.has(key)) return;
      seen.add(key);
      rawOpts.push(opt);
    };

    if (Array.isArray(ctx.modelSorts)) {
      for (const sort of ctx.modelSorts) {
        if (!Array.isArray(sort && sort.groups)) continue;
        for (const grp of sort.groups) {
          if (!Array.isArray(grp && grp.options)) continue;
          for (const opt of grp.options) push(opt);
        }
      }
    }
    if (Array.isArray(ctx.modelOptions)) {
      for (const opt of ctx.modelOptions) push(opt);
    }

    const sel = ctx.selectedModel || null;
    const selKey = sel ? String(sel.value || sel.modelId || sel.label || '') : '';
    const activeLabel = sel && sel.label ? String(sel.label).trim() : '';
    const effortOrder = { Minimal: 0, Low: 1, Medium: 2, High: 3, Max: 4 };

    const byBase = new Map();
    for (const opt of rawOpts) {
      const label = String(opt.label || '').trim();
      const key = String(opt.value || opt.modelId || label);
      const isSelected = Boolean(selKey && key === selKey) || Boolean(activeLabel && label === activeLabel);
      const parsed = parseModel(label);
      const groupKey = parsed.base || label;
      if (!byBase.has(groupKey)) {
        byBase.set(groupKey, {
          base: groupKey,
          description: String(opt.description || '').trim(),
          selected: false,
          variants: []
        });
      }
      const g = byBase.get(groupKey);
      g.variants.push({
        opt,
        label,
        effort: parsed.effort || 'Default',
        description: String(opt.description || '').trim(),
        disabled: Boolean(opt.disabled),
        selected: isSelected
      });
      if (isSelected) g.selected = true;
      if (!g.description && opt.description) g.description = String(opt.description).trim();
    }

    const groups = Array.from(byBase.values());
    groups.forEach((g) => {
      g.variants.sort((a, b) => (effortOrder[a.effort] ?? 9) - (effortOrder[b.effort] ?? 9));
    });
    // Sort active model first so it takes the flagship Mission slot!
    groups.sort((a, b) => (b.selected ? 1 : 0) - (a.selected ? 1 : 0));
    return { ctx, groups, activeLabel };
  }

  function triggerNativeDropdown(trigger) {
    if (!trigger) return;
    window.__SHITTIM_PICKER_BYPASS__ = true;
    setTimeout(() => { window.__SHITTIM_PICKER_BYPASS__ = false; }, 220);
    try {
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, isPrimary: true }));
      trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      trigger.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, isPrimary: true }));
      trigger.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
      trigger.click();
    } catch (e) {
      try { trigger.click(); } catch (_) {}
    }
  }

  function cardVisualMeta(base, idx, selected) {
    const low = base.toLowerCase();
    if (selected) {
      return {
        badge: 'In Progress',
        badgeType: 'pink',
        sub: 'ACTIVE MODEL',
        bg: 'linear-gradient(145deg, rgba(255,255,255,0.96) 0%, rgba(186,230,253,0.94) 55%, rgba(56,189,248,0.88) 100%)'
      };
    }
    if (low.includes('flash') || low.includes('lite') || low.includes('haiku')) {
      return {
        badge: 'Fast Response',
        badgeType: 'yellow',
        sub: 'RAPID OPERATION',
        bg: 'linear-gradient(145deg, rgba(255,255,255,0.95) 0%, rgba(224,242,254,0.92) 60%, rgba(125,211,252,0.86) 100%)'
      };
    }
    if (low.includes('pro') || low.includes('opus') || low.includes('neon') || low.includes('argon')) {
      return {
        badge: idx === 1 ? 'Flagship' : 'High Intellect',
        badgeType: idx === 1 ? 'dot' : 'yellow',
        sub: 'TACTICAL CORE',
        bg: 'linear-gradient(145deg, rgba(255,255,255,0.96) 0%, rgba(219,234,254,0.94) 52%, rgba(96,165,250,0.86) 100%)'
      };
    }
    return {
      badge: '',
      badgeType: '',
      sub: 'SCHALE MODULE',
      bg: 'linear-gradient(145deg, rgba(255,255,255,0.94) 0%, rgba(226,238,252,0.90) 65%, rgba(147,197,253,0.82) 100%)'
    };
  }

  return function openCampaignPicker(triggerBtn) {
    const existing = document.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
      return;
    }

    const catalog = readCatalog(triggerBtn);
    if (!catalog.ctx || catalog.groups.length === 0) {
      triggerNativeDropdown(triggerBtn);
      return;
    }

    api.playSfx('open');

    const st = api.getState();
    const theme = api.getActiveTheme();
    const classroomUrl = api.resolveMediaUrl(st.customWallpaper || theme.wallpaper || 'assets/bg/shittim-classroom.jpg');
    const aronaUrl = api.resolveMediaUrl(st.aronaCustomSprite || theme.agentAvatar || 'assets/arona/arona-full.png');

    const host = document.createElement('div');
    host.id = HOST_ID;
    const shadow = host.attachShadow({ mode: 'open' });

    let preferredEffort = 'High';
    const activeGrp = catalog.groups.find((g) => g.selected) || catalog.groups[0];
    const activeVar = activeGrp && activeGrp.variants.find((v) => v.selected);
    if (activeVar && ['Low', 'Medium', 'High'].includes(activeVar.effort)) {
      preferredEffort = activeVar.effort;
    }

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; font-family: "Segoe UI", "Noto Sans Thai", system-ui, sans-serif; }
        dialog.ba-dialog {
          margin: auto;
          width: min(1060px, 95vw);
          height: min(630px, 90vh);
          max-width: 96vw;
          max-height: 92vh;
          border: 2px solid rgba(255,255,255,0.92);
          border-radius: 18px;
          padding: 0;
          overflow: hidden;
          background: #d8f2ff;
          box-shadow: 0 28px 80px rgba(8, 35, 76, 0.50);
          color: #153052;
        }
        dialog.ba-dialog:modal {
          overscroll-behavior: contain;
        }
        dialog.ba-dialog::backdrop {
          background: rgba(10, 28, 56, 0.56);
          backdrop-filter: blur(5px);
          overflow: hidden;
          overscroll-behavior: contain;
        }
        .ba-shell {
          position: relative;
          width: 100%;
          height: 100%;
          display: flex;
          flex-direction: column;
          background: url("${classroomUrl}") center / cover no-repeat;
        }
        .ba-shell::before {
          content: "";
          position: absolute;
          inset: 0;
          background: linear-gradient(105deg, rgba(160, 224, 255, 0.28) 0%, rgba(220, 245, 255, 0.45) 45%, rgba(190, 234, 255, 0.62) 100%);
          pointer-events: none;
        }

        /* Top Blue Archive Campaign Header */
        .ba-topbar {
          position: relative;
          z-index: 3;
          height: 56px;
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 0 20px;
          background: rgba(255, 255, 255, 0.94);
          border-bottom: 2px solid rgba(18, 138, 250, 0.20);
          box-shadow: 0 4px 16px rgba(21, 48, 82, 0.10);
        }
        .ba-back {
          width: 38px;
          height: 38px;
          border-radius: 999px;
          border: none;
          background: #2b4c7e;
          color: #ffffff;
          font-size: 18px;
          font-weight: 800;
          cursor: pointer;
          display: grid;
          place-items: center;
          transition: transform 0.14s ease, background 0.14s ease;
        }
        .ba-back:hover { background: #128afa; transform: scale(1.06); }
        .ba-title {
          font-size: 20px;
          font-weight: 900;
          color: #1e3a5f;
          position: relative;
          padding-bottom: 4px;
        }
        .ba-title::after {
          content: "";
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          height: 3.5px;
          border-radius: 999px;
          background: #facc15;
        }
        .ba-topbar-right {
          margin-left: auto;
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .effort-group {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          background: #e8f4fd;
          padding: 4px;
          border-radius: 10px;
          border: 1px solid rgba(18, 138, 250, 0.25);
        }
        .effort-lbl {
          font-size: 11px;
          font-weight: 800;
          color: #456891;
          padding: 0 6px;
        }
        .effort-btn {
          border: none;
          padding: 5px 11px;
          border-radius: 7px;
          font-size: 11.5px;
          font-weight: 800;
          cursor: pointer;
          background: transparent;
          color: #2b4c7e;
          transition: all 0.14s ease;
        }
        .effort-btn.active {
          background: #128afa;
          color: #ffffff;
          box-shadow: 0 3px 10px rgba(18, 138, 250, 0.35);
        }
        .native-btn {
          border: 1.5px solid #2b4c7e;
          background: #ffffff;
          color: #1e3a5f;
          padding: 6px 13px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
          transform: skewX(-8deg);
          transition: all 0.14s ease;
        }
        .native-btn span { display: inline-block; transform: skewX(8deg); }
        .native-btn:hover { background: #1e3a5f; color: #ffffff; }

        /* Body Split: Left Arona Classroom Showcase + Right Campaign Card Grid */
        .ba-body {
          position: relative;
          z-index: 2;
          flex: 1;
          min-height: 0;
          display: grid;
          grid-template-columns: 270px 1fr;
          gap: 16px;
          padding: 18px 24px 20px 18px;
        }

        .ba-left {
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          align-items: center;
          position: relative;
          pointer-events: none;
        }
        .ba-arona {
          max-height: 360px;
          width: auto;
          filter: drop-shadow(0 12px 24px rgba(18, 86, 168, 0.32));
          animation: floatArona 3.2s ease-in-out infinite;
          margin-bottom: -14px;
        }
        @keyframes floatArona {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-6px); }
        }
        .ba-info-box {
          pointer-events: auto;
          width: 100%;
          background: rgba(255, 255, 255, 0.92);
          border: 1.5px solid rgba(56, 189, 248, 0.55);
          border-radius: 14px;
          padding: 12px 14px;
          box-shadow: 0 10px 26px rgba(21, 48, 82, 0.16);
        }
        .ba-info-kicker {
          font-size: 10px;
          font-weight: 900;
          letter-spacing: 0.08em;
          color: #128afa;
        }
        .ba-info-name {
          font-size: 15px;
          font-weight: 900;
          color: #153052;
          margin-top: 2px;
        }
        .ba-info-desc {
          font-size: 12px;
          color: #456891;
          margin-top: 4px;
          line-height: 1.4;
          min-height: 32px;
        }

        /* Right Campaign Slanted Card Deck (Image 1 Layout!) */
        .ba-right {
          overflow-y: auto;
          padding: 12px 14px 12px 10px;
          display: flex;
          flex-direction: column;
          gap: 14px;
          scrollbar-color: rgba(18,138,250,0.45) transparent;
          scrollbar-width: thin;
        }

        .row-hero {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
        }
        .row-mid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
        }
        .row-bottom {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }

        .ba-card {
          position: relative;
          border: 2px solid rgba(255, 255, 255, 0.92);
          border-radius: 12px;
          transform: skewX(-7deg);
          padding: 14px 15px;
          cursor: pointer;
          text-align: left;
          box-shadow: 0 8px 22px rgba(21, 48, 82, 0.18);
          transition: transform 0.16s cubic-bezier(0.22,1,0.36,1), box-shadow 0.16s ease, border-color 0.16s ease;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          min-height: 92px;
        }
        .ba-card.hero { min-height: 142px; padding: 18px 20px; }
        .ba-card.mid { min-height: 112px; }
        .ba-card:hover {
          transform: skewX(-7deg) translateY(-4px) scale(1.015);
          box-shadow: 0 14px 30px rgba(18, 138, 250, 0.34);
          border-color: #128afa;
        }
        .ba-card.selected {
          border-color: #f472b6;
          box-shadow: 0 0 0 2px rgba(244, 114, 182, 0.35), 0 12px 28px rgba(18, 138, 250, 0.32);
        }
        .ba-card-inner {
          transform: skewX(7deg);
          display: flex;
          flex-direction: column;
          gap: 6px;
          height: 100%;
        }
        .ba-card-title {
          font-size: 16px;
          font-weight: 900;
          color: #1e3a5f;
          line-height: 1.18;
          word-break: break-word;
        }
        .ba-card.hero .ba-card-title { font-size: 22px; }
        .ba-card-sub {
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.06em;
          color: #128afa;
        }
        .ba-variants {
          margin-top: auto;
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
          padding-top: 6px;
        }
        .ba-vchip {
          border: 1px solid rgba(30, 58, 95, 0.24);
          background: rgba(255, 255, 255, 0.86);
          color: #1e3a5f;
          border-radius: 5px;
          padding: 2px 7px;
          font-size: 10.5px;
          font-weight: 800;
          cursor: pointer;
          transition: all 0.12s ease;
        }
        .ba-vchip:hover, .ba-vchip.active {
          background: #128afa;
          color: #ffffff;
          border-color: #128afa;
        }

        /* Signature Pink / Yellow Campaign Badges from Image 1 */
        .ba-badge {
          position: absolute;
          top: -10px;
          left: 10px;
          padding: 3px 10px;
          border-radius: 5px;
          font-size: 10.5px;
          font-weight: 900;
          letter-spacing: 0.02em;
          box-shadow: 0 4px 10px rgba(0, 0, 0, 0.16);
          z-index: 4;
        }
        .ba-badge.pink { background: #f472b6; color: #ffffff; }
        .ba-badge.yellow { background: #fde047; color: #1e3a5f; }
        .ba-dot {
          position: absolute;
          top: 8px;
          right: 10px;
          width: 10px;
          height: 10px;
          border-radius: 999px;
          background: #facc15;
          box-shadow: 0 0 0 3px rgba(250, 204, 21, 0.35);
        }

        .wp-toggle-btn {
          border: 1.5px solid #128afa;
          background: linear-gradient(125deg, #128afa 0%, #38bdf8 100%);
          color: #ffffff;
          padding: 6px 13px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
          transform: skewX(-8deg);
          box-shadow: 0 3px 10px rgba(18, 138, 250, 0.28);
          transition: all 0.14s ease;
        }
        .wp-toggle-btn span { display: inline-block; transform: skewX(8deg); }
        .wp-toggle-btn:hover { filter: brightness(1.07); }
        .wp-toggle-btn.active {
          background: #f472b6;
          border-color: #f472b6;
          box-shadow: 0 4px 14px rgba(244, 114, 182, 0.38);
        }

        /* In-Picker Wallpaper Switcher Panel */
        .ba-wp-panel {
          display: none;
          flex-direction: column;
          gap: 12px;
          overflow-y: auto;
          padding: 10px 14px 12px 10px;
          scrollbar-color: rgba(18,138,250,0.45) transparent;
          scrollbar-width: thin;
        }
        .ba-wp-panel.open { display: flex; }
        .ba-right.hidden { display: none; }

        .wp-bar {
          background: rgba(255, 255, 255, 0.94);
          border: 1.5px solid rgba(56, 189, 248, 0.55);
          border-radius: 12px;
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          box-shadow: 0 8px 20px rgba(21, 48, 82, 0.14);
        }
        .wp-bar-row {
          display: flex;
          gap: 8px;
          align-items: center;
          flex-wrap: wrap;
        }
        .wp-input {
          flex: 1;
          min-width: 170px;
          border: 1.5px solid rgba(18, 138, 250, 0.32);
          border-radius: 8px;
          padding: 6px 10px;
          font-size: 12px;
          color: #153052;
          background: #f8fcff;
        }
        .wp-input.name { flex: 0.55; min-width: 120px; }
        .wp-btn {
          border: 1.5px solid rgba(18, 138, 250, 0.35);
          background: #ffffff;
          color: #1e3a5f;
          padding: 6px 11px;
          border-radius: 8px;
          font-size: 11.5px;
          font-weight: 800;
          cursor: pointer;
        }
        .wp-btn.primary { background: #128afa; color: #ffffff; border-color: #128afa; }
        .wp-btn.active { background: #1e3a5f; color: #fde047; border-color: #1e3a5f; }

        .wp-cards {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 11px;
        }
        .wp-card {
          position: relative;
          border: 2px solid rgba(255, 255, 255, 0.92);
          border-radius: 11px;
          overflow: hidden;
          background: rgba(255, 255, 255, 0.92);
          cursor: pointer;
          transform: skewX(-5deg);
          box-shadow: 0 6px 18px rgba(21, 48, 82, 0.16);
          transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
        }
        .wp-card:hover {
          transform: skewX(-5deg) translateY(-3px);
          border-color: #128afa;
          box-shadow: 0 12px 24px rgba(18, 138, 250, 0.30);
        }
        .wp-card.active {
          border-color: #f472b6;
          box-shadow: 0 0 0 2px rgba(244, 114, 182, 0.35), 0 10px 24px rgba(18, 138, 250, 0.28);
        }
        .wp-card-thumb {
          height: 88px;
          background: linear-gradient(135deg, #1e3a5f, #128afa);
          position: relative;
          display: grid;
          place-items: center;
          overflow: hidden;
        }
        .wp-card-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .wp-card-pill {
          position: absolute;
          top: 5px;
          left: 6px;
          padding: 2px 6px;
          border-radius: 4px;
          font-size: 9.5px;
          font-weight: 900;
          background: rgba(30, 58, 95, 0.88);
          color: #fde047;
        }
        .wp-card-active {
          position: absolute;
          bottom: 5px;
          left: 6px;
          padding: 2px 7px;
          border-radius: 4px;
          font-size: 9.5px;
          font-weight: 900;
          background: #f472b6;
          color: #ffffff;
        }
        .wp-card-name {
          padding: 6px 9px;
          font-size: 11.5px;
          font-weight: 800;
          color: #153052;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          transform: skewX(5deg);
        }

        @media (max-width: 820px) {
          .ba-body { grid-template-columns: 1fr; }
          .ba-left { display: none; }
          .row-mid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .wp-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
      </style>
      <dialog class="ba-dialog" id="ba-dialog" aria-labelledby="ba-picker-title">
        <div class="ba-shell" id="ba-shell">
          <div class="ba-topbar">
            <button type="button" class="ba-back" id="ba-close" aria-label="Close Model Picker">←</button>
            <h1 class="ba-title" id="ba-picker-title">Model Select</h1>
            <div class="ba-topbar-right">
              <div class="effort-group" id="effort-group">
                <span class="effort-lbl">THINKING</span>
                <button type="button" class="effort-btn" data-effort="Low">Low</button>
                <button type="button" class="effort-btn" data-effort="Medium">Med</button>
                <button type="button" class="effort-btn" data-effort="High">High</button>
              </div>
              <button type="button" class="wp-toggle-btn" id="ba-wp-toggle"><span>🖼 เปลี่ยนพื้นหลัง</span></button>
              <button type="button" class="native-btn" id="ba-native"><span>Native Menu</span></button>
            </div>
          </div>
          <div class="ba-body">
            <div class="ba-left">
              <img class="ba-arona" src="${aronaUrl}" alt="Arona" />
              <div class="ba-info-box">
                <div class="ba-info-kicker">SHITTIM CHEST • ACTIVE BRIEFING</div>
                <div class="ba-info-name" id="info-name">${api.escapeHtml(catalog.activeLabel || (activeGrp && activeGrp.base) || 'Gemini')}</div>
                <div class="ba-info-desc" id="info-desc">${api.escapeHtml((activeGrp && activeGrp.description) || 'เลือกโมเดลที่ต้องการได้เลยค่ะ Origami เซนเซ!')}</div>
              </div>
            </div>
            <div class="ba-right" id="ba-grid"></div>
            <div class="ba-wp-panel" id="ba-wp-panel">
              <div class="wp-bar">
                <div class="wp-bar-row">
                  <input type="url" class="wp-input" id="picker-wp-url" placeholder="วาง URL รูปภาพ, วิดีโอ (.mp4/.webm) หรือ ลิงก์ YouTube..." />
                  <input type="text" class="wp-input name" id="picker-wp-name" placeholder="ชื่อเรียก (ไม่บังคับ)" />
                  <button type="button" class="wp-btn primary" id="picker-wp-save">✨ บันทึก & เปลี่ยนเลย</button>
                </div>
                <div class="wp-bar-row" style="justify-content:space-between;">
                  <div class="wp-bar-row" id="picker-theme-row"></div>
                  <button type="button" class="wp-btn" id="picker-open-studio">⚙ เปิด Shittim Studio เต็ม</button>
                </div>
              </div>
              <div class="wp-cards" id="picker-wp-cards"></div>
            </div>
          </div>
        </div>
      </dialog>
    `;

    document.body.appendChild(host);
    const dialog = shadow.getElementById('ba-dialog');
    const grid = shadow.getElementById('ba-grid');
    const infoName = shadow.getElementById('info-name');
    const infoDesc = shadow.getElementById('info-desc');
    const effortBtns = Array.from(shadow.querySelectorAll('.effort-btn'));

    const syncEffortUi = () => {
      effortBtns.forEach((b) => b.classList.toggle('active', b.dataset.effort === preferredEffort));
    };
    syncEffortUi();

    effortBtns.forEach((b) => {
      b.addEventListener('click', () => {
        preferredEffort = b.dataset.effort;
        api.playSfx('click');
        syncEffortUi();
      });
    });

    const selectOption = (opt) => {
      if (!opt || opt.disabled) return;
      api.playSfx('select');
      try {
        catalog.ctx.setSelectedModel(opt);
      } catch (e) {
        console.warn('[shittim] setSelectedModel failed:', e);
      }
      dialog.close('selected');
    };

    const pickPreferredVariant = (grp) => {
      const enabled = grp.variants.filter((v) => !v.disabled);
      if (enabled.length === 0) return grp.variants[0];
      return enabled.find((v) => v.effort === preferredEffort)
        || enabled.find((v) => v.selected)
        || enabled[enabled.length - 1];
    };

    const renderCard = (grp, idx, sizeClass) => {
      const meta = cardVisualMeta(grp.base, idx, grp.selected);
      const card = document.createElement('div');
      card.className = `ba-card ${sizeClass}` + (grp.selected ? ' selected' : '');
      card.style.background = meta.bg;
      card.tabIndex = 0;

      let badgeHtml = '';
      if (meta.badge && meta.badgeType === 'dot') {
        badgeHtml = `<span class="ba-dot"></span>`;
      } else if (meta.badge) {
        badgeHtml = `<span class="ba-badge ${meta.badgeType}">${api.escapeHtml(meta.badge)}</span>`;
      }

      const showChips = grp.variants.length > 1;
      const chipsHtml = showChips
        ? `<div class="ba-variants">${grp.variants.map((v, vi) =>
            `<button type="button" class="ba-vchip${v.selected ? ' active' : ''}" data-vi="${vi}" ${v.disabled ? 'disabled' : ''}>${api.escapeHtml(v.effort)}</button>`
          ).join('')}</div>`
        : `<div class="ba-variants"><span class="ba-vchip${grp.selected ? ' active' : ''}">${api.escapeHtml(grp.variants[0]?.effort || 'Ready')}</span></div>`;

      card.innerHTML = `
        ${badgeHtml}
        <div class="ba-card-inner">
          <div class="ba-card-sub">${api.escapeHtml(meta.sub)}</div>
          <div class="ba-card-title">${api.escapeHtml(grp.base)}</div>
          ${chipsHtml}
        </div>
      `;

      card.addEventListener('mouseenter', () => {
        infoName.textContent = grp.base;
        infoDesc.textContent = grp.description || `โมเดล ${grp.base} พร้อมปฏิบัติงานใน Shittim Chest ค่ะ! (${grp.variants.map(v => v.effort).join(' / ')})`;
      });

      card.addEventListener('click', (ev) => {
        const chip = ev.target.closest('.ba-vchip[data-vi]');
        if (chip) {
          ev.stopPropagation();
          const v = grp.variants[Number(chip.dataset.vi)];
          if (v) selectOption(v.opt);
          return;
        }
        const chosen = pickPreferredVariant(grp);
        if (chosen) selectOption(chosen.opt);
      });

      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          const chosen = pickPreferredVariant(grp);
          if (chosen) selectOption(chosen.opt);
        }
      });
      return card;
    };

    // Arrange cards cleanly into the iconic Campaign 2 -> 4 -> 3+ hierarchy from Image 1!
    const heroGroups = catalog.groups.slice(0, 2);
    const midGroups = catalog.groups.slice(2, 6);
    const botGroups = catalog.groups.slice(6);

    if (heroGroups.length) {
      const r1 = document.createElement('div');
      r1.className = 'row-hero';
      heroGroups.forEach((g, i) => r1.appendChild(renderCard(g, i, 'hero')));
      grid.appendChild(r1);
    }
    if (midGroups.length) {
      const r2 = document.createElement('div');
      r2.className = 'row-mid';
      midGroups.forEach((g, i) => r2.appendChild(renderCard(g, i + 2, 'mid')));
      grid.appendChild(r2);
    }
    if (botGroups.length) {
      const r3 = document.createElement('div');
      r3.className = 'row-bottom';
      botGroups.forEach((g, i) => r3.appendChild(renderCard(g, i + 6, 'bot')));
      grid.appendChild(r3);
    }

    shadow.getElementById('ba-close').addEventListener('click', () => {
      api.playSfx('click');
      dialog.close('cancel');
    });

    shadow.getElementById('ba-native').addEventListener('click', () => {
      api.playSfx('click');
      dialog.close('native');
      setTimeout(() => triggerNativeDropdown(triggerBtn), 45);
    });

    // ==================== IN-PICKER WALLPAPER SWITCHER ====================
    const shellEl = shadow.getElementById('ba-shell');
    const titleEl = shadow.getElementById('ba-picker-title');
    const wpToggleBtn = shadow.getElementById('ba-wp-toggle');
    const wpPanel = shadow.getElementById('ba-wp-panel');
    const wpCardsEl = shadow.getElementById('picker-wp-cards');
    const themeRowEl = shadow.getElementById('picker-theme-row');
    let wpViewOpen = false;

    function refreshPickerBackdrop() {
      const s = api.getState();
      const t = api.getActiveTheme();
      const ytId = api.extractYouTubeId
        ? (api.extractYouTubeId(s.customVideo) || api.extractYouTubeId(s.customWallpaper))
        : '';
      const url = (s.wpMode === 'youtube' && ytId)
        ? api.getYouTubeThumbUrl(ytId)
        : api.resolveMediaUrl(s.customWallpaper || t.wallpaper || 'assets/bg/shittim-classroom.jpg');
      if (shellEl && url) {
        shellEl.style.backgroundImage = `url("${url}")`;
      }
    }

    function renderPickerWallpapers() {
      const s = api.getState();
      const t = api.getActiveTheme();
      const userMedia = window.__SHITTIM_USER_MEDIA__ || { images: [], videos: [] };

      // Theme buttons
      themeRowEl.innerHTML = '';
      api.THEME_KEYS.forEach((key) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'wp-btn' + (s.themeKey === key ? ' active' : '');
        b.textContent = key.includes('Night') ? '🌙 Starlight (Night)' : '☀ Classroom (Daylight)';
        b.addEventListener('click', () => {
          api.playSfx('select');
          const th = api.THEMES[key] || {};
          api.saveState({ themeKey: key, dimming: null, canvasPreset: th.canvasPreset || 'shittim_water' });
          refreshPickerBackdrop();
          renderPickerWallpapers();
        });
        themeRowEl.appendChild(b);
      });

      // Wallpaper items (Default + Saved URLs + Uploads)
      const items = [];
      const seen = new Set();
      items.push({
        name: 'Shittim Classroom (Default)',
        url: '',
        preview: api.resolveMediaUrl(t.wallpaper || 'assets/bg/shittim-classroom.jpg'),
        type: 'image',
        source: 'DEFAULT',
        active: s.wpMode === 'image' && !s.customWallpaper
      });

      const saved = Array.isArray(s.savedWallpapers) ? s.savedWallpapers : [];
      for (const entry of saved) {
        if (!entry || !entry.url || seen.has(entry.url)) continue;
        seen.add(entry.url);
        if (entry.localUrl) seen.add(entry.localUrl);
        const ytId = api.extractYouTubeId ? api.extractYouTubeId(entry.url) : '';
        const isYt = Boolean(ytId) || entry.type === 'youtube';
        const isVid = !isYt && entry.type === 'video';
        items.push({
          name: entry.name || entry.url,
          url: entry.url,
          localUrl: entry.localUrl || '',
          preview: isYt ? (entry.thumb || api.getYouTubeThumbUrl(ytId)) : api.resolveMediaUrl(entry.url),
          type: isYt ? 'youtube' : (isVid ? 'video' : 'image'),
          source: isYt ? 'YOUTUBE' : (entry.url.startsWith('user_media/') ? 'UPLOAD' : 'URL'),
          active: isYt
            ? ((s.wpMode === 'video' && entry.localUrl && s.customVideo === entry.localUrl) ||
               ((s.wpMode === 'youtube' || s.wpMode === 'video') && (s.customVideo === entry.url || s.customWallpaper === entry.url)))
            : isVid
              ? (s.wpMode === 'video' && s.customVideo === entry.url)
              : (s.wpMode === 'image' && s.customWallpaper === entry.url)
        });
      }
      for (const img of (userMedia.images || [])) {
        if (seen.has(img.url)) continue;
        seen.add(img.url);
        items.push({
          name: img.name, url: img.url, preview: api.resolveMediaUrl(img.url),
          type: 'image', source: 'UPLOAD', active: s.wpMode === 'image' && s.customWallpaper === img.url
        });
      }
      for (const vid of (userMedia.videos || [])) {
        if (seen.has(vid.url)) continue;
        seen.add(vid.url);
        items.push({
          name: vid.name, url: vid.url, preview: api.resolveMediaUrl(vid.url),
          type: 'video', source: 'UPLOAD', active: s.wpMode === 'video' && s.customVideo === vid.url
        });
      }

      wpCardsEl.innerHTML = '';
      items.forEach((item) => {
        const c = document.createElement('div');
        c.className = 'wp-card' + (item.active ? ' active' : '');
        c.innerHTML = `
          <div class="wp-card-thumb">
            ${item.type === 'video'
              ? '<div style="color:#fff;font-weight:900;font-size:12px;">🎬 LIVE VIDEO</div>'
              : `<img src="${api.escapeHtml(item.preview)}" alt="${api.escapeHtml(item.name)}" loading="lazy" />`}
            <span class="wp-card-pill">${item.type === 'youtube' ? '▶ YOUTUBE' : (item.type === 'video' ? 'VIDEO' : item.source)}</span>
            ${item.active ? '<span class="wp-card-active">✓ ใช้งานอยู่</span>' : ''}
          </div>
          <div class="wp-card-name">${api.escapeHtml(item.name)}</div>
        `;
        c.addEventListener('click', async () => {
          api.playSfx('select');
          if (item.source === 'DEFAULT') {
            api.saveState({ wpEnabled: true, wpMode: 'image', customWallpaper: '' });
          } else if (item.type === 'youtube') {
            if (item.localUrl) {
              api.saveState({ wpEnabled: true, wpMode: 'video', customVideo: item.localUrl });
            } else {
              infoName.textContent = item.name;
              infoDesc.textContent = 'กำลังดึงวิดีโอ HD 1080p จาก YouTube ให้เซนเซ รอแป๊บเดียวนะคะ... 🎬';
              const imp = await api.importYouTubeVideo(item.url);
              if (imp && imp.ok && imp.url) {
                api.saveState({ wpEnabled: true, wpMode: 'video', customVideo: imp.url });
                infoDesc.textContent = `เล่นวิดีโอ 1080p “${item.name}” เรียบร้อยแล้วค่ะ! ✨`;
              } else {
                infoDesc.textContent = `โหลดไม่สำเร็จ: ${(imp && imp.error) || 'error'}`;
              }
            }
          } else if (item.type === 'video') {
            api.saveState({ wpEnabled: true, wpMode: 'video', customVideo: item.url });
          } else {
            api.saveState({ wpEnabled: true, wpMode: 'image', customWallpaper: item.url });
          }
          refreshPickerBackdrop();
          renderPickerWallpapers();
          if (item.type !== 'youtube' || item.localUrl) {
            infoName.textContent = item.name;
            infoDesc.textContent = `เปลี่ยนพื้นหลังเป็น “${item.name}” เรียบร้อยแล้วค่ะ Origami เซนเซ! ✨`;
          }
        });
        wpCardsEl.appendChild(c);
      });
    }

    wpToggleBtn.addEventListener('click', () => {
      api.playSfx('click');
      wpViewOpen = !wpViewOpen;
      wpToggleBtn.classList.toggle('active', wpViewOpen);
      wpToggleBtn.innerHTML = wpViewOpen ? '<span>◀ กลับไปเลือกโมเดล</span>' : '<span>🖼 เปลี่ยนพื้นหลัง</span>';
      titleEl.textContent = wpViewOpen ? 'Wallpaper Select' : 'Model Select';
      grid.classList.toggle('hidden', wpViewOpen);
      wpPanel.classList.toggle('open', wpViewOpen);
      if (wpViewOpen) {
        renderPickerWallpapers();
        infoName.textContent = 'Wallpaper Gallery';
        infoDesc.textContent = 'เลือกพื้นหลังที่เซนเซบันทึกไว้ หรือวาง URL ใหม่เพื่อเซฟแล้วเปลี่ยนทันทีได้เลยค่ะ!';
      }
    });

    const saveUrlFromPicker = async () => {
      const urlEl = shadow.getElementById('picker-wp-url');
      const nameEl = shadow.getElementById('picker-wp-name');
      const rawUrl = urlEl.value.trim();
      if (!rawUrl) { urlEl.focus(); return; }
      const ytId = api.extractYouTubeId ? api.extractYouTubeId(rawUrl) : '';
      const isYt = Boolean(ytId);
      const isVid = !isYt && /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i.test(rawUrl);
      const type = isYt ? 'youtube' : (isVid ? 'video' : 'image');
      const name = nameEl.value.trim() || (isYt ? `YouTube (${ytId})` : rawUrl.split('/').filter(Boolean).pop()?.replace(/\.[a-z0-9]{2,5}$/i, '')) || 'Saved Wallpaper';

      let localUrl = '';
      let thumb = '';
      if (isYt && api.importYouTubeVideo) {
        infoName.textContent = name;
        infoDesc.textContent = 'กำลังดึงวิดีโอ 1080p จาก YouTube ให้เซนเซ รอสักครู่นะคะ... 🎬';
        const imp = await api.importYouTubeVideo(rawUrl);
        if (imp && imp.ok && imp.url) {
          localUrl = imp.url;
          thumb = imp.thumb || '';
        }
      }

      const curSaved = Array.isArray(api.getState().savedWallpapers) ? api.getState().savedWallpapers : [];
      const nextSaved = [
        { id: `wp_${Date.now()}`, name, url: rawUrl, localUrl, thumb, type, addedAt: Date.now() },
        ...curSaved.filter((x) => x && x.url !== rawUrl)
      ];
      const patch = { savedWallpapers: nextSaved, wpEnabled: true };
      if (isYt && localUrl) {
        patch.wpMode = 'video';
        patch.customVideo = localUrl;
      } else if (isYt || isVid) {
        patch.wpMode = type;
        patch.customVideo = rawUrl;
      } else {
        patch.wpMode = 'image';
        patch.customWallpaper = rawUrl;
      }
      api.saveState(patch);
      api.playSfx('select');
      urlEl.value = '';
      nameEl.value = '';
      refreshPickerBackdrop();
      renderPickerWallpapers();
      infoName.textContent = name;
      infoDesc.textContent = `บันทึกและเปลี่ยนพื้นหลังเป็น “${name}” เรียบร้อยแล้วค่ะ! 💙`;
    };

    shadow.getElementById('picker-wp-save').addEventListener('click', saveUrlFromPicker);
    shadow.getElementById('picker-wp-url').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') saveUrlFromPicker();
    });
    shadow.getElementById('picker-open-studio').addEventListener('click', () => {
      api.playSfx('open');
      dialog.close('studio');
      setTimeout(() => api.openStudio(), 40);
    });

    api.attachDialogLightDismiss(dialog, Date.now());
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
      if (host.isConnected) host.remove();
    });

    dialog.showModal();
  };
};
