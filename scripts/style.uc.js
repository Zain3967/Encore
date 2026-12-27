// Player style settings. Sine doesn't put string or checkbox settings in the
// document, so this copies them onto the media toolbar for the CSS to read.
(() => {
  window.zenNowPlayingStyleDispose?.();

  const STYLE = "zen-now-playing-style";
  const SEEKBAR = "zen-now-playing-material-seekbar";
  const BLUR = "zen-now-playing-material-blur";
  const ONEUI_BLUR = "zen-now-playing-oneui-blur";
  const PREFS = [STYLE, SEEKBAR, BLUR, ONEUI_BLUR];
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
    bar.setAttribute("zen-now-playing-oneui-blur", read(ONEUI_BLUR, "off"));
    const blur = parseFloat(read(BLUR, "18"));
    bar.style.setProperty("--zen-now-playing-blur", `${Number.isFinite(blur) ? Math.min(60, Math.max(0, blur)) : 18}px`);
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
    bar?.removeAttribute("zen-now-playing-oneui-blur");
    bar?.style.removeProperty("--zen-now-playing-blur");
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
