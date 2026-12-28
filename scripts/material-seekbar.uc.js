// Material 3 Expressive seekbar: wavy played part, bar handle, gap, flat remainder
// and stop dot. CSS can't draw this on a range input, so it's an SVG laid over it.
(() => {
  window.zenNowPlayingM3Dispose?.();

  const NS = "http://www.w3.org/2000/svg";
  const CLASS = "zen-now-playing-m3";
  const HEIGHT = 16;
  const MID = HEIGHT / 2;
  const AMPLITUDE = 3;
  const WAVELENGTH = 28;
  const SPEED = 18; // pixels per second
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const state = new WeakMap(); // card -> { amp, shift }
  let frame = null;
  let last = 0;
  let mutations = null;
  let resizes = null;
  let waiting = false;

  const toolbar = () => document.getElementById("zen-media-controls-toolbar");

  function ensure(box) {
    let svg = box.querySelector(`:scope > .${CLASS}`);
    if (!svg) {
      svg = document.createElementNS(NS, "svg");
      svg.setAttribute("class", CLASS);
      svg.setAttribute("aria-hidden", "true");
      for (const [tag, name] of [["path", "rest"], ["path", "active"], ["rect", "handle"], ["circle", "stop"]]) {
        const shape = document.createElementNS(NS, tag);
        shape.setAttribute("class", name);
        svg.append(shape);
      }
      box.append(svg);
      // hover resizes these without any mutation, so redraw on size changes
      resizes?.observe(box);
      resizes?.observe(box.querySelector(".zen-media-progress-bar"));
    }
    return svg;
  }

  function wave(end, amp, shift) {
    let d = "";
    for (let x = 2; ; x = Math.min(end, x + 2)) {
      const y = MID + amp * Math.sin(((x - shift) / WAVELENGTH) * Math.PI * 2);
      d += `${d ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(2)}`;
      if (x >= end) {
        return d;
      }
    }
  }

  function paint(svg, width, fraction, amp, shift) {
    const [rest, active, handle, stop] = svg.children;
    const at = 2 + fraction * (width - 4); // middle of the 4px thumb
    active.setAttribute("d", at - 8 > 2 ? wave(at - 8, amp, shift) : "");
    rest.setAttribute("d", at + 8 < width - 2 ? `M${(at + 8).toFixed(1)} ${MID}H${width - 2}` : "");
    for (const [name, value] of Object.entries({ x: (at - 2).toFixed(1), y: 1, width: 4, height: HEIGHT - 2, rx: 2 })) {
      handle.setAttribute(name, value);
    }
    stop.setAttribute("cx", width - 2);
    stop.setAttribute("cy", MID);
    stop.setAttribute("r", at + 8 < width - 2 ? 2 : 0);
  }

  function draw(now) {
    frame = null;
    const bar = toolbar();
    if (!bar) {
      return;
    }
    const step = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    const on = bar.getAttribute("zen-now-playing-style") === "material";
    const wavy = bar.getAttribute("zen-now-playing-seekbar") !== "straight";
    let again = false;

    for (const card of bar.querySelectorAll(".zen-media-card")) {
      const box = card.querySelector(".zen-media-progress-hbox");
      const range = card.querySelector(".zen-media-progress-bar");
      const width = range?.offsetWidth || 0;
      if (!on || !box || !width) {
        box?.querySelector(`:scope > .${CLASS}`)?.remove();
        continue;
      }
      const svg = ensure(box);
      const s = state.get(card) || { amp: 0, shift: 0 };
      state.set(card, s);

      const playing = card.classList.contains("playing");
      const target = playing && wavy ? AMPLITUDE : 0;
      s.amp += (target - s.amp) * Math.min(1, step * 8);
      if (Math.abs(target - s.amp) < 0.05) {
        s.amp = target;
      }
      const moving = playing && wavy && !reduced.matches;
      if (moving) {
        s.shift = (s.shift + step * SPEED) % WAVELENGTH;
      }

      // written only on change: the player script watches style attributes
      const top = range.offsetTop + (range.offsetHeight - HEIGHT) / 2;
      const place = `left:${range.offsetLeft}px;top:${top}px;width:${width}px;height:${HEIGHT}px`;
      if (svg.getAttribute("style") !== place) {
        svg.setAttribute("style", place);
      }
      paint(svg, width, (Number(range.value) || 0) / 100, s.amp, s.shift);
      again ||= moving || s.amp !== target;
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
      attributeFilter: ["class", "style", "hidden", "zen-now-playing-style", "zen-now-playing-seekbar"],
    });
    resizes = new ResizeObserver(wake);
    resizes.observe(bar);
    bar.addEventListener("input", wake, true);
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
    toolbar()?.removeEventListener("input", wake, true);
    toolbar()?.querySelectorAll(`.${CLASS}`).forEach((svg) => svg.remove());
  }

  window.zenNowPlayingM3Dispose = dispose;
  window.addEventListener("unload", dispose);

  if (window.gBrowserInit?.delayedStartupFinished) {
    start();
  } else {
    waiting = true;
    Services.obs.addObserver(startup, "browser-delayed-startup-finished");
  }
})();
