// Hooks into Zen's media cards: picture-in-picture, live streams, dragging.
(window.zenNowPlayingModules ||= []).push(["cards", (np) => {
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
        if (keepWithPip() && !this.isSharing && this.controller?.isBeingUsedInPIPModeOrFullscreen && !document.fullscreenElement && !window.fullScreen) {
          return gBrowser.selectedBrowser.browserId !== this.browser.browserId;
        }
      } catch (err) {
        np.noteError("music and sound bars: keepCardsWithPip", err);
      }
      return original.call(this);
    };
    Object.defineProperty(proto, "shouldBeVisible", { ...desc, get: patched });
    np.onDispose(() => {
      if (Object.getOwnPropertyDescriptor(proto, "shouldBeVisible")?.get === patched) {
        Object.defineProperty(proto, "shouldBeVisible", desc);
      }
    });

    const refreshCards = () => {
      for (const element of document.querySelectorAll("#zen-media-controls-toolbar .zen-media-card")) {
        try {
          element.__zenNowPlayingCard?.refreshVisibility?.();
        } catch (err) {
          np.noteError("music and sound bars: keepCardsWithPip (2)", err);
        }
      }
    };
    np.watchPrefs(KEEP_WITH_PIP_PREF, refreshCards);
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
      element.toggleAttribute("zen-now-playing-live", /^\/[\w-]+\/?$/.test(path));
      return;
    }
    element.removeAttribute("zen-now-playing-live");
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
      np.patch(proto, "getPositionState", (own) => function () {
        try {
          return own.call(this);
        } catch (err) {
          if (!this.isActive) {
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
    np.patch(manager, "activateMediaControls", (original) => function (controller, browser) {
      try {
        answerPosition(controller);
      } catch (err) {
        np.noteError("music and sound bars: answerPosition", err);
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
        np.noteError("music and sound bars: cardForPositionlessMedia", err);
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
    np.onDispose(() => window.removeEventListener("dragstart", stopDrag, true));
  }

  // tells the other modules when Zen redraws a card's picture or position
  function hookCards() {
    const front = window.gZenMediaController?.frontCard;
    const proto = front && Object.getPrototypeOf(front);
    if (!proto || typeof proto.updateIcon !== "function") {
      return false;
    }
    if (typeof proto.updatePosition === "function") {
      np.patch(proto, "updatePosition", (original) => function (...args) {
        const result = original.apply(this, args);
        this.element.__zenNowPlayingCard = this;
        np.emit("position", this);
        return result;
      });
    }
    // Zen drops a card if setting it up throws; emit() never throws
    np.patch(proto, "updateIcon", (original) => function () {
      original.call(this);
      this.element.__zenNowPlayingCard = this;
      np.emit("icon", this);
    });
    return true;
  }

  function redraw() {
    for (const element of np.cards()) {
      try {
        element.__zenNowPlayingCard?.updateIcon();
        element.__zenNowPlayingCard?.updatePosition?.();
      } catch (err) {
        np.noteError("redraw", err);
      }
    }
    const front = window.gZenMediaController?.frontCard;
    try {
      front?.updateIcon();
      front?.updatePosition?.();
    } catch (err) {
      np.noteError("redraw front card", err);
    }
  }

  const toolbar = np.toolbar();
  if (!toolbar) {
    return;
  }
  let hooked = false;
  let keptWithPip = false;
  const attach = () => {
    keptWithPip ||= keepCardsWithPip();
    if (!hooked && (hooked = hookCards())) {
      redraw();
    }
  };
  // registered first so it runs last, after the patches are gone
  np.onDispose(() => {
    for (const element of np.cards()) {
      element.removeAttribute("zen-now-playing-live");
    }
  });
  np.on("position", markLiveStream);
  np.on("refresh", redraw);
  np.observe(toolbar, attach, { subtree: true, childList: true });
  attach();
  cardForPositionlessMedia();
  keepMediaCardsInPlace();
}]);
