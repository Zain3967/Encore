// Samsung One UI seekbar waves. Draws over the seekbar, as a range input can't hold children.
(() => {
  window.zenNowPlayingWavesDispose?.();

  const NS = "http://www.w3.org/2000/svg";
  const CLASS = "zen-now-playing-waves";
  const HEIGHT = 14;
  const BASE = HEIGHT - 1;
  // back layer, then front layer
  const LAYERS = [
    { opacity: 0.5, delta: 3.5, lift: -6, speed: 3, length: 70, delay: 0 },
    { opacity: 0.85, delta: 2.5, lift: -4, speed: 4.5, length: 55, delay: 1.3 },
  ];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const state = new WeakMap(); // card -> { amp, clock }
  let frame = null;
  let last = 0;
  let mutations = null;
  let resizes = null;
  let waiting = false;

  const toolbar = () => document.getElementById("zen-media-controls-toolbar");

  function path(width, clock, amp, layer) {
    const points = Math.max(40, Math.floor(width / 4));
    const growth = Math.min(1, width / layer.length);
    let d = `M0 ${BASE}`;
    for (let i = 0; i <= points; i++) {
      const p = i / points;
      const envelope = Math.sin(p * Math.PI);
      const phase = p * Math.PI * 2 * (width / layer.length) - (clock - layer.delay) * layer.speed;
      const y = BASE + envelope * amp * growth * (layer.lift + Math.sin(phase) * layer.delta);
      d += `L${(p * width).toFixed(2)} ${y.toFixed(2)}`;
    }
    return `${d}L${width.toFixed(2)} ${HEIGHT}L0 ${HEIGHT}Z`;
  }

  function ensure(box) {
    let svg = box.querySelector(`:scope > .${CLASS}`);
    if (!svg) {
      svg = document.createElementNS(NS, "svg");
      svg.setAttribute("class", CLASS);
      svg.setAttribute("aria-hidden", "true");
      for (const layer of LAYERS) {
        const shape = document.createElementNS(NS, "path");
        shape.setAttribute("fill-opacity", layer.opacity);
        svg.append(shape);
      }
      box.append(svg);
    }
    return svg;
  }

  function draw(now) {
    frame = null;
    const bar = toolbar();
    if (!bar) {
      return;
    }
    const step = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    const on = bar.getAttribute("zen-now-playing-style") === "oneui";
    let again = false;

    for (const card of bar.querySelectorAll(".zen-media-card")) {
      const box = card.querySelector(".zen-media-progress-hbox");
      const range = card.querySelector(".zen-media-progress-bar");
      if (!on || !box || !range) {
        box?.querySelector(`:scope > .${CLASS}`)?.remove();
        continue;
      }
      const svg = ensure(box);
      const s = state.get(card) || { amp: 0, clock: 0 };
      state.set(card, s);

      const playing = card.classList.contains("playing");
      const target = playing ? 1 : 0;
      s.amp += (target - s.amp) * Math.min(1, step * 8);
      if (Math.abs(target - s.amp) < 0.01) {
        s.amp = target;
      }
      if (playing && !reduced.matches) {
        s.clock += step;
      }

      // the played width ends at the middle of the 12px thumb
      const fraction = (Number(range.value) || 0) / 100;
      const width = range.offsetWidth ? 6 + fraction * (range.offsetWidth - 12) : 0;
      if (!width) {
        continue;
      }

      // written only on change: the player script watches style attributes
      const top = range.offsetTop + range.offsetHeight / 2 - 2 - HEIGHT;
      const place = `left:${range.offsetLeft}px;top:${top}px;width:${range.offsetWidth}px`;
      if (svg.getAttribute("style") !== place) {
        svg.setAttribute("style", place);
      }
      LAYERS.forEach((layer, i) => svg.children[i].setAttribute("d", path(width, s.clock, s.amp, layer)));

      again ||= s.amp !== target || (playing && !reduced.matches);
    }

    if (again) {
      frame = requestAnimationFrame(draw);
    } else {
      last = 0;
    }
  }

  const wake = () => {
    frame ??= requestAnimationFrame(draw);
  };

  function start() {
    const bar = toolbar();
    if (!bar) {
      return;
    }
    mutations = new MutationObserver(wake);
    mutations.observe(bar, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden", "zen-now-playing-style"],
    });
    resizes = new ResizeObserver(wake);
    resizes.observe(bar);
    wake();
  }

  const startup = (subject) => {
    if (subject === window) {
      Services.obs.removeObserver(startup, "browser-delayed-startup-finished");
      waiting = false;
      start();
    }
  };

  function dispose() {
    mutations?.disconnect();
    resizes?.disconnect();
    cancelAnimationFrame(frame);
    if (waiting) {
      Services.obs.removeObserver(startup, "browser-delayed-startup-finished");
    }
    window.removeEventListener("unload", dispose);
    toolbar()?.querySelectorAll(`.${CLASS}`).forEach((svg) => svg.remove());
  }

  window.zenNowPlayingWavesDispose = dispose;
  window.addEventListener("unload", dispose);

  if (window.gBrowserInit?.delayedStartupFinished) {
    start();
  } else {
    waiting = true;
    Services.obs.addObserver(startup, "browser-delayed-startup-finished");
  }
})();
