// Player style settings. Sine doesn't put string or checkbox settings in the
// document, so this copies them onto the media toolbar for the CSS to read.
(() => {
  window.zenNowPlayingStyleDispose?.();

  const STYLE = "zen-now-playing-style";
  const SEEKBAR = "zen-now-playing-material-seekbar";
  const BLUR = "zen-now-playing-blur";
  const FLAGS = ["zen-now-playing-nothing-controls-only", "zen-now-playing-nothing-red-pill"];
    const GLASS = ["zen-now-playing-glass-background", "zen-now-playing-glass-seekbar"];
  const COLORS = "zen-now-playing-material-colors";
  const DIM = "zen-now-playing-dim";
  const PREFS = [STYLE, SEEKBAR, BLUR, COLORS, DIM, ...GLASS, ...FLAGS];
  let waiting = false;

  const toolbar = () => document.getElementById("zen-media-controls-toolbar");
  const read = (name, fallback) => Services.prefs.getStringPref(name, fallback) || fallback;

  function apply() {
    const bar = toolbar();
    if (!bar) {
      return;
    }
    bar.setAttribute("zen-now-playing-style", read(STYLE, "default"));
    bar.setAttribute("zen-now-playing-seekbar", read(SEEKBAR, "wavy"));
    GLASS.forEach((name) => bar.setAttribute(name, read(name, "artwork")));
    bar.setAttribute(COLORS, read(COLORS, "artwork"));
    const dim = parseFloat(read(DIM, ""));
    bar.style.setProperty("--zen-now-playing-dim-amount", `${Number.isFinite(dim) ? Math.min(90, Math.max(0, dim)) : 0}%`);
        for (const name of FLAGS) {
    bar.toggleAttribute(name, Services.prefs.getBoolPref(name, name.endsWith("red-pill")));
    }
    // blank leaves the property unset, so each style uses its own default
    const blur = parseFloat(read(BLUR, ""));
    if (Number.isFinite(blur)) {
      bar.style.setProperty("--zen-now-playing-backdrop-blur", `${Math.min(60, Math.max(0, blur))}px`);
    } else {
      bar.style.removeProperty("--zen-now-playing-backdrop-blur");
    }
  }

  const startup = (subject) => {
    if (subject === window) {
      Services.obs.removeObserver(startup, "browser-delayed-startup-finished");
      waiting = false;
      apply();
    }
  };

  function dispose() {
    for (const name of PREFS) {
      Services.prefs.removeObserver(name, apply);
    }
    if (waiting) {
      Services.obs.removeObserver(startup, "browser-delayed-startup-finished");
    }
    window.removeEventListener("unload", dispose);
    const bar = toolbar();
    bar?.removeAttribute("zen-now-playing-style");
    bar?.removeAttribute("zen-now-playing-seekbar");
    GLASS.forEach((name) => bar?.removeAttribute(name));
    bar?.removeAttribute(COLORS);
    bar?.style.removeProperty("--zen-now-playing-dim-amount");
    FLAGS.forEach((name) => bar?.removeAttribute(name));
    bar?.style.removeProperty("--zen-now-playing-backdrop-blur");
  }

  window.zenNowPlayingStyleDispose = dispose;
  window.addEventListener("unload", dispose);
  for (const name of PREFS) {
    Services.prefs.addObserver(name, apply);
  }
  apply();
  if (!window.gBrowserInit?.delayedStartupFinished) {
    waiting = true;
    Services.obs.addObserver(startup, "browser-delayed-startup-finished");
  }
})();
