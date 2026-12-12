(() => {
  const THEMES = /*__THEMES_PLACEHOLDER__*/{};
  const BUILD_VER = /*__BUILD_VER_PLACEHOLDER__*/"dev";
  const THEME_KEYS = Object.keys(THEMES);
  const DEFAULT_THEME_KEY = THEME_KEYS[0] || 'Shittim Classroom (Daylight)';

  if (window.__SHITTIM_TEARDOWN__) {
    try { window.__SHITTIM_TEARDOWN__(); } catch (e) {}
  }

  if (window.__SHITTIM_MOD_VER__ !== BUILD_VER) {
    window.__SHITTIM_MOD_VER__ = BUILD_VER;
    window.__SHITTIM_LOADED_MODS__ = {};
  }

  const STORAGE_KEY = 'shittim_chest_config_v1';
  const ac = new AbortController();
  const cleanupCallbacks = [];
  let canvasRafId = 0;

  const DEFAULT_STATE = {
    themeKey: DEFAULT_THEME_KEY,
    wpEnabled: true,
    wpMode: 'image', // 'image' | 'video' | 'pure'
    customWallpaper: '',
    customVideo: '',
    canvasPreset: 'shittim_water', // 'shittim_water' | 'shittim_stars' | 'none'
    dimming: null, // null -> use theme default
    campaignPicker: true,
    bootIntro: true,
    aronaOverlay: true,
    aronaScale: 100,
    aronaCustomSprite: '',
    senseiName: 'Origami Sensei',
    senseiLevel: 99,
    senseiUid: 'SCHALE-001',
    sfxEnabled: true,
    sfxVol: 65,
    bondPoints: 100,
    momotalkChat: true,
    savedWallpapers: [] // [{ id, name, url, type: 'image'|'video', addedAt }]
  };

  function readPersistedState() {
    let local = {};
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) local = JSON.parse(raw) || {};
    } catch (e) {}
    const init = (window.__SHITTIM_INIT_CONFIG__ && typeof window.__SHITTIM_INIT_CONFIG__ === 'object')
      ? window.__SHITTIM_INIT_CONFIG__
      : {};
    const merged = Object.assign({}, DEFAULT_STATE, init, local);
    if (!THEMES[merged.themeKey]) merged.themeKey = DEFAULT_THEME_KEY;
    return merged;
  }

  let currentState = readPersistedState();

  function getState() {
    return currentState;
  }

  function getActiveTheme() {
    return THEMES[currentState.themeKey] || THEMES[DEFAULT_THEME_KEY] || {};
  }

  function mediaBaseUrl() {
    return String(window.__SHITTIM_MEDIA_BASE_URL__ || 'http://127.0.0.1:47890').replace(/\/+$/, '');
  }

  function resolveMediaUrl(relOrAbs) {
    if (!relOrAbs) return '';
    const s = String(relOrAbs).trim();
    if (!s) return '';
    if (/^(data:|blob:|https?:\/\/)/i.test(s)) return s;
    const clean = s.replace(/^\/+/, '');
    return `${mediaBaseUrl()}/${clean}`;
  }

  function extractYouTubeId(url) {
    if (!url) return '';
    const s = String(url).trim();
    const patterns = [
      /(?:youtube\.com\/watch\?(?:.*&)?v=)([a-zA-Z0-9_-]{11})/,
      /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube-nocookie\.com\/embed\/)([a-zA-Z0-9_-]{11})/
    ];
    for (const rx of patterns) {
      const m = s.match(rx);
      if (m && m[1]) return m[1];
    }
    return '';
  }

  function getYouTubeThumbUrl(ytId) {
    return ytId ? `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg` : '';
  }

  const ytImportInFlight = new Map();
  async function importYouTubeVideo(rawUrl) {
    const ytId = extractYouTubeId(rawUrl);
    if (!ytId) return { ok: false, error: 'Not a YouTube URL' };
    if (ytImportInFlight.has(ytId)) return ytImportInFlight.get(ytId);

    const p = fetch(`${mediaBaseUrl()}/api/import-youtube`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: rawUrl })
    })
      .then((res) => res.json())
      .then((data) => {
        if (data && data.ok && data.url) {
          // Persist localUrl back onto matching savedWallpapers entry so future switches are instant!
          const saved = Array.isArray(currentState.savedWallpapers) ? currentState.savedWallpapers : [];
          let touched = false;
          const nextSaved = saved.map((item) => {
            if (item && extractYouTubeId(item.url) === ytId) {
              touched = true;
              return { ...item, type: 'youtube', localUrl: data.url, thumb: data.thumb || getYouTubeThumbUrl(ytId) };
            }
            return item;
          });
          if (touched) {
            saveState({ savedWallpapers: nextSaved });
          }
        }
        return data;
      })
      .catch((err) => ({ ok: false, error: String(err && err.message || err) }))
      .finally(() => { ytImportInFlight.delete(ytId); });

    ytImportInFlight.set(ytId, p);
    return p;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function saveState(patch, opts = {}) {
    currentState = Object.assign({}, currentState, patch || {});
    if (!THEMES[currentState.themeKey]) currentState.themeKey = DEFAULT_THEME_KEY;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentState));
    } catch (e) {}
    if (!opts.skipRemote) {
      const payload = JSON.stringify(currentState);
      if (typeof window.shittimSaveConfig === 'function') {
        try { window.shittimSaveConfig(payload); } catch (e) {}
      }
      fetch(`${mediaBaseUrl()}/api/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload
      }).catch(() => {});
    }
    applyTheme();
    window.dispatchEvent(new CustomEvent('shittim:state-changed', { detail: currentState }));
    return currentState;
  }

  // ==================== WEB AUDIO BLUE ARCHIVE SFX ====================
  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playSfx(kind = 'click') {
    try {
      if (!currentState.sfxEnabled) return;
      const vol = Math.max(0, Math.min(1, (Number(currentState.sfxVol) || 65) / 100)) * 0.16;
      if (vol <= 0) return;
      const ctx = getAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;

      const tone = (freq, start, dur, type = 'sine', gainMul = 1, slideTo = null) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + start);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + start + dur);
        g.gain.setValueAtTime(0.0001, now + start);
        g.gain.linearRampToValueAtTime(vol * gainMul, now + start + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.02);
      };

      if (kind === 'click') {
        tone(880, 0, 0.06, 'triangle', 0.7, 1320);
      } else if (kind === 'open') {
        tone(587.33, 0, 0.10, 'sine', 0.8);
        tone(880, 0.05, 0.14, 'triangle', 0.7);
        tone(1174.66, 0.11, 0.18, 'sine', 0.6);
      } else if (kind === 'select') {
        tone(783.99, 0, 0.09, 'triangle', 0.85);
        tone(1046.5, 0.06, 0.16, 'sine', 0.9);
      } else if (kind === 'pat') {
        tone(659.25, 0, 0.09, 'sine', 0.8, 987.77);
        tone(1318.5, 0.07, 0.16, 'sine', 0.7);
      } else if (kind === 'done') {
        tone(523.25, 0, 0.12, 'sine', 0.75);
        tone(659.25, 0.08, 0.12, 'sine', 0.75);
        tone(783.99, 0.16, 0.15, 'sine', 0.8);
        tone(1046.5, 0.24, 0.28, 'triangle', 0.85);
      } else if (kind === 'boot') {
        tone(440, 0, 0.25, 'sine', 0.6);
        tone(554.37, 0.12, 0.28, 'sine', 0.65);
        tone(659.25, 0.24, 0.32, 'triangle', 0.7);
        tone(880, 0.36, 0.45, 'sine', 0.8);
      }
    } catch (e) {}
  }

  // ==================== LAZY MODULE LOADER ====================
  function loadLazyModule(name) {
    const mods = window.__SHITTIM_LOADED_MODS__ || (window.__SHITTIM_LOADED_MODS__ = {});
    const globalKey = `__SHITTIM_LAZY_${name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}__`;
    if (mods[name] === true && typeof window[globalKey] === 'function') {
      return Promise.resolve(window[globalKey]);
    }
    if (mods[name] && typeof mods[name].then === 'function') {
      return mods[name];
    }
    const promise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${mediaBaseUrl()}/engine/${name}.js?v=${encodeURIComponent(BUILD_VER)}`;
      s.async = true;
      s.onload = () => {
        s.remove();
        mods[name] = true;
        resolve(window[globalKey]);
      };
      s.onerror = () => {
        s.remove();
        delete mods[name];
        reject(new Error(`Failed loading lazy module: ${name}`));
      };
      (document.head || document.documentElement).appendChild(s);
    });
    mods[name] = promise;
    return promise;
  }

  // ==================== DIALOG LIGHT-DISMISS FALLBACK ====================
  function attachDialogLightDismiss(dialog, openedAtMs = Date.now()) {
    if (!dialog) return;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      if (Date.now() - openedAtMs < 280) {
        pressedOutside = false;
        return;
      }
      pressedOutside = isOutside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (Date.now() - openedAtMs < 280) return;
      if (pressedOutside && isOutside(e)) dialog.close('dismiss');
      pressedOutside = false;
    });
  }

  // ==================== LIVE WALLPAPER + ANIMATED CANVAS ====================
  function stopCanvasLoop() {
    if (canvasRafId) {
      cancelAnimationFrame(canvasRafId);
      canvasRafId = 0;
    }
  }

  function startCanvasEffect(canvas, preset) {
    stopCanvasLoop();
    if (!canvas || preset === 'none') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const particles = Array.from({ length: 34 }, (_, idx) => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: preset === 'shittim_water' ? (2 + Math.random() * 5) : (1.2 + Math.random() * 3.2),
      vx: (Math.random() - 0.5) * 0.35,
      vy: preset === 'shittim_water' ? (-0.2 - Math.random() * 0.45) : (-0.1 - Math.random() * 0.25),
      phase: Math.random() * Math.PI * 2,
      shape: idx % 4 // 0=circle, 1=triangle, 2=plus, 3=diamond
    }));

    let t = 0;
    const draw = () => {
      if (document.hidden || !canvas.isConnected) {
        canvasRafId = requestAnimationFrame(draw);
        return;
      }
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (Math.abs(canvas.clientWidth - w) > 80) resize();
      ctx.clearRect(0, 0, w, h);
      t += 0.014;

      if (preset === 'shittim_water') {
        // Gentle flooded Shittim classroom water caustics bands near bottom
        ctx.save();
        for (let i = 0; i < 4; i++) {
          const yBase = h * (0.68 + i * 0.085);
          ctx.beginPath();
          for (let x = 0; x <= w; x += 36) {
            const y = yBase + Math.sin(x * 0.006 + t * (1.1 + i * 0.2) + i) * (8 + i * 2);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `rgba(255, 255, 255, ${0.20 - i * 0.035})`;
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }
        ctx.restore();
      }

      for (const p of particles) {
        p.x += p.vx + Math.sin(t + p.phase) * 0.18;
        p.y += p.vy;
        if (p.y < -20) { p.y = h + 20; p.x = Math.random() * w; }
        if (p.x < -20) p.x = w + 20;
        if (p.x > w + 20) p.x = -20;

        const alpha = (0.28 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2 + p.phase)));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.strokeStyle = preset === 'shittim_water'
          ? `rgba(255, 255, 255, ${alpha})`
          : `rgba(125, 211, 252, ${alpha})`;
        ctx.fillStyle = preset === 'shittim_water'
          ? `rgba(224, 247, 255, ${alpha * 0.65})`
          : `rgba(56, 189, 248, ${alpha * 0.55})`;
        ctx.lineWidth = 1.4;

        if (p.shape === 0) {
          ctx.beginPath();
          ctx.arc(0, 0, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 1) {
          ctx.beginPath();
          ctx.moveTo(0, -p.r * 1.4);
          ctx.lineTo(p.r * 1.2, p.r);
          ctx.lineTo(-p.r * 1.2, p.r);
          ctx.closePath();
          ctx.stroke();
        } else if (p.shape === 2) {
          ctx.beginPath();
          ctx.moveTo(-p.r * 1.2, 0); ctx.lineTo(p.r * 1.2, 0);
          ctx.moveTo(0, -p.r * 1.2); ctx.lineTo(0, p.r * 1.2);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.r * 1.15, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
      canvasRafId = requestAnimationFrame(draw);
    };
    canvasRafId = requestAnimationFrame(draw);
  }

  function findActiveShell() {
    return document.querySelector('.agy-shell') || document.body;
  }

  function syncBackgroundLayer(theme) {
    const shell = findActiveShell();
    if (!shell) return;

    let bg = document.getElementById('shittim-live-bg');
    if (!bg) {
      bg = document.createElement('div');
      bg.id = 'shittim-live-bg';
      bg.setAttribute('aria-hidden', 'true');
      shell.prepend(bg);
    } else if (bg.parentElement !== shell) {
      shell.prepend(bg);
    }

    const st = currentState;
    const dim = st.dimming !== null && st.dimming !== undefined
      ? Math.max(0, Math.min(88, Number(st.dimming)))
      : (theme.dimming ?? (theme.isLight ? 14 : 60));

    const rawImg = st.customWallpaper || theme.wallpaper || '';
    const rawVid = st.customVideo || theme.wallpaperVideo || '';
    const activeYtUrl = st.wpEnabled && st.wpMode !== 'pure'
      ? (extractYouTubeId(st.customVideo) && (st.wpMode === 'youtube' || st.wpMode === 'video')
          ? st.customVideo
          : (extractYouTubeId(st.customWallpaper) && (st.wpMode === 'youtube' || st.wpMode === 'image')
              ? st.customWallpaper
              : ''))
      : '';
    const ytId = extractYouTubeId(activeYtUrl);

    // If active wallpaper is a YouTube URL, auto-import to crisp 1080p local MP4 via Rust Daemon!
    let resolvedLocalYtVideo = '';
    if (ytId) {
      const savedEntry = (Array.isArray(st.savedWallpapers) ? st.savedWallpapers : [])
        .find((x) => x && extractYouTubeId(x.url) === ytId && x.localUrl);
      if (savedEntry && savedEntry.localUrl) {
        resolvedLocalYtVideo = resolveMediaUrl(savedEntry.localUrl);
      } else if (!ytImportInFlight.has(ytId)) {
        importYouTubeVideo(activeYtUrl).then((res) => {
          if (res && res.ok && res.url) {
            saveState({ wpEnabled: true, wpMode: 'video', customVideo: res.url });
          }
        });
      }
    }

    const wpImgUrl = ytId ? getYouTubeThumbUrl(ytId) : resolveMediaUrl(rawImg);
    const wpVidUrl = resolvedLocalYtVideo || (ytId ? '' : resolveMediaUrl(rawVid));
    const useVideo = st.wpEnabled && st.wpMode !== 'pure' && Boolean(wpVidUrl) && (st.wpMode === 'video' || Boolean(resolvedLocalYtVideo));
    const useImage = st.wpEnabled && st.wpMode !== 'pure' && !useVideo && Boolean(wpImgUrl);
    const canvasPreset = st.canvasPreset || theme.canvasPreset || 'shittim_water';

    // Remove legacy iframe if any
    const oldYtEl = bg.querySelector('.shittim-bg-yt');
    if (oldYtEl) oldYtEl.remove();

    // Update base image / pure gradient
    bg.style.background = theme.pureBg || 'linear-gradient(155deg, #d8f2ff, #38bdf8)';

    let imgEl = bg.querySelector('.shittim-bg-img');
    if (useImage) {
      if (!imgEl) {
        imgEl = document.createElement('img');
        imgEl.className = 'shittim-bg-img';
        imgEl.alt = '';
        bg.prepend(imgEl);
      }
      if (imgEl.dataset.src !== wpImgUrl) {
        imgEl.dataset.src = wpImgUrl;
        imgEl.src = wpImgUrl;
      }
      imgEl.style.display = 'block';
    } else if (imgEl) {
      imgEl.style.display = 'none';
    }

    let vidEl = bg.querySelector('.shittim-bg-video');
    if (useVideo) {
      if (!vidEl) {
        vidEl = document.createElement('video');
        vidEl.className = 'shittim-bg-video';
        vidEl.autoplay = true;
        vidEl.loop = true;
        vidEl.muted = true;
        vidEl.playsInline = true;
        bg.prepend(vidEl);
      }
      if (wpImgUrl) vidEl.poster = wpImgUrl;
      if (vidEl.dataset.src !== wpVidUrl) {
        vidEl.dataset.src = wpVidUrl;
        vidEl.src = wpVidUrl;
        vidEl.play().catch(() => {});
      }
      vidEl.style.display = 'block';
    } else if (vidEl) {
      vidEl.pause();
      vidEl.style.display = 'none';
    }

    let canvasEl = bg.querySelector('.shittim-bg-canvas');
    if (canvasPreset !== 'none') {
      if (!canvasEl) {
        canvasEl = document.createElement('canvas');
        canvasEl.className = 'shittim-bg-canvas';
        bg.appendChild(canvasEl);
      }
      canvasEl.style.display = 'block';
      if (canvasEl.dataset.preset !== canvasPreset) {
        canvasEl.dataset.preset = canvasPreset;
        startCanvasEffect(canvasEl, canvasPreset);
      }
    } else {
      stopCanvasLoop();
      if (canvasEl) {
        canvasEl.dataset.preset = 'none';
        canvasEl.style.display = 'none';
      }
    }

    let veil = bg.querySelector('.shittim-bg-veil');
    if (!veil) {
      veil = document.createElement('div');
      veil.className = 'shittim-bg-veil';
      bg.appendChild(veil);
    }
    const veilColor = theme.isLight
      ? `rgba(240, 249, 255, ${(dim / 100).toFixed(2)})`
      : `rgba(6, 16, 32, ${(dim / 100).toFixed(2)})`;
    veil.style.background = veilColor;
  }

  // Pause background video when window hidden to keep GPU cool
  document.addEventListener('visibilitychange', () => {
    const vid = document.querySelector('#shittim-live-bg .shittim-bg-video');
    if (!vid) return;
    if (document.hidden) vid.pause();
    else if (vid.style.display !== 'none') vid.play().catch(() => {});
  }, { signal: ac.signal });

  // ==================== CORE BLUE ARCHIVE THEME CSS ====================
  function applyTheme() {
    const theme = getActiveTheme();
    const isLight = Boolean(theme.isLight);
    document.documentElement.setAttribute('data-shittim-theme', currentState.themeKey);
    document.documentElement.setAttribute('data-shittim-light', isLight ? '1' : '0');

    let styleEl = document.getElementById('shittim-core-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'shittim-core-style';
      document.head.appendChild(styleEl);
    }

    const aronaUrl = resolveMediaUrl(currentState.aronaCustomSprite || theme.agentAvatar || 'assets/arona/arona-full.png');
    const aronaAvatarUrl = resolveMediaUrl('assets/arona/arona-avatar.png');
    const senseiAvatarUrl = resolveMediaUrl('assets/arona/sensei-avatar.jpg');
    const avatarFrameSvg = `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 54" preserveAspectRatio="none">
        <polygon points="9,1.5 58.5,1.5 51,52.5 1.5,52.5" fill="none" stroke="#ffffff" stroke-width="4.2" stroke-linejoin="round"/>
        <polygon points="9,1.5 58.5,1.5 51,52.5 1.5,52.5" fill="none" stroke="#364860" stroke-opacity="0.55" stroke-width="1.2" stroke-linejoin="round"/>
      </svg>`
    )}`;
    const shittimHeaderSvg = `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 54" preserveAspectRatio="none">
        <!-- Outer subtle cyan tech double-frame -->
        <polygon points="10,1.5 990,1.5 998.5,10 998.5,44 990,52.5 10,52.5 1.5,44 1.5,10" fill="none" stroke="#38bdf8" stroke-opacity="0.62" stroke-width="1.4"/>
        <!-- Main chamfered white/navy glass plate -->
        <polygon points="13,4.5 987,4.5 994.5,12 994.5,42 987,49.5 13,49.5 5.5,42 5.5,12" fill="${isLight ? '#f7fbff' : '#0f2240'}" fill-opacity="0.95" stroke="${isLight ? '#93d5ff' : '#38bdf8'}" stroke-opacity="${isLight ? '0.90' : '0.62'}" stroke-width="1.3"/>
        <!-- Subtle crystal sheen on right -->
        <polygon points="760,5 986,5 994,13 994,42 820,42" fill="#38bdf8" fill-opacity="${isLight ? '0.09' : '0.12'}"/>
        <!-- Top-left diagonal tech slashes -->
        <g fill="#38bdf8" fill-opacity="0.60">
          <polygon points="122,7 127,7 124,11 119,11"/>
          <polygon points="131,7 136,7 133,11 128,11"/>
          <polygon points="140,7 145,7 142,11 137,11"/>
          <polygon points="149,7 154,7 151,11 146,11"/>
        </g>
        <!-- Corner micro-brackets -->
        <path d="M13,38 L13,42 L18,42" fill="none" stroke="#64748b" stroke-opacity="0.70" stroke-width="1.3"/>
        <path d="M980,10 L987,10 L987,16" fill="none" stroke="#64748b" stroke-opacity="0.70" stroke-width="1.3"/>
        <rect x="26" y="40.5" width="16" height="2" rx="1" fill="#94a3b8" fill-opacity="0.60"/>
        <!-- Signature stepped Blue Archive yellow-gold bottom trim bar -->
        <polygon points="9,44 161,44 167,47.2 872,47.2 878,44 991,44 987,49.2 13,49.2" fill="#fbbf24"/>
        <rect x="167" y="47" width="705" height="2.2" fill="#fde047"/>
      </svg>`
    )}`;
    const navNewChatUrl = resolveMediaUrl('assets/ui/btn-new-chat.png');
    const navAutoUrl = resolveMediaUrl('assets/ui/btn-automations.png');
    const navCustomUrl = resolveMediaUrl('assets/ui/btn-customizations.png');
    const momoOn = currentState.momotalkChat !== false;
    const senseiDisplay = String(currentState.senseiName || 'Origami Sensei').replace(/["\\]/g, '');
    const accent = theme.accent || '#128afa';
    const accent2 = theme.accentSecondary || '#f472b6';
    const gold = theme.accentGold || '#facc15';
    const navy = theme.navy || '#1e3a5f';
    const textInk = theme.uiTextColor || (isLight ? '#153052' : '#edf7ff');
    const mutedInk = theme.uiMutedColor || (isLight ? '#456891' : '#9cc5eb');

    // Blue Archive Theme UI Button SVG Backgrounds (Arona Crystal + Plana Cyber Circuit)
    const aronaBtnSvg = `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 52" preserveAspectRatio="none">
        <defs>
          <linearGradient id="ag" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#1982f5"/>
            <stop offset="48%" stop-color="#42b7fa"/>
            <stop offset="82%" stop-color="#8be0ff"/>
            <stop offset="100%" stop-color="#d8f4ff"/>
          </linearGradient>
        </defs>
        <rect width="360" height="52" fill="url(#ag)"/>
        <polygon points="0,0 78,0 44,52 0,52" fill="#ffffff" fill-opacity="0.08"/>
        <polygon points="78,0 156,0 116,52 44,52" fill="#0b5ed7" fill-opacity="0.08"/>
        <polygon points="156,0 232,0 198,52 116,52" fill="#ffffff" fill-opacity="0.14"/>
        <polygon points="232,0 310,0 272,52 198,52" fill="#ffffff" fill-opacity="0.22"/>
        <polygon points="310,0 360,0 360,52 272,52" fill="#ffffff" fill-opacity="0.34"/>
        <polygon points="200,0 250,26 198,52" fill="#ffffff" fill-opacity="0.18"/>
        <polygon points="290,0 340,26 290,52" fill="#ffffff" fill-opacity="0.22"/>
        <g stroke="#ffffff" stroke-opacity="0.62" stroke-width="1.2" fill="none">
          <path d="M12 44 L48 44 L58 34 L94 34"/>
          <path d="M230 12 L268 12 L280 24 L336 24"/>
          <path d="M250 42 L292 42 L302 32 L348 32"/>
          <circle cx="94" cy="34" r="2.2" fill="#ffffff"/>
          <circle cx="230" cy="12" r="2.2" fill="#ffffff"/>
          <circle cx="336" cy="24" r="2.2" fill="#ffffff"/>
        </g>
      </svg>`
    )}`;

    const planaCircuitSvg = `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 48" preserveAspectRatio="none">
        <g stroke="#7dd3fc" stroke-opacity="0.14" stroke-width="0.7">
          <path d="M0 12 H360 M0 24 H360 M0 36 H360 M36 0 V48 M72 0 V48 M108 0 V48 M252 0 V48 M288 0 V48 M324 0 V48"/>
        </g>
        <g stroke="#38bdf8" stroke-opacity="0.80" stroke-width="1.3" fill="none">
          <path d="M8 10 L36 10 L46 20 L74 20"/>
          <path d="M10 38 L44 38 L52 30"/>
          <circle cx="74" cy="20" r="2.1" fill="#38bdf8"/>
          <circle cx="52" cy="30" r="1.9" fill="#38bdf8"/>
        </g>
        <g stroke="#f472b6" stroke-opacity="0.90" stroke-width="1.4" fill="none">
          <path d="M248 10 L292 10 L304 22 L348 22"/>
          <path d="M266 38 L314 38 L326 28 L352 28"/>
          <circle cx="248" cy="10" r="2.2" fill="#f472b6"/>
          <circle cx="266" cy="38" r="2" fill="#f472b6"/>
        </g>
        <g fill="#f472b6" fill-opacity="0.85">
          <polygon points="242,42 248,42 245,46 239,46"/>
          <polygon points="251,42 257,42 254,46 248,46"/>
          <polygon points="260,42 266,42 263,46 257,46"/>
          <rect x="334" y="4" width="20" height="2.4" rx="1"/>
        </g>
        <rect x="6" y="4" width="20" height="2.4" rx="1" fill="#38bdf8" fill-opacity="0.9"/>
      </svg>`
    )}`;

    styleEl.textContent = `
      :root {
        --shittim-accent: ${accent};
        --shittim-pink: ${accent2};
        --shittim-gold: ${gold};
        --shittim-navy: ${navy};
        --shittim-ink: ${textInk};
        --shittim-muted: ${mutedInk};
        color-scheme: ${isLight ? 'light' : 'dark'};
        accent-color: ${accent};
      }

      .agy-shell {
        position: relative !important;
        background: transparent !important;
      }

      #shittim-live-bg {
        position: fixed;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        overflow: hidden;
      }
      #shittim-live-bg .shittim-bg-img,
      #shittim-live-bg .shittim-bg-video {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: center;
      }
      #shittim-live-bg .shittim-bg-yt {
        position: absolute;
        top: 50%;
        left: 50%;
        width: max(100vw, 177.78vh);
        height: max(100vh, 56.25vw);
        transform: translate(-50%, -50%) scale(1.04);
        border: 0;
        pointer-events: none;
      }
      #shittim-live-bg .shittim-bg-canvas,
      #shittim-live-bg .shittim-bg-veil {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
      }

      /* Respect Antigravity embedded browser hole */
      body[data-has-browser-hole="true"] #shittim-live-bg {
        opacity: 0.35;
      }

      .agy-shell > :not(#shittim-live-bg) {
        position: relative;
        z-index: 1;
      }

      /* Transparent main chat & shell layers over Shittim Chest wallpaper */
      .agy-shell .agy-sheet,
      .agy-shell .agy-inset-shell,
      .agy-shell [class*="agy-inset-shell"],
      .agy-shell .browser-hole-opaque,
      .agy-shell [data-main-content-body="true"],
      .agy-shell [data-side-panel-body="true"],
      .agy-shell [class*="--shell-canvas"],
      .agy-shell div.absolute.bottom-0.pointer-events-none,
      .agy-shell .bg-background:not(.settings-modal-container):not(.settings-modal-container *):not([data-shittim-btn]) {
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
      }

      /* Sidebar & Header Glass */
      .agy-shell aside,
      .agy-shell [data-sidebar="true"],
      .agy-shell .bg-sidebar {
        background: ${theme.sidebarBg || 'rgba(244,250,255,0.84)'} !important;
        border-right: 1px solid ${isLight ? 'rgba(18,138,250,0.22)' : 'rgba(56,189,248,0.22)'} !important;
      }
      /* Blue Archive Schale OS Chamfered Floating Top Header Bar (with Stepped Gold Trim!) */
      .agy-shell [data-main-content-header] {
        position: relative !important;
        margin: 8px 12px 4px 12px !important;
        padding: 4px 16px 8px 16px !important;
        min-height: 48px !important;
        border: none !important;
        border-radius: 10px !important;
        background: url("${shittimHeaderSvg}") center / 100% 100% no-repeat !important;
        box-shadow: 0 6px 20px ${isLight ? 'rgba(18, 138, 250, 0.16)' : 'rgba(0, 0, 0, 0.36)'} !important;
        color: ${isLight ? '#153052' : '#f0f9ff'} !important;
      }
      .agy-shell [data-main-content-header] > div,
      .agy-shell [data-main-content-header] [class*="@container/titlebar"] {
        background: transparent !important;
        background-color: transparent !important;
        border: none !important;
      }
      .agy-shell [data-main-content-header] :is(span, h1, h2, p, a) {
        color: ${isLight ? '#153052' : '#f0f9ff'} !important;
        font-weight: 700 !important;
      }
      .agy-shell [data-main-content-header] button {
        transition: transform 0.13s ease, filter 0.13s ease, box-shadow 0.13s ease !important;
      }
      .agy-shell [data-main-content-header] button[class*="bg-primary"],
      .agy-shell [data-main-content-header] button[class*="bg-blue"] {
        background: linear-gradient(180deg, #42b4ff 0%, #147ef2 100%) !important;
        color: #ffffff !important;
        border: 1.5px solid #bae6fd !important;
        border-radius: 999px !important;
        box-shadow: 0 0 12px rgba(56, 189, 248, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.65) !important;
      }
      .agy-shell [data-main-content-header] button[class*="bg-primary"] *,
      .agy-shell [data-main-content-header] button[class*="bg-blue"] * {
        color: #ffffff !important;
      }
      .agy-shell [data-main-content-header] button:hover {
        transform: translateY(-1px) !important;
        filter: brightness(1.06) !important;
      }

      /* Chat bubbles & cards — Authentic Blue Archive Club / MomoTalk Style (Slanted Avatar + Dark Slate Bubble!) */
      ${momoOn ? `
      /* Origami Sensei's Message (Right side: Blue Archive Slate-Blue Bubble + Slanted Avatar Outside!) */
      .agy-shell [data-testid="user-message"] {
        position: relative !important;
        overflow: visible !important;
        margin-top: 26px !important;
        margin-right: 68px !important;
        margin-bottom: 6px !important;
        background: rgba(45, 96, 158, 0.95) !important;
        color: #ffffff !important;
        border: 1px solid rgba(125, 211, 252, 0.45) !important;
        border-radius: 10px !important;
        padding: 11px 16px !important;
        min-height: 44px !important;
        box-shadow: 0 4px 14px rgba(20, 40, 72, 0.24) !important;
        box-sizing: border-box !important;
      }
      .agy-shell [data-testid="user-message"] div:not(pre):not(code),
      .agy-shell [data-testid="user-message"] p {
        background: transparent !important;
        background-color: transparent !important;
        border-color: transparent !important;
        box-shadow: none !important;
      }
      .agy-shell [data-testid="user-message"]::before {
        content: "${senseiDisplay}";
        position: absolute;
        top: -22px;
        right: 4px;
        font-size: 12.5px;
        font-weight: 800;
        letter-spacing: 0.01em;
        color: ${isLight ? '#244062' : '#e0f2fe'};
        text-shadow: ${isLight
          ? '0 0 8px rgba(255,255,255,0.95), 0 1px 2px rgba(255,255,255,0.95)'
          : '0 1px 4px rgba(0,0,0,0.85)'};
        pointer-events: none;
        white-space: nowrap;
      }
      .agy-shell [data-testid="user-message"]::after {
        content: "";
        position: absolute;
        top: -20px;
        right: -66px;
        width: 58px;
        height: 52px;
        background-image: url("${avatarFrameSvg}"), url("${senseiAvatarUrl}");
        background-size: 100% 100%, cover;
        background-position: center, center;
        background-repeat: no-repeat, no-repeat;
        clip-path: polygon(14% 0%, 100% 0%, 86% 100%, 0% 100%);
        filter: drop-shadow(0 3px 6px rgba(15, 30, 56, 0.30));
        pointer-events: none;
      }
      .agy-shell [data-testid="user-message"],
      .agy-shell [data-testid="user-message"] :is(p, span, div, li, strong, em, a) {
        color: #ffffff !important;
      }

      /* Arona's Message (Left side: Authentic Dark Slate #3a4d66 Bubble + Slanted Avatar Outside!) */
      .agy-shell [data-testid="agent-response"] {
        position: relative !important;
        overflow: visible !important;
        margin-top: 26px !important;
        margin-left: 68px !important;
        margin-bottom: 8px !important;
        background: rgba(54, 72, 96, 0.94) !important;
        color: #f8fafc !important;
        border: 1px solid rgba(148, 179, 214, 0.30) !important;
        border-radius: 10px !important;
        padding: 13px 18px !important;
        min-height: 46px !important;
        box-shadow: 0 5px 16px rgba(18, 32, 54, 0.26) !important;
        box-sizing: border-box !important;
      }
      .agy-shell [data-testid="agent-response"] :is(p, li, td, th, h1, h2, h3, h4, strong, em, span, blockquote) {
        color: #f8fafc !important;
      }
      .agy-shell [data-testid="agent-response"] a {
        color: #7dd3fc !important;
        text-decoration-color: rgba(125, 211, 252, 0.55) !important;
      }
      .agy-shell [data-testid="agent-response"] code {
        background: rgba(15, 26, 44, 0.65) !important;
        color: #bae6fd !important;
        border-radius: 5px !important;
        padding: 1px 5px !important;
      }
      .agy-shell [data-testid="agent-response"] pre {
        background: rgba(15, 24, 40, 0.88) !important;
        border: 1px solid rgba(125, 211, 252, 0.24) !important;
        border-radius: 8px !important;
      }
      .agy-shell [data-testid="agent-response"] pre code {
        background: transparent !important;
        padding: 0 !important;
      }
      .agy-shell [data-testid="agent-response"] table {
        background: rgba(24, 36, 56, 0.55) !important;
        border-radius: 8px !important;
      }
      .agy-shell [data-testid="agent-response"]::before {
        content: "";
        position: absolute;
        top: -20px;
        left: -66px;
        width: 58px;
        height: 52px;
        background-image: url("${avatarFrameSvg}"), url("${aronaAvatarUrl}");
        background-size: 100% 100%, cover;
        background-position: center, center;
        background-repeat: no-repeat, no-repeat;
        clip-path: polygon(14% 0%, 100% 0%, 86% 100%, 0% 100%);
        filter: drop-shadow(0 3px 6px rgba(15, 30, 56, 0.30));
        pointer-events: none;
      }
      .agy-shell [data-testid="agent-response"]::after {
        content: "Arona";
        position: absolute;
        top: -22px;
        left: 4px;
        font-size: 12.5px;
        font-weight: 800;
        letter-spacing: 0.01em;
        color: ${isLight ? '#244062' : '#e0f2fe'};
        text-shadow: ${isLight
          ? '0 0 8px rgba(255,255,255,0.95), 0 1px 2px rgba(255,255,255,0.95)'
          : '0 1px 4px rgba(0,0,0,0.85)'};
        pointer-events: none;
        white-space: nowrap;
      }
      .agy-shell .surface-composer,
      .agy-shell [data-testid="chat-composer"] {
        border: 1.5px solid ${isLight ? 'rgba(54, 72, 96, 0.35)' : 'rgba(125, 211, 252, 0.45)'} !important;
        border-radius: 14px !important;
        background: ${isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(22, 34, 54, 0.95)'} !important;
        box-shadow: 0 8px 24px ${isLight ? 'rgba(20, 45, 84, 0.14)' : 'rgba(0, 0, 0, 0.42)'} !important;
      }
      .agy-shell .surface-composer :is(textarea, [contenteditable="true"], p),
      .agy-shell [data-testid="chat-composer"] :is(textarea, [contenteditable="true"], p) {
        color: ${isLight ? '#153052' : '#f8fafc'} !important;
        caret-color: #128afa !important;
      }
      ` : `
      .agy-shell [data-testid="user-message"] {
        background: ${theme.userBubbleBg || 'rgba(18,138,250,0.14)'} !important;
        border: 1.5px solid ${theme.userBubbleBorder || 'rgba(18,138,250,0.42)'} !important;
        border-radius: 14px 4px 14px 14px !important;
        box-shadow: 0 4px 14px rgba(18, 138, 250, 0.10);
      }

      .agy-shell [data-testid="agent-response"] {
        background: ${theme.agentSurfaceBg || 'rgba(255,255,255,0.86)'} !important;
        border: 1px solid ${theme.agentSurfaceBorder || 'rgba(56,189,248,0.34)'} !important;
        border-radius: 6px 16px 16px 16px !important;
        padding: 12px 16px !important;
        box-shadow: 0 6px 20px ${isLight ? 'rgba(30,58,95,0.08)' : 'rgba(0,0,0,0.28)'};
      }
      `}

      /* Composer strip pills (Blue Archive skewed style) */
      .agy-shell [data-testid="project-selector-trigger"],
      .agy-shell [aria-label="Select Environment"],
      .agy-shell [data-testid="branch-pill-trigger"],
      .agy-shell [data-testid="model-selector-trigger"] {
        background: ${theme.pillBg || 'rgba(30,58,95,0.86)'} !important;
        color: ${theme.pillTextColor || '#f8fcff'} !important;
        border: 1px solid ${theme.pillBorder || 'rgba(125,211,252,0.55)'} !important;
        border-radius: 8px !important;
        transition: transform 0.14s ease, background 0.14s ease, box-shadow 0.14s ease !important;
      }
      .agy-shell [data-testid="model-selector-trigger"]:hover {
        background: ${theme.pillHoverBg || 'rgba(18,138,250,0.92)'} !important;
        transform: translateY(-1px);
        box-shadow: 0 4px 14px rgba(18,138,250,0.35);
      }

      /* Shittim Studio sidebar trigger button (Arona Crystal Banner) */
      #shittim-sidebar-btn {
        position: relative;
        display: flex;
        align-items: center;
        gap: 8px;
        width: calc(100% - 12px);
        margin: 6px auto;
        padding: 8px 11px;
        border-radius: 10px;
        border: 1.5px solid #93e2ff;
        background-image: url("${aronaBtnSvg}");
        background-size: 100% 100%;
        color: #ffffff;
        text-shadow: 0 1px 4px rgba(12, 58, 128, 0.55);
        font-weight: 800;
        font-size: 12.5px;
        letter-spacing: 0.02em;
        cursor: pointer;
        box-shadow: 0 4px 14px rgba(18, 138, 250, 0.30), inset 0 1px 0 rgba(255,255,255,0.65);
        transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
        overflow: hidden;
      }
      #shittim-sidebar-btn:hover {
        transform: translateY(-1px);
        filter: brightness(1.05);
        box-shadow: 0 6px 18px rgba(18, 138, 250, 0.44), inset 0 1px 0 rgba(255,255,255,0.85);
      }
      #shittim-sidebar-btn .shittim-sb-dot {
        width: 22px;
        height: 22px;
        border-radius: 999px;
        background: rgba(255,255,255,0.28) url("${aronaUrl}") center top / cover no-repeat;
        border: 1.5px solid #ffffff;
        flex-shrink: 0;
      }
      #shittim-sidebar-btn .shittim-sb-tag {
        margin-left: auto;
        font-size: 9.5px;
        padding: 2px 6px;
        border-radius: 4px;
        background: #fde047;
        color: #1e3a5f;
        text-shadow: none;
        font-weight: 900;
        transform: skewX(-8deg);
      }

      /* ==================== BLUE ARCHIVE SIDEBAR BUTTON THEMES (ARONA & PLANA) ==================== */
      /* Top 3 Hero Nav Buttons: New Conversation / Automations / Customizations */
      .agy-shell [data-shittim-btn="nav-new-chat"],
      .agy-shell [data-shittim-btn="nav-automations"],
      .agy-shell [data-shittim-btn="nav-customizations"] {
        position: relative !important;
        overflow: hidden !important;
        margin: 4px 4px !important;
        width: calc(100% - 8px) !important;
        min-height: 44px !important;
        padding: 8px 66px 8px 12px !important;
        border-radius: 10px !important;
        background-color: transparent !important;
        background-size: cover !important;
        background-position: right center !important;
        background-repeat: no-repeat !important;
        color: #ffffff !important;
        font-weight: 800 !important;
        text-shadow: 0 1px 5px rgba(8, 30, 74, 0.85) !important;
        transition: transform 0.14s ease, filter 0.14s ease, box-shadow 0.14s ease !important;
      }
      .agy-shell [data-shittim-btn="nav-new-chat"],
      .agy-shell .bg-background[data-shittim-btn="nav-new-chat"] {
        border: 1.5px solid #93e2ff !important;
        background-image: linear-gradient(90deg, rgba(16, 118, 240, 0.25) 0%, rgba(16, 118, 240, 0) 55%), url("${navNewChatUrl}") !important;
        background-size: cover !important;
        background-position: right center !important;
        background-repeat: no-repeat !important;
        box-shadow: 0 4px 14px rgba(18, 138, 250, 0.30), inset 0 1px 0 rgba(255,255,255,0.72) !important;
      }
      .agy-shell [data-shittim-btn="nav-automations"] {
        border: 1.5px solid #7dd3fc !important;
        background-image: linear-gradient(90deg, rgba(24, 92, 220, 0.25) 0%, rgba(24, 92, 220, 0) 55%), url("${navAutoUrl}") !important;
        box-shadow: 0 4px 14px rgba(37, 99, 235, 0.32), inset 0 1px 0 rgba(255,255,255,0.62) !important;
      }
      .agy-shell [data-shittim-btn="nav-customizations"] {
        border: 1.5px solid transparent !important;
        background:
          url("${navCustomUrl}") right center / cover no-repeat padding-box,
          linear-gradient(90deg, #38bdf8 0%, #60a5fa 45%, #f472b6 100%) border-box !important;
        box-shadow: 0 4px 14px rgba(9, 20, 40, 0.38), 0 0 10px rgba(244, 114, 182, 0.24) !important;
      }
      .agy-shell [data-shittim-btn="nav-new-chat"]:hover,
      .agy-shell [data-shittim-btn="nav-automations"]:hover,
      .agy-shell [data-shittim-btn="nav-customizations"]:hover {
        transform: translateY(-1px) !important;
        filter: brightness(1.07) !important;
      }
      .agy-shell [data-shittim-btn="nav-new-chat"] *,
      .agy-shell [data-shittim-btn="nav-automations"] *,
      .agy-shell [data-shittim-btn="nav-customizations"] * {
        color: #ffffff !important;
        font-weight: 800 !important;
        text-shadow: 0 1px 5px rgba(8, 30, 74, 0.88) !important;
      }
      .agy-shell [data-shittim-btn="nav-new-chat"] svg,
      .agy-shell [data-shittim-btn="nav-automations"] svg,
      .agy-shell [data-shittim-btn="nav-customizations"] svg {
        color: #ffffff !important;
        stroke: #ffffff !important;
        filter: drop-shadow(0 1px 3px rgba(8, 30, 74, 0.72)) !important;
      }

      /* แบบที่ 1 (Chat Row): ปุ่มแชตในรายการ — Theme: Arona Crystal Sky */
      .agy-shell [data-shittim-btn="arona-chat"] {
        position: relative !important;
        margin: 3px 6px !important;
        width: calc(100% - 12px) !important;
        border-radius: 9px !important;
        border: 1.5px solid #93e2ff !important;
        background-image: url("${aronaBtnSvg}"), linear-gradient(95deg, #1b87f5 0%, #44bbfa 60%, #b8ecff 100%) !important;
        background-size: 100% 100% !important;
        box-shadow: 0 3px 10px rgba(18, 138, 250, 0.22), inset 0 1px 0 rgba(255,255,255,0.60) !important;
        transition: transform 0.13s ease, box-shadow 0.14s ease, filter 0.14s ease !important;
      }
      .agy-shell [data-shittim-btn="arona-chat"] *,
      .agy-shell [data-shittim-btn="arona-chat"] {
        color: #ffffff !important;
        text-shadow: 0 1px 4px rgba(10, 48, 112, 0.78) !important;
        font-weight: 700 !important;
      }
      .agy-shell [data-shittim-btn="arona-chat"]:hover,
      .agy-shell [data-shittim-btn="arona-chat"][aria-current="page"],
      .agy-shell [data-shittim-btn="arona-chat"][data-active="true"] {
        border-color: #ffffff !important;
        filter: brightness(1.07) !important;
        transform: translateX(2px) !important;
        box-shadow: 0 5px 15px rgba(18, 138, 250, 0.42), inset 0 0 0 1px rgba(255,255,255,0.75) !important;
      }

      /* แบบที่ 2: ปุ่มหัวข้อโปรเจกต์ — Theme: Plana (Deep Cyber Navy-Plum + Cyan/Pink Circuit Border!) */
      .agy-shell [data-shittim-btn="plana-project"],
      .agy-shell .bg-sidebar [class*="group/headerbtn"] {
        position: relative !important;
        margin: 5px 6px 3px !important;
        width: calc(100% - 12px) !important;
        border-radius: 9px !important;
        border: 1.5px solid transparent !important;
        background:
          url("${planaCircuitSvg}") center / 100% 100% no-repeat padding-box,
          linear-gradient(95deg, #0c1f38 0%, #172d4a 48%, #2a2244 80%, #441e3f 100%) padding-box,
          linear-gradient(90deg, #38bdf8 0%, #60a5fa 45%, #f472b6 100%) border-box !important;
        color: #f8fafc !important;
        box-shadow: 0 4px 14px rgba(9, 20, 40, 0.42), 0 0 10px rgba(244, 114, 182, 0.22) !important;
        transition: transform 0.14s ease, box-shadow 0.14s ease, filter 0.14s ease !important;
      }
      .agy-shell [data-shittim-btn="plana-project"] *,
      .agy-shell .bg-sidebar [class*="group/headerbtn"] * {
        color: #f8fafc !important;
        text-shadow: 0 1px 4px rgba(0, 0, 0, 0.70) !important;
        font-weight: 800 !important;
      }
      .agy-shell [data-shittim-btn="plana-project"] svg,
      .agy-shell .bg-sidebar [class*="group/headerbtn"] svg {
        color: #7dd3fc !important;
        filter: drop-shadow(0 0 4px rgba(244, 114, 182, 0.65)) !important;
      }
      .agy-shell [data-shittim-btn="plana-project"]:hover,
      .agy-shell .bg-sidebar [class*="group/headerbtn"]:hover {
        transform: translateY(-1px) !important;
        filter: brightness(1.12) !important;
        box-shadow: 0 6px 18px rgba(9, 20, 40, 0.52), 0 0 14px rgba(244, 114, 182, 0.38) !important;
      }

      /* Scrollbars */
      .agy-shell * {
        scrollbar-color: ${isLight ? 'rgba(18,138,250,0.45) transparent' : 'rgba(56,189,248,0.45) transparent'};
        scrollbar-width: thin;
      }
      @supports not (scrollbar-color: auto) {
        .agy-shell * { scrollbar-width: auto; }
        .agy-shell *::-webkit-scrollbar { width: 8px; height: 8px; }
        .agy-shell *::-webkit-scrollbar-thumb { background: rgba(56,189,248,0.45); border-radius: 999px; }
      }
    `;

    syncBackgroundLayer(theme);
  }

  // ==================== SIDEBAR STUDIO TRIGGER ====================
  function injectSidebarButton() {
    if (document.getElementById('shittim-sidebar-btn')) return;
    const navRoot = document.querySelector('[data-testid="sidebar-navigation-items"]')
      || document.querySelector('.bg-sidebar nav')
      || document.querySelector('.bg-sidebar');
    if (!navRoot) return;

    const btn = document.createElement('button');
    btn.id = 'shittim-sidebar-btn';
    btn.type = 'button';
    btn.innerHTML = `<span class="shittim-sb-dot"></span><span>Shittim Studio</span><span class="shittim-sb-tag">BA</span>`;
    btn.title = 'Open Blue Archive Shittim Chest Theme Studio';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      playSfx('open');
      openStudio();
    });
    navRoot.appendChild(btn);
  }

  // ==================== TAG SIDEBAR ITEMS FOR ARONA (CHAT) & PLANA (PROJECT) THEMES ====================
  function tagSidebarThemeButtons() {
    const roots = Array.from(document.querySelectorAll(
      '[data-testid="sidebar-navigation-items"], .agy-shell .bg-sidebar, .agy-shell aside, [data-sidebar="true"]'
    ));
    if (!roots.length) return;

    // 1. Exact span/label lookup for the 3 top hero buttons (handles button, a, AND div rows!)
    const navMatch = [
      { test: (t) => t === 'new conversation' || t === 'new chat', tag: 'nav-new-chat' },
      { test: (t) => t === 'automations', tag: 'nav-automations' },
      { test: (t) => t === 'customizations', tag: 'nav-customizations' }
    ];

    for (const root of roots) {
      const spans = root.querySelectorAll('span, button, a');
      for (const node of spans) {
        if (node.id === 'shittim-sidebar-btn' || node.closest('#shittim-sidebar-btn')) continue;
        const txt = (node.textContent || '').trim().toLowerCase();
        if (!txt || txt.length > 36) continue;
        const matched = navMatch.find((m) => m.test(txt));
        if (!matched) continue;
        const row = node.closest('a, button, [role="button"], [tabindex="0"]') || node.parentElement;
        if (!row || row === root || row.id === 'shittim-sidebar-btn') continue;
        const r = row.getBoundingClientRect();
        if (r.width >= 90 && r.height >= 20 && r.height <= 76) {
          if (row.dataset.shittimBtn !== matched.tag) row.dataset.shittimBtn = matched.tag;
        }
      }
    }

    // 2. Project headers -> Plana; Conversation links -> Arona Chat
    const SKIP_LABELS = new Set([
      'new conversation', 'new chat', 'automations', 'customizations',
      'settings', 'plugins', 'projects', 'shittim chest', 'shittim studio'
    ]);

    for (const root of roots) {
      // Tag project folder headers explicitly
      root.querySelectorAll('[class*="group/headerbtn"], [class*="group/section-header"]').forEach((el) => {
        const txt = (el.textContent || '').trim().toLowerCase();
        if (txt && !SKIP_LABELS.has(txt)) {
          if (el.dataset.shittimBtn !== 'plana-project') el.dataset.shittimBtn = 'plana-project';
        }
      });

      // Tag individual conversation items inside the projects list
      const links = root.querySelectorAll('a, [role="listitem"] button, [role="treeitem"]');
      for (const el of links) {
        if (el.id === 'shittim-sidebar-btn' || el.dataset.shittimBtn) continue;
        if (el.closest('[data-testid="sidebar-navigation-items"]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 95 || r.height < 20 || r.height > 72) continue;
        const txt = (el.textContent || '').trim().toLowerCase();
        if (!txt || SKIP_LABELS.has(txt)) continue;
        const cls = String(el.className || '');
        if (cls.includes('group/headerbtn') || cls.includes('group/section-header')) {
          el.dataset.shittimBtn = 'plana-project';
        } else {
          el.dataset.shittimBtn = 'arona-chat';
        }
      }
    }
  }

  function openStudio() {
    loadLazyModule('studio')
      .then((factory) => {
        if (typeof factory === 'function') factory(window.__SHITTIM_API__);
      })
      .catch((err) => console.warn('[shittim] studio load error:', err));
  }

  function openCampaignPicker(triggerBtn) {
    loadLazyModule('picker')
      .then((factory) => {
        if (typeof factory === 'function') {
          const opener = factory(window.__SHITTIM_API__);
          if (typeof opener === 'function') opener(triggerBtn);
        }
      })
      .catch((err) => console.warn('[shittim] picker load error:', err));
  }

  // ==================== MODEL PICKER INTERCEPTOR ====================
  function findModelTrigger(ev) {
    const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
    for (let i = 0; i < path.length; i++) {
      const node = path[i];
      if (!node || node.nodeType !== 1 || typeof node.getAttribute !== 'function') continue;
      if (node.id && node.id.startsWith('shittim-')) return null;
      if (node.getAttribute('data-testid') === 'model-selector-trigger') return node;
      if (node.tagName === 'BUTTON' || node.getAttribute('role') === 'button') {
        const aria = (node.getAttribute('aria-label') || '').toLowerCase();
        if (aria.includes('model')) return node;
      }
    }
    return null;
  }

  let pickerOpeningLock = false;
  function launchPickerSafely(trigger) {
    if (pickerOpeningLock) return;
    pickerOpeningLock = true;
    setTimeout(() => { pickerOpeningLock = false; }, 350);
    // Defer to next tick so the trigger's pointerup/click completes before <dialog> opens!
    setTimeout(() => openCampaignPicker(trigger), 0);
  }

  // Block native Radix popover on pointerdown/mousedown, then open our Campaign Picker cleanly on click!
  document.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || window.__SHITTIM_PICKER_BYPASS__) return;
    if (!currentState.campaignPicker) return;
    const trigger = findModelTrigger(ev);
    if (!trigger) return;
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
  }, { capture: true, signal: ac.signal });

  document.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0 || window.__SHITTIM_PICKER_BYPASS__) return;
    if (!currentState.campaignPicker) return;
    const trigger = findModelTrigger(ev);
    if (!trigger) return;
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
  }, { capture: true, signal: ac.signal });

  document.addEventListener('click', (ev) => {
    if (window.__SHITTIM_PICKER_BYPASS__) return;
    if (!currentState.campaignPicker) return;
    const trigger = findModelTrigger(ev);
    if (!trigger) return;
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
    launchPickerSafely(trigger);
  }, { capture: true, signal: ac.signal });

  // ==================== PUBLIC API FOR LAZY MODULES ====================
  window.__SHITTIM_API__ = {
    THEMES,
    THEME_KEYS,
    BUILD_VER,
    getState,
    getActiveTheme,
    saveState,
    mediaBaseUrl,
    resolveMediaUrl,
    extractYouTubeId,
    getYouTubeThumbUrl,
    importYouTubeVideo,
    escapeHtml,
    playSfx,
    openStudio,
    attachDialogLightDismiss,
    registerCleanup: (fn) => { if (typeof fn === 'function') cleanupCallbacks.push(fn); }
  };

  window.__SHITTIM_TEARDOWN__ = () => {
    ac.abort();
    stopCanvasLoop();
    while (cleanupCallbacks.length) {
      const fn = cleanupCallbacks.pop();
      try { fn(); } catch (e) {}
    }
    [
      'shittim-core-style', 'shittim-live-bg', 'shittim-boot-host',
      'shittim-picker-host', 'shittim-studio-host', 'shittim-arona-overlay-host',
      'shittim-sidebar-btn', 'shittim-campaign-btn'
    ].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.remove();
    });
    document.querySelectorAll('[data-shittim-btn]').forEach((el) => {
      delete el.dataset.shittimBtn;
    });
  };

  // ==================== BOOTSTRAP ====================
  const oldCampaignBtn = document.getElementById('shittim-campaign-btn');
  if (oldCampaignBtn) oldCampaignBtn.remove();
  applyTheme();
  injectSidebarButton();
  tagSidebarThemeButtons();

  let sbMutTimer = 0;
  const sbObserver = new MutationObserver(() => {
    if (sbMutTimer) return;
    sbMutTimer = setTimeout(() => {
      sbMutTimer = 0;
      tagSidebarThemeButtons();
    }, 120);
  });
  const sbRoot = document.querySelector('.agy-shell') || document.body;
  if (sbRoot) sbObserver.observe(sbRoot, { childList: true, subtree: true });
  cleanupCallbacks.push(() => {
    clearTimeout(sbMutTimer);
    sbObserver.disconnect();
  });

  const domTimer = setInterval(() => {
    injectSidebarButton();
    tagSidebarThemeButtons();
    if (!document.getElementById('shittim-live-bg')) {
      syncBackgroundLayer(getActiveTheme());
    }
  }, 1500);
  cleanupCallbacks.push(() => clearInterval(domTimer));

  // Boot Intro once per session
  if (currentState.bootIntro && !sessionStorage.getItem('shittim_boot_shown_v1')) {
    sessionStorage.setItem('shittim_boot_shown_v1', '1');
    loadLazyModule('boot')
      .then((factory) => {
        if (typeof factory === 'function') factory(window.__SHITTIM_API__);
      })
      .catch(() => {});
  }

  // Mount Right-Side Arona Overlay (automatically syncs & hides when Official Sidecar is open!)
  loadLazyModule('arona-overlay')
    .then((factory) => {
      if (typeof factory === 'function') factory(window.__SHITTIM_API__);
    })
    .catch((err) => console.warn('[shittim] arona-overlay load error:', err));
})();
