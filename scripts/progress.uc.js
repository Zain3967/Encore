// Time text, progress value and the ring around the artwork.
(window.zenNowPlayingModules ||= []).push(["progress", (np) => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  let ringCount = 0;

  function ensureRing(button) {
    if (!button || button.querySelector(":scope > .zen-now-playing-ring")) {
      return;
    }
    const id = `zen-now-playing-ring-gradient-${++ringCount}`;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "zen-now-playing-ring");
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
    make("stop", { offset: "0", style: "stop-color: var(--zen-now-playing-media-glow-a)" }, gradient);
    make("stop", { offset: "1", style: "stop-color: var(--zen-now-playing-media-glow-b)" }, gradient);
    // starts top middle and runs clockwise, as progress reads; round where this
    // Firefox can't draw a squircle (as the artwork is then)
    const squircle = typeof CSS === "undefined" || CSS.supports("corner-shape", "round");
    const shape = { d: squircle ? "M23.00 1.00 L30.50 1.00 L35.98 1.09 L38.33 1.38 L40.08 1.85 L41.47 2.53 L42.59 3.41 L43.47 4.53 L44.15 5.92 L44.62 7.67 L44.91 10.02 L45.00 15.50 L45.00 30.50 L44.91 35.98 L44.62 38.33 L44.15 40.08 L43.47 41.47 L42.59 42.59 L41.47 43.47 L40.08 44.15 L38.33 44.62 L35.98 44.91 L30.50 45.00 L15.50 45.00 L10.02 44.91 L7.67 44.62 L5.92 44.15 L4.53 43.47 L3.41 42.59 L2.53 41.47 L1.85 40.08 L1.38 38.33 L1.09 35.98 L1.00 30.50 L1.00 15.50 L1.09 10.02 L1.38 7.67 L1.85 5.92 L2.53 4.53 L3.41 3.41 L4.53 2.53 L5.92 1.85 L7.67 1.38 L10.02 1.09 L15.50 1.00 L23.00 1.00 Z" : "M23 1 L35 1 A10 10 0 0 1 45 11 L45 35 A10 10 0 0 1 35 45 L11 45 A10 10 0 0 1 1 35 L1 11 A10 10 0 0 1 11 1 Z", fill: "none", "stroke-width": "2", pathLength: "100" };
    make("path", { ...shape, class: "zen-now-playing-ring-track" }, svg);
    make("path", {
      ...shape,
      class: "zen-now-playing-ring-fill",
      stroke: `url(#${id})`,
      "stroke-linecap": "round",
      "stroke-dasharray": "0 100",
      "stroke-opacity": "0",
    }, svg);
    button.appendChild(svg);
  }

  function setRing(card, fraction) {
    const fill = card.focusButton?.querySelector(".zen-now-playing-ring-fill");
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
      // each style picks its own: left (the default), total or slash-total
      const format = getComputedStyle(card.element).getPropertyValue("--zen-now-playing-duration-format").trim();
      const total = card.formatSecondsToTime(card.duration);
      const left = card.formatSecondsToTime(Math.max(0, card.duration * (1 - fraction)));
      durationEl.textContent = format === "slash-total" ? `/${total}` : format === "total" ? total : `-${left}`;
    }
  }

  function watchTimeLeft(card) {
    const el = card.currentTimeEl;
    if (!el || el.__zenNowPlayingTimeLeft) {
      return;
    }
    el.__zenNowPlayingTimeLeft = true;
    np.observe(el, () => showTimeLeft(card), {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  function update(card) {
    ensureRing(card.focusButton);
    watchTimeLeft(card);
    showTimeLeft(card);
  }

  np.on("position", update);
  np.on("icon", (card) => ensureRing(card.focusButton));
  const toolbar = np.toolbar();
  if (toolbar) {
    np.observe(toolbar, () => {
      for (const element of np.cards()) {
        if (element.__zenNowPlayingCard) {
          showTimeLeft(element.__zenNowPlayingCard);
        }
      }
    }, { attributes: true, attributeFilter: ["zen-now-playing-style"] });
  }
  np.onDispose(() => {
    for (const element of np.cards()) {
      element.querySelector(".zen-now-playing-ring")?.remove();
      element.style.removeProperty("--zen-now-playing-progress");
      const time = element.querySelector(".zen-media-current-time");
      if (time) {
        delete time.__zenNowPlayingTimeLeft;
      }
    }
  });
}]);
