// Copies the settings the CSS needs onto the media toolbar.
(window.zenNowPlayingModules ||= []).push(["settings", (np) => {
  const STYLE = "zen-now-playing-style";
  const SEEKBAR = "zen-now-playing-material-seekbar";
  const BLUR = "zen-now-playing-blur";
  const FLAGS = ["zen-now-playing-nothing-controls-only", "zen-now-playing-nothing-red-pill", "zen-now-playing-glass-floating-art", "zen-now-playing-glass-hide-seekbar", "zen-now-playing-pin-on-hover"];
  const GLASS = ["zen-now-playing-glass-background", "zen-now-playing-glass-seekbar"];
  const COLORS = "zen-now-playing-material-colors";
  const DIM = "zen-now-playing-dim";
  const PREFS = [STYLE, SEEKBAR, BLUR, COLORS, DIM, ...GLASS, ...FLAGS];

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

  function dispose() {
    for (const name of PREFS) {
      Services.prefs.removeObserver(name, apply);
    }
    const bar = toolbar();
    bar?.removeAttribute("zen-now-playing-style");
    bar?.removeAttribute("zen-now-playing-seekbar");
    GLASS.forEach((name) => bar?.removeAttribute(name));
    bar?.removeAttribute(COLORS);
    bar?.style.removeProperty("--zen-now-playing-dim-amount");
    FLAGS.forEach((name) => bar?.removeAttribute(name));
    bar?.style.removeProperty("--zen-now-playing-backdrop-blur");
  }

  np.onDispose(dispose);
  for (const name of PREFS) {
    Services.prefs.addObserver(name, apply);
  }
  apply();
}]);
