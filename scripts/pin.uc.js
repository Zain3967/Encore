// Pin button: keeps the front card open without hovering.
(window.zenNowPlayingModules ||= []).push(["pin", (np) => {
  const ENABLED_PREF = "zen-now-playing-pin-button";
  const PINNED_PREF = "zen-now-playing-pinned";
  const BUTTON = "zen-now-playing-pin-button";
  let observer = null;

  const toolbar = () => document.getElementById("zen-media-controls-toolbar");
  const enabled = () => Services.prefs.getBoolPref(ENABLED_PREF, false);
  const pinned = () => Services.prefs.getBoolPref(PINNED_PREF, false);

  function makeButton() {
    const button = document.createXULElement("toolbarbutton");
    button.className = `${BUTTON} toolbarbutton-1`;
    // the card must not treat this click as its own
    button.addEventListener("click", (event) => event.stopPropagation());
    button.addEventListener("command", (event) => {
      event.stopPropagation();
      Services.prefs.setBoolPref(PINNED_PREF, !pinned());
    });
    return button;
  }

  function update() {
    const bar = toolbar();
    if (!bar) {
      return;
    }
    const on = enabled();
    bar.toggleAttribute(BUTTON, on);
    bar.toggleAttribute("zen-now-playing-pinned", on && pinned());
    for (const box of bar.querySelectorAll(".zen-media-card .zen-media-buttons-hbox")) {
      let button = box.querySelector(`.${BUTTON}`);
      if (!on) {
        button?.remove();
        continue;
      }
      if (!button) {
        button = makeButton();
        box.prepend(button);
      }
      button.setAttribute("tooltiptext", pinned() ? "Unpin player" : "Pin player open");
    }
  }

  function start() {
    const bar = toolbar();
    if (!bar) {
      return;
    }
    observer = new MutationObserver(update);
    observer.observe(bar, { childList: true, subtree: true });
    update();
  }

  function dispose() {
    observer?.disconnect();
    Services.prefs.removeObserver(ENABLED_PREF, update);
    Services.prefs.removeObserver(PINNED_PREF, update);
    const bar = toolbar();
    bar?.removeAttribute(BUTTON);
    bar?.removeAttribute("zen-now-playing-pinned");
    bar?.querySelectorAll(`.${BUTTON}`).forEach((button) => button.remove());
  }

  np.onDispose(dispose);
  Services.prefs.addObserver(ENABLED_PREF, update);
  Services.prefs.addObserver(PINNED_PREF, update);

  start();
}]);
