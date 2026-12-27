/*
 * Sidebar media player, taken from Zia (https://github.com/z1n-k/zia)
 *
 * MIT License
 *
 * Copyright (c) 2026 z1nk
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
(() => {
  // version 1.0.0 can't clean itself up, so it needs one restart
  if (window.__ziaPlayerLoaded) {
    console.warn("[zia-player] restart Zen to finish updating");
    return;
  }
  window.zenNowPlayingDispose?.();

  const root = document.documentElement;
  const XHTML_NS = "http://www.w3.org/1999/xhtml";
  const noteError = (where, err) => console.warn(`[zia-player] ${where}:`, err);
  // everything this copy adds registers its own undo here
  let disposed = false;
  const disposers = [];
  const onDispose = (fn) => disposers.push(fn);

  function dispose() {
    if (disposed) {
      return;
    }
    disposed = true;
    for (const fn of disposers.reverse()) {
      try {
        fn();
      } catch (err) {
        noteError("dispose", err);
      }
    }
  }
  window.zenNowPlayingDispose = dispose;
  window.addEventListener("unload", dispose);
  onDispose(() => window.removeEventListener("unload", dispose));

  function watchPrefs(names, fn) {
    for (const name of [names].flat()) {
      Services.prefs.addObserver(name, fn);
      onDispose(() => Services.prefs.removeObserver(name, fn));
    }
  }

  function observe(target, fn, options) {
    const observer = new MutationObserver(fn);
    observer.observe(target, options);
    onDispose(() => observer.disconnect());
  }

  // replaces one of Zen's methods and puts it back on dispose
  function patch(target, name, build) {
    const desc = Object.getOwnPropertyDescriptor(target, name);
    const wrapper = build(target[name]);
    Object.defineProperty(target, name, { configurable: true, enumerable: desc?.enumerable ?? true, writable: true, value: wrapper });
    onDispose(() => {
      if (target[name] !== wrapper) {
        return;
      }
      if (desc) {
        Object.defineProperty(target, name, desc);
      } else {
        delete target[name];
      }
    });
  }

  // tab sound bars aren't part of this port
  const repaintSoundTabs = () => {};

  const mediaColorCache = new Map();

  function artUrlOf(card) {
    const artwork = card.querySelector(".zen-media-focus-button[zia-art]")?.getAttribute("zia-art");
    if (artwork) {
      return artwork;
    }
    const favicon = card.querySelector(".zen-media-focus-button[zia-favicon]")?.getAttribute("zia-favicon");
    if (favicon) {
      return favicon;
    }
    const img = card.querySelector(".zen-media-focus-button image, .zen-media-focus-button .toolbarbutton-icon");
    if (!img) {
      return "";
    }
    const src = img.getAttribute("src") || img.src || "";
    if (src) {
      return src;
    }
    const listStyle = getComputedStyle(img).listStyleImage || "";
    const match = listStyle.match(/url\(["']?(.*?)["']?\)/);
    return match ? match[1] : "";
  }

  function boost([r, g, b]) {
    const avg = (r + g + b) / 3;
    const k = 1.6;
    return [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(avg + (v - avg) * k))));
  }

  // the image's pixels at size by size, or null
  function readPixels(url, size) {
    return new Promise((resolve) => {
      if (!url) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElementNS(XHTML_NS, "canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, size, size);
          resolve(ctx.getImageData(0, 0, size, size).data);
        } catch (err) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  async function readArtColors(url) {
    const size = 24;
    const data = await readPixels(url, size);
    if (!data) {
      return null;
    }
    const halves = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (data[i + 3] < 128) {
          continue;
        }
        const h = halves[x < size / 2 ? 0 : 1];
        h[0] += data[i];
        h[1] += data[i + 1];
        h[2] += data[i + 2];
        h[3]++;
      }
    }
    const colors = halves.map((h) => (h[3] ? boost([h[0] / h[3], h[1] / h[3], h[2] / h[3]]) : null));
    if (!colors[0] && !colors[1]) {
      return null;
    }
    const a = colors[0] || colors[1];
    const b = colors[1] || colors[0];
    return [`rgb(${a.join(", ")})`, `rgb(${b.join(", ")})`];
  }

  async function cachedArtColors(url) {
    if (!mediaColorCache.has(url)) {
      mediaColorCache.set(url, await readArtColors(url));
    }
    return mediaColorCache.get(url);
  }

  const ARTWORK_WAIT_MS = 1500;

  async function updateCardGlow(card) {
    if (disposed) {
      return;
    }
    const url = artUrlOf(card);
    if (card.__ziaArtUrl === url) {
      return;
    }
    card.__ziaArtUrl = url;
    const isArtwork = !!card.querySelector(".zen-media-focus-button[zia-art]");
    if (!isArtwork) {
      if (!card.hasAttribute("zia-glow-ready")) {
        card.setAttribute("zia-glow-pending", "true");
      }
      await new Promise((resolve) => setTimeout(resolve, ARTWORK_WAIT_MS));
      if (card.__ziaArtUrl !== url) {
        return;
      }
    }

    const colors = await cachedArtColors(url);
    if (disposed || card.__ziaArtUrl !== url) {
      return;
    }
    if (colors) {
      card.style.setProperty("--zia-media-glow-a", colors[0]);
      card.style.setProperty("--zia-media-glow-b", colors[1]);
    } else {
      card.style.removeProperty("--zia-media-glow-a");
      card.style.removeProperty("--zia-media-glow-b");
    }
    card.removeAttribute("zia-glow-pending");
    card.setAttribute("zia-glow-ready", "true");
    card.__ziaColors = colors;
    paintSoundBars(card, colors);
  }

  const soundBarCache = new Map();

  function lighten(color, amount = 0.35) {
    const m = String(color).match(/\d+(\.\d+)?/g);
    if (!m) {
      return "rgb(255, 255, 255)";
    }
    const [r, g, b] = m.map(Number).map((v) => Math.round(v + (255 - v) * amount));
    return `rgb(${r}, ${g}, ${b})`;
  }

  let soundBarToken = 0;
  // four bars, shrinking to dots when muted
  const BAR_X = [1.6, 5.2, 8.8, 12.4];
  const BAR_W = 2;
  const BAR_REST = [
    [4.5, 7],
    [2.5, 11],
    [3.5, 9],
    [5.25, 5.5],
  ];

  // still under reduced motion, unless the "always move" option is on
  const SOUND_BARS_ALWAYS_PREF = "zen-now-playing-soundbars-always-move";
  const soundBarsAlwaysMove = () => Services.prefs.getBoolPref(SOUND_BARS_ALWAYS_PREF, false);

  // dark in light mode: white bars went missing on the white selected tab
  const plainBarInk = () => (root.hasAttribute("zia-light") ? "rgb(28, 28, 32)" : "rgb(255, 255, 255)");
  function soundBarImages(colors) {
    const always = soundBarsAlwaysMove();
    const ink = plainBarInk();
    const key = `${colors ? colors.join("|") : ink}|${always}`;
    let images = soundBarCache.get(key);
    if (images) {
      return images;
    }
    const a = colors ? lighten(colors[0]) : ink;
    const b = colors ? lighten(colors[1]) : ink;
    const gradient = `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="1.6" y1="0" x2="14.4" y2="0"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>`;
    const image = (style, bars) =>
      `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${gradient}${style}<g fill="url(#g)">${bars}</g></svg>`)}`;
    const resting = BAR_X.map((x, i) => `<rect x="${x}" y="${BAR_REST[i][0]}" width="${BAR_W}" height="${BAR_REST[i][1]}" rx="1"/>`).join("");
    const wave = image(
      `<style>rect{transform-box:fill-box;transform-origin:center;animation:grow .26s cubic-bezier(.2,.9,.3,1) both,z .6s .26s ease-in-out infinite alternate}` +
        [0.55, 0.68, 0.5, 0.74].map((d, i) => `.b${i}{animation-duration:.26s,${d}s;animation-delay:0s,${(0.26 + i * 0.05).toFixed(2)}s}`).join("") +
        `@keyframes grow{from{height:2px;y:7px}to{height:11px;y:2.5px}}` +
        `@keyframes z{from{transform:scaleY(.22)}to{transform:scaleY(1)}}` +
        (always ? "" : `@media (prefers-reduced-motion:reduce){rect{animation:none;transform:scaleY(.6)}}`) +
        `</style>`,
      BAR_X.map((x, i) => `<rect class="b${i}" x="${x}" y="2.5" width="${BAR_W}" height="11" rx="1"/>`).join("")
    );
    const dots = image(
      `<style>rect{animation:shrink .28s cubic-bezier(.4,0,.2,1) forwards}@keyframes shrink{to{height:${BAR_W}px;y:${8 - BAR_W / 2}px}}` +
        (always ? "" : `@media (prefers-reduced-motion:reduce){rect{animation-duration:1ms}}`) +
        `</style>`,
      resting
    );
    images = { waveData: wave, dotsData: dots, stillData: image("", resting) };
    soundBarCache.set(key, images);
    return images;
  }

  function freshSoundBars(colors) {
    const images = soundBarImages(colors);
    const n = ++soundBarToken;
    return {
      wave: `url("${images.waveData}#${n}")`,
      dots: `url("${images.dotsData}#${n}")`,
      still: `url("${images.stillData}")`,
    };
  }

  function applyCardSoundBars(element) {
    const fresh = freshSoundBars(element.__ziaColors ?? null);
    element.style.setProperty("--zia-sound-wave", fresh.wave);
    element.style.setProperty("--zia-sound-still", fresh.still);
    element.style.setProperty("--zia-sound-muted", fresh.dots);
  }

  function watchCardSoundState(element) {
    if (element.__ziaSoundWatch) {
      return;
    }
    element.__ziaSoundWatch = true;
    let last = "";
    observe(element, () => {
      const state = `${element.classList.contains("playing")}|${element.hasAttribute("muted")}`;
      if (state !== last) {
        last = state;
        applyCardSoundBars(element);
      }
    }, { attributes: true, attributeFilter: ["class", "muted"] });
  }

  const soundBarCards = new Set();

  function paintSoundBars(card, colors) {
    soundBarCards.add(card);
    card.__ziaColors = colors;
    applyCardSoundBars(card);
    watchCardSoundState(card);
    repaintSoundTabs();
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  let ringCount = 0;

  function ensureRing(button) {
    if (!button || button.querySelector(":scope > .zia-ring")) {
      return;
    }
    const id = `zia-ring-gradient-${++ringCount}`;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "zia-ring");
    svg.setAttribute("viewBox", "0 0 46 46");
    svg.setAttribute("aria-hidden", "true");

    const make = (tag, attrs, parent) => {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [name, value] of Object.entries(attrs)) {
        el.setAttribute(name, value);
      }
      parent.appendChild(el);
      return el;
    };
    const gradient = make("linearGradient", { id, x1: "0", y1: "0", x2: "1", y2: "1" }, make("defs", {}, svg));
    make("stop", { offset: "0", style: "stop-color: var(--zia-media-glow-a)" }, gradient);
    make("stop", { offset: "1", style: "stop-color: var(--zia-media-glow-b)" }, gradient);
    // starts top middle and runs clockwise, as progress reads; round where this
    // Firefox can't draw a squircle (as the artwork is then)
    const squircle = typeof CSS === "undefined" || CSS.supports("corner-shape", "round");
    const shape = { d: squircle ? "M23.00 1.00 L30.50 1.00 L35.98 1.09 L38.33 1.38 L40.08 1.85 L41.47 2.53 L42.59 3.41 L43.47 4.53 L44.15 5.92 L44.62 7.67 L44.91 10.02 L45.00 15.50 L45.00 30.50 L44.91 35.98 L44.62 38.33 L44.15 40.08 L43.47 41.47 L42.59 42.59 L41.47 43.47 L40.08 44.15 L38.33 44.62 L35.98 44.91 L30.50 45.00 L15.50 45.00 L10.02 44.91 L7.67 44.62 L5.92 44.15 L4.53 43.47 L3.41 42.59 L2.53 41.47 L1.85 40.08 L1.38 38.33 L1.09 35.98 L1.00 30.50 L1.00 15.50 L1.09 10.02 L1.38 7.67 L1.85 5.92 L2.53 4.53 L3.41 3.41 L4.53 2.53 L5.92 1.85 L7.67 1.38 L10.02 1.09 L15.50 1.00 L23.00 1.00 Z" : "M23 1 L35 1 A10 10 0 0 1 45 11 L45 35 A10 10 0 0 1 35 45 L11 45 A10 10 0 0 1 1 35 L1 11 A10 10 0 0 1 11 1 Z", fill: "none", "stroke-width": "2", pathLength: "100" };
    make("path", { ...shape, class: "zia-ring-track" }, svg);
    make("path", {
      ...shape,
      class: "zia-ring-fill",
      stroke: `url(#${id})`,
      "stroke-linecap": "round",
      "stroke-dasharray": "0 100",
      "stroke-opacity": "0",
    }, svg);
    button.appendChild(svg);
  }

  const faviconTints = new Map();

  function tintFromColors(colors) {
    const m = String(colors?.[0] || "").match(/\d+(\.\d+)?/g);
    if (!m) {
      return "rgb(44, 44, 46)";
    }
    const [r, g, b] = m.map(Number).map((v) => Math.round(v * 0.32 + 26));
    return `rgb(${r}, ${g}, ${b})`;
  }

  async function showFaviconTile(card, button, art) {
    if (art) {
      button.removeAttribute("zia-favicon");
      button.removeAttribute("zia-initial");
      return;
    }
    const tab = card.browser && gBrowser.getTabForBrowser(card.browser);
    let icon =
      tab?.getAttribute("image") ||
      (tab && gBrowser.getIcon?.(tab)) ||
      card.browser?.mIconURL ||
      (card.browser?.currentURI?.spec ? `page-icon:${card.browser.currentURI.spec}` : "");
    if (/defaultFavicon|globe/i.test(icon)) {
      icon = "";
    }
    if (!icon) {
      let host = "";
      try {
        host = card.browser?.currentURI?.displayHost?.replace(/^www\./, "") || "";
      } catch (err) {
        host = "";
      }
      button.setAttribute("zia-favicon", "");
      button.setAttribute("zia-initial", (host[0] || "♪").toUpperCase());
      button.style.removeProperty("--zia-media-favicon");
      button.style.setProperty("--zia-favicon-tint", "rgb(52, 52, 56)");
      return;
    }
    button.removeAttribute("zia-initial");
    button.setAttribute("zia-favicon", icon);
    button.style.setProperty("--zia-media-favicon", `url("${icon.replace(/"/g, "%22")}")`);
    let tint = faviconTints.get(icon);
    if (!tint) {
      tint = tintFromColors(await cachedArtColors(icon));
      faviconTints.set(icon, tint);
    }
    if (!disposed && button.getAttribute("zia-favicon") === icon) {
      button.style.setProperty("--zia-favicon-tint", tint);
    }
  }

  const FLIP_OUT_MS = 200;
  const FLIP_IN_MS = 380;

  function flipArtwork(button, swap) {
    const icon = button.querySelector(":scope > .toolbarbutton-icon") || button.querySelector("image");
    if (!icon || typeof icon.animate !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      swap();
      return;
    }
    // one animation that holds nothing, the picture swapped halfway by a timer: the old
    // two-part flip waited on the first half's finished promise, which Firefox can leave
    // unresolved (seen in a real Zen on Twitch), leaving the picture edge-on, an empty card
    button.__ziaFlip?.cancel();
    clearTimeout(button.__ziaFlipSwap);
    const half = FLIP_OUT_MS / (FLIP_OUT_MS + FLIP_IN_MS);
    button.__ziaFlip = icon.animate(
      [
        { offset: 0, transform: "perspective(240px) rotateY(0deg)", easing: "cubic-bezier(0.55, 0, 1, 0.45)" },
        { offset: half, transform: "perspective(240px) rotateY(90deg)" },
        { offset: half, transform: "perspective(240px) rotateY(-90deg)", easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" },
        { offset: half + 0.75 * (1 - half), transform: "perspective(240px) rotateY(8deg)", easing: "ease-in-out" },
        { offset: 1, transform: "perspective(240px) rotateY(0deg)" },
      ],
      { duration: FLIP_OUT_MS + FLIP_IN_MS }
    );
    button.__ziaFlipSwap = setTimeout(swap, FLIP_OUT_MS);
  }

  function setRing(card, fraction) {
    const fill = card.focusButton?.querySelector(".zia-ring-fill");
    if (!fill) {
      return;
    }
    const pct = Math.max(0, Math.min(1, fraction || 0)) * 100;
    fill.style.strokeDasharray = pct > 0.2 ? `${pct.toFixed(2)} 100` : "0 100";
    fill.style.strokeOpacity = pct > 0.2 ? "1" : "0";
  }

  function showTimeLeft(card) {
    const durationEl = card.durationEl;
    const bar = card.progressBar;
    if (!bar || !card.duration || card.duration >= 900_000) {
      setRing(card, 0);
      return;
    }
    const fraction = Number(bar.value) / 100;
    setRing(card, fraction);
    card.element.style.setProperty("--zen-now-playing-progress", `${fraction * 100}%`);
    if (durationEl) {
      // Nothing shows "/total", One UI shows the total, the others the time left
      const style = Services.prefs.getStringPref("zen-now-playing-style", "default");
      const total = card.formatSecondsToTime(card.duration);
      const left = card.formatSecondsToTime(Math.max(0, card.duration * (1 - fraction)));
      durationEl.textContent = style === "nothing" ? `/${total}` : style === "oneui" || style === "glass" ? total : `-${left}`;
    }
  }

  function watchTimeLeft(card) {
    const el = card.currentTimeEl;
    if (!el || el.__ziaTimeLeft) {
      return;
    }
    el.__ziaTimeLeft = true;
    observe(el, () => showTimeLeft(card), {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  const isStandInArtwork = (src) =>
    !src || /^(jar|chrome|resource|moz-src):/i.test(src) || /defaultFavicon|globe/i.test(src);

  function bestArtwork(artwork) {
    if (!Array.isArray(artwork)) {
      return "";
    }
    artwork = artwork.filter((a) => !isStandInArtwork(a?.src));
    if (!artwork.length) {
      return "";
    }
    const area = (a) =>
      Math.max(
        0,
        ...String(a.sizes || "")
          .split(/\s+/)
          .map((size) => size.split("x").reduce((w, h) => (parseInt(w) || 0) * (parseInt(h) || 0)))
      );
    return artwork.sort((x, y) => area(y) - area(x))[0]?.src || "";
  }

  // Zen hides a card while its video is in picture-in-picture, so the card's own
  // picture-in-picture button took the card away; this option keeps it
  const KEEP_WITH_PIP_PREF = "zen-now-playing-keep-with-pip";

  function keepWithPip() {
    try {
      return Services.prefs.getBoolPref(KEEP_WITH_PIP_PREF, true);
    } catch (err) {
      return true;
    }
  }

  function keepCardsWithPip() {
    const front = window.gZenMediaController?.frontCard;
    const proto = front && Object.getPrototypeOf(front);
    const desc = proto && Object.getOwnPropertyDescriptor(proto, "shouldBeVisible");
    if (!desc?.get) {
      return false;
    }
    const original = desc.get;
    const patched = function () {
      try {
        // (fullscreen is Zen's to decide, as before)
        if (!disposed && keepWithPip() && !this.isSharing && this.controller?.isBeingUsedInPIPModeOrFullscreen && !document.fullscreenElement && !window.fullScreen) {
          return gBrowser.selectedBrowser.browserId !== this.browser.browserId;
        }
      } catch (err) {
        noteError("music and sound bars: keepCardsWithPip", err);
      }
      return original.call(this);
    };
    Object.defineProperty(proto, "shouldBeVisible", { ...desc, get: patched });
    onDispose(() => {
      if (Object.getOwnPropertyDescriptor(proto, "shouldBeVisible")?.get === patched) {
        Object.defineProperty(proto, "shouldBeVisible", desc);
      }
    });

    const refreshCards = () => {
      for (const element of document.querySelectorAll("#zen-media-controls-toolbar .zen-media-card")) {
        try {
          element.__ziaCard?.refreshVisibility?.();
        } catch (err) {
          noteError("music and sound bars: keepCardsWithPip (2)", err);
        }
      }
    };
    watchPrefs(KEEP_WITH_PIP_PREF, refreshCards);
    return true;
  }

  function markLiveStream(card) {
    const element = card.element;
    const browser = card.browser;
    if (!element || !browser) {
      return;
    }
    let host = "";
    try {
      host = browser.currentURI?.host || "";
    } catch (err) {
      host = "";
    }
    // a Kick channel's page is live; its player reports a few seconds at a time,
    // which looped the progress line every three seconds
    if (/^(www\.)?kick\.com$/.test(host)) {
      let path = "";
      try {
        path = browser.currentURI.filePath;
      } catch (err) {
        path = "";
      }
      element.toggleAttribute("zia-live", /^\/[\w-]+\/?$/.test(path));
      return;
    }
    element.removeAttribute("zia-live");
  }

  function useMediaArtwork() {
    const front = window.gZenMediaController?.frontCard;
    const proto = front && Object.getPrototypeOf(front);
    if (!proto || typeof proto.updateIcon !== "function") {
      return false;
    }
    if (typeof proto.updatePosition === "function") {
      patch(proto, "updatePosition", (original) => function (...args) {
        const result = original.apply(this, args);
        if (disposed) {
          return result;
        }
        try {
          const known = this.element.__ziaCard === this;
          this.element.__ziaCard = this;
          watchTimeLeft(this);
          showTimeLeft(this);
          markLiveStream(this);
          // Zen doesn't always redraw the picture when the next video starts
          const track = `${youTubeVideo(this.browser)}|${bestArtwork(this.controller?.getMetadata?.()?.artwork)}`;
          if (this.__zenTrack !== track) {
            this.__zenTrack = track;
            this.updateIcon();
          }
          if (!known) {
            repaintSoundTabs();
          }
        } catch (err) {
          noteError("music and sound bars: useMediaArtwork", err);
        }
        return result;
      });
    }

    // Zen drops a card if setting it up throws, so nothing here may throw: a slip
    // over a Kick stream's picture had left Kick with no card at all
    patch(proto, "updateIcon", (original) => function () {
      original.call(this);
      if (disposed) {
        return;
      }
      try {
        dressCardIcon(this);
      } catch (err) {
        noteError("music and sound bars: updateIcon", err);
      }
      try {
        dropCardEmoji(this);
      } catch (err) {
        noteError("music and sound bars: dropCardEmoji", err);
      }
    });
    try {
      front.updateIcon();
      front.updatePosition?.();
    } catch (err) {
      noteError("music and sound bars: showArt", err);
    }
    return true;
  }

  const YOUTUBE_AVATAR_PREF = "zen-now-playing-youtube-channel-picture";
  const youTubeAvatars = new Map(); // video id -> picture URL
  let avatarRequest = 0;

  function youTubeVideo(browser) {
    try {
      const url = new URL(browser.currentURI.spec);
      if (!/^(www\.|m\.)?youtube\.com$/.test(url.hostname)) {
        return "";
      }
      return url.searchParams.get("v") || url.pathname.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1] || "";
    } catch (err) {
      return "";
    }
  }

  // reads the channel picture out of the page; "" if there's none
  function askYouTubeAvatar(browser, video) {
    const mm = browser.messageManager;
    const name = `zen-now-playing-avatar-${++avatarRequest}`;
    // kept apart by page type: YouTube leaves the other page's elements around, hidden
    const watch = "ytd-watch-metadata #owner #avatar img, ytd-video-owner-renderer #avatar img, #owner #avatar img";
    const shorts = "yt-reel-channel-bar-view-model yt-decorated-avatar-view-model img";
    const script = `(() => {
      const isShort = content.location.pathname.startsWith("/shorts/");
      const all = [...content.document.querySelectorAll(isShort ? ${JSON.stringify(shorts)} : ${JSON.stringify(watch)})];
      // the page hasn't caught up with the new video yet
      const shown = content.document.querySelector("ytd-watch-flexy")?.getAttribute("video-id");
      if (!isShort && shown && shown !== ${JSON.stringify(video)}) {
        sendAsyncMessage("${name}", "");
        return;
      }
      // the one on screen, as Shorts keeps neighbouring videos loaded
      const img = all.find((i) => {
        const r = i.getBoundingClientRect();
        return r.width && r.bottom > 0 && r.top < content.innerHeight;
      }) || all[0];
      sendAsyncMessage("${name}", img ? img.currentSrc || img.src : "");
    })()`;
    return new Promise((resolve) => {
      const done = (src) => {
        clearTimeout(timer);
        mm.removeMessageListener(name, got);
        // ask for a sharper size than the page uses
        resolve(/^https:\/\//.test(src) ? src.replace(/=s\d+(?=-)/, "=s176") : "");
      };
      const got = (message) => done(message.data);
      const timer = setTimeout(() => done(""), 2000);
      mm.addMessageListener(name, got);
      mm.loadFrameScript("data:," + encodeURIComponent(script), false);
    });
  }

  // Right after a video change YouTube still shows the last channel for a while, so
  // the picture is checked again for about 45 seconds and replaced whenever it differs
  async function loadYouTubeAvatar(card, video) {
    try {
      for (const wait of [0, 700, 1500, 3000, 6000, 12000, 24000]) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        if (disposed || youTubeVideo(card.browser) !== video) {
          break;
        }
        const pic = await askYouTubeAvatar(card.browser, video);
        if (!disposed && pic && youTubeVideo(card.browser) === video && pic !== youTubeAvatars.get(video)) {
          youTubeAvatars.set(video, pic);
          card.updateIcon();
        }
      }
    } catch (err) {
      noteError("channel picture", err);
    }
    // nothing found: forget it, so a later update tries again
    if (!youTubeAvatars.get(video)) {
      youTubeAvatars.delete(video);
    }
  }

  // the cached picture, or "" (thumbnail stays) while it's being fetched
  function youTubeAvatar(card) {
    if (!Services.prefs.getBoolPref(YOUTUBE_AVATAR_PREF, false)) {
      return "";
    }
    const video = youTubeVideo(card.browser);
    if (!video) {
      return "";
    }
    // checked again each time the card moves to a video, cached or not
    if (card.__zenAvatarVideo !== video) {
      card.__zenAvatarVideo = video;
      if (!youTubeAvatars.has(video)) {
        youTubeAvatars.set(video, "");
      }
      loadYouTubeAvatar(card, video);
    }
    return youTubeAvatars.get(video) || "";
  }

  function refreshYouTubeAvatars() {
    for (const element of document.querySelectorAll("#zen-media-controls-toolbar .zen-media-card")) {
      try {
        element.__ziaCard?.updateIcon();
      } catch (err) {
        noteError("channel picture", err);
      }
    }
  }
  
  function dressCardIcon(card) {
    if (card.element && card.element.__ziaCard !== card) {
      card.element.__ziaCard = card;
      repaintSoundTabs();
    }
    const button = card.focusButton;
    let art = "";
    try {
      art = bestArtwork(card.controller?.getMetadata?.()?.artwork);
    } catch (err) {
      noteError("music and sound bars: useMediaArtwork (2)", err);
    }
    if (!button) {
      return;
    }
    const thumbnail = art;
    art = youTubeAvatar(card) || art;
    // background for the other styles: the thumbnail, even when the channel picture is on
    const cover = thumbnail || art;
    if (cover) {
      card.element.style.setProperty("--zen-now-playing-cover", `url("${cover.replace(/"/g, "%22")}")`);
    } else {
      card.element.style.removeProperty("--zen-now-playing-cover");
    }
    const siteIcon = card.browser && gBrowser.getTabForBrowser(card.browser)?.getAttribute("image");
    if (siteIcon) {
      card.element.style.setProperty("--zen-now-playing-site", `url("${siteIcon.replace(/"/g, "%22")}")`);
    } else {
      card.element.style.removeProperty("--zen-now-playing-site");
    }
    ensureRing(button);
    if (art) {
      const previous = button.getAttribute("zia-art");
      button.setAttribute("zia-art", art);
      const showArt = () => button.style.setProperty("--zia-media-art", `url("${art.replace(/"/g, "%22")}")`);
      if (previous && previous !== art) {
        flipArtwork(button, showArt);
      } else {
        showArt();
      }
    } else {
      button.removeAttribute("zia-art");
      button.style.removeProperty("--zia-media-art");
    }
    showFaviconTile(card, button, art);
  }

  // Titles and artist names lose their emoji (a stream's 🔴, say), on by default. Zen
  // writes them just before it asks for the icon, so they're tidied there, before it
  // measures them for scrolling; the full text is kept to put back when this is off.
  const HIDE_EMOJI_PREF = "zen-now-playing-hide-emoji";
  const EMOJI =
    /(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)\p{Emoji_Modifier}?[\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)/gu;

  function withoutEmoji(text) {
    const bare = text.replace(EMOJI, " ").replace(/\s{2,}/g, " ").trim();
    return bare || text;
  }

  function dropCardEmoji(card) {
    let hide = true;
    try {
      hide = Services.prefs.getBoolPref(HIDE_EMOJI_PREF, true);
    } catch (err) {
      hide = true;
    }
    for (const label of [card.titleEl, card.artistEl]) {
      if (!label) {
        continue;
      }
      const text = label.textContent;
      const full = label.__ziaShown === text ? label.__ziaFull : text;
      const shown = hide ? withoutEmoji(full) : full;
      label.__ziaFull = full;
      label.__ziaShown = shown;
      if (text !== shown) {
        label.textContent = shown;
      }
    }
  }

  function redropCardEmoji() {
    for (const element of document.querySelectorAll("#zen-media-controls-toolbar .zen-media-card")) {
      const card = element.__ziaCard;
      if (!card) {
        continue;
      }
      try {
        dropCardEmoji(card);
        card.updateLabelOverflows?.();
      } catch (err) {
        noteError("music and sound bars: redropCardEmoji", err);
      }
    }
  }

  function watchMediaGlow() {
    const toolbar = document.getElementById("zen-media-controls-toolbar");
    if (!toolbar) {
      return;
    }
    let frame = null;
    let artworkReady = false;
    let keptWithPip = false;
    const refresh = () => {
      frame = null;
      if (!artworkReady) {
        artworkReady = useMediaArtwork();
      }
      if (!keptWithPip) {
        keptWithPip = keepCardsWithPip();
      }
      for (const card of toolbar.querySelectorAll(".zen-media-card")) {
        updateCardGlow(card);
      }
    };
    // registered first so it runs last, after the observers and patches are gone
    onDispose(() => cleanCards(toolbar));
    observe(toolbar, () => {
      if (!frame) {
        frame = requestAnimationFrame(refresh);
      }
    }, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["src", "style", "image", "hidden", "zia-art", "zia-favicon"],
    });
    onDispose(() => cancelAnimationFrame(frame));
    refresh();
    watchPrefs(HIDE_EMOJI_PREF, redropCardEmoji);
    watchPrefs(YOUTUBE_AVATAR_PREF, refreshYouTubeAvatars);
        watchPrefs("zen-now-playing-style", () => {
      for (const element of toolbar.querySelectorAll(".zen-media-card")) {
        if (element.__ziaCard) {
          showTimeLeft(element.__ziaCard);
        }
      }
    });
    watchPrefs(SOUND_BARS_ALWAYS_PREF, () => {
      for (const element of toolbar.querySelectorAll(".zen-media-card")) {
        applyCardSoundBars(element);
      }
    });
  }

  // takes off everything this script put on the cards
  function cleanCards(toolbar) {
    for (const element of toolbar.querySelectorAll(".zen-media-card")) {
      const card = element.__ziaCard;
      for (const label of [card?.titleEl, card?.artistEl]) {
        if (label && label.__ziaShown === label.textContent) {
          label.textContent = label.__ziaFull;
        }
        if (label) {
          delete label.__ziaShown;
          delete label.__ziaFull;
        }
      }
      const button = element.querySelector(".zen-media-focus-button");
      if (button) {
        clearTimeout(button.__ziaFlipSwap);
        button.__ziaFlip?.cancel();
        button.querySelector(":scope > .zia-ring")?.remove();
        for (const name of ["zia-art", "zia-favicon", "zia-initial"]) {
          button.removeAttribute(name);
        }
        for (const name of ["--zia-media-art", "--zia-media-favicon", "--zia-favicon-tint"]) {
          button.style.removeProperty(name);
        }
      }
      for (const name of ["zia-glow-pending", "zia-glow-ready", "zia-live"]) {
        element.removeAttribute(name);
      }
      for (const name of ["glow-a", "glow-b"]) {
        element.style.removeProperty(`--zia-media-${name}`);
      }
      for (const name of ["wave", "still", "muted"]) {
        element.style.removeProperty(`--zia-sound-${name}`);
      }
      element.style.removeProperty("--zen-now-playing-cover");
      element.style.removeProperty("--zen-now-playing-site");
      element.style.removeProperty("--zen-now-playing-progress");
      if (card) {
        delete card.__zenTrack;
        delete card.__zenAvatarVideo;
      }
      delete element.__ziaArtUrl;
      delete element.__ziaColors;
      delete element.__ziaSoundWatch;
      const time = element.querySelector(".zen-media-current-time");
      if (time) {
        delete time.__ziaTimeLeft;
      }
      delete element.__ziaCard;
    }
  }

  // Zen drops a card if asking its media's position fails, and Kick's live player
  // never answers, so since Zen 1.23 Kick had no card. An active controller with
  // no position now answers an endless one (no progress line, as for any live
  // stream), and tabs already playing are offered to Zen again.
  function cardForPositionlessMedia() {
    // on the controller's own type: the one this window knows by name isn't it
    const patchedProtos = new Set();
    const answerPosition = (controller) => {
      const proto = controller && Object.getPrototypeOf(controller);
      if (typeof proto?.getPositionState !== "function" || patchedProtos.has(proto)) {
        return;
      }
      patchedProtos.add(proto);
      patch(proto, "getPositionState", (own) => function () {
        try {
          return own.call(this);
        } catch (err) {
          if (disposed || !this.isActive) {
            throw err;
          }
          // an endless length: Zen hides the progress line and the card reads LIVE
          return { duration: Infinity, playbackRate: 1, position: 0 };
        }
      });
    };

    const manager = window.gZenMediaController;
    if (!manager || typeof manager.activateMediaControls !== "function") {
      return;
    }
    patch(manager, "activateMediaControls", (original) => function (controller, browser) {
      try {
        if (!disposed) {
          answerPosition(controller);
        }
      } catch (err) {
        noteError("music and sound bars: answerPosition", err);
      }
      return original.call(this, controller, browser);
    });

    for (const tab of gBrowser.tabs) {
      if (!tab.hasAttribute("soundplaying")) {
        continue;
      }
      try {
        manager.activateMediaControls(tab.linkedBrowser.browsingContext?.mediaController, tab.linkedBrowser);
      } catch (err) {
        noteError("music and sound bars: cardForPositionlessMedia", err);
      }
    }
  }

  // A card dragged out of the sidebar like a toolbar button broke Zen's player
  // until restart, and nothing on it uses drags, so no drag starts there.
  function keepMediaCardsInPlace() {
    const stopDrag = (event) => {
      if (event.target?.closest?.("#zen-media-controls-toolbar")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("dragstart", stopDrag, true);
    onDispose(() => window.removeEventListener("dragstart", stopDrag, true));
  }

  function start() {
    for (const fn of [watchMediaGlow, cardForPositionlessMedia, keepMediaCardsInPlace]) {
      try {
        fn();
      } catch (err) {
        console.error(`[zia-player] ${fn.name} failed:`, err);
      }
    }
    console.log("[zia-player] loaded");
  }

  if (window.gBrowserInit?.delayedStartupFinished) {
    start();
  } else {
    let waiting = true;
    const startup = (subject) => {
      if (subject === window) {
        Services.obs.removeObserver(startup, "browser-delayed-startup-finished");
        waiting = false;
        start();
      }
    };
    Services.obs.addObserver(startup, "browser-delayed-startup-finished");
    onDispose(() => waiting && Services.obs.removeObserver(startup, "browser-delayed-startup-finished"));
  }
})();
