// Shared setup for every Encore script: waits for Zen, starts each module and
// undoes what it did when it is replaced or the window closes.
// Scripts may load in any order: they queue themselves until this one runs.
(() => {
  const queue = (window.zenNowPlayingModules ||= []);
  window.zenNowPlayingCoreDispose?.();

  const running = new Map(); // name -> dispose
  const hooks = new Map(); // event -> Set of functions
  const modules = new Map(); // name -> init, so a module can be started again
  const STYLE_PREF = "zen-now-playing-style";
  // "Zen default": Zen's own media bar, so only the settings module stays on
  const isNative = () => Services.prefs.getStringPref(STYLE_PREF, "default") === "zen";
  let native = isNative();
  let ready = !!window.gBrowserInit?.delayedStartupFinished;
  let refreshTimer = null;

  const noteError = (where, err) => console.warn(`[encore] ${where}:`, err);

  const shared = {
    noteError,
    get shared() {
      return shared;
    },
    toolbar: () => document.getElementById("zen-media-controls-toolbar"),
    cards: () => document.querySelectorAll("#zen-media-controls-toolbar .zen-media-card"),
    emit(event, ...args) {
      for (const fn of hooks.get(event) || []) {
        try {
          fn(...args);
        } catch (err) {
          noteError(event, err);
        }
      }
    },
  };

  // what one module gets: the shared helpers, plus ones that remember their undo
  function scope(name, disposers) {
    const onDispose = (fn) => disposers.push(fn);
    return Object.assign(Object.create(shared), {
      onDispose,
      on(event, fn) {
        if (!hooks.has(event)) {
          hooks.set(event, new Set());
        }
        hooks.get(event).add(fn);
        onDispose(() => hooks.get(event).delete(fn));
      },
      watchPrefs(names, fn) {
        for (const pref of [names].flat()) {
          Services.prefs.addObserver(pref, fn);
          onDispose(() => Services.prefs.removeObserver(pref, fn));
        }
      },
      observe(target, fn, options) {
        const observer = new MutationObserver(fn);
        observer.observe(target, options);
        onDispose(() => observer.disconnect());
      },
      // replaces one of Zen's methods and puts it back on dispose
      patch(target, method, build) {
        const desc = Object.getOwnPropertyDescriptor(target, method);
        const wrapper = build(target[method]);
        Object.defineProperty(target, method, { configurable: true, enumerable: desc?.enumerable ?? true, writable: true, value: wrapper });
        onDispose(() => {
          if (target[method] !== wrapper) {
            return;
          }
          if (desc) {
            Object.defineProperty(target, method, desc);
          } else {
            delete target[method];
          }
        });
      },
    });
  }

  function stop(name) {
    for (const fn of (running.get(name) || []).reverse()) {
      try {
        fn();
      } catch (err) {
        noteError(`${name}: dispose`, err);
      }
    }
    running.delete(name);
  }

  function run([name, init]) {
    stop(name);
    modules.set(name, init);
    if (native && name !== "settings") {
      return;
    }
    const disposers = [];
    running.set(name, disposers);
    try {
      init(scope(name, disposers));
    } catch (err) {
      noteError(name, err);
    }
    // once the newest modules have their hooks in, the cards are drawn again
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => shared.emit("refresh"), 0);
  }

  // lets Zen draw its own text and picture again once ours are gone
  function redrawZen() {
    const cards = new Set([window.gZenMediaController?.frontCard]);
    for (const element of shared.cards()) {
      cards.add(element.__zenNowPlayingCard);
    }
    for (const card of cards) {
      try {
        card?.updateIcon();
        card?.updatePosition?.();
      } catch (err) {
        noteError("redraw", err);
      }
    }
  }

  function switchNative() {
    if (!ready || native === isNative()) {
      return;
    }
    native = !native;
    if (native) {
      [...running.keys()].reverse().filter((name) => name !== "settings").forEach(stop);
      redrawZen();
    } else {
      [...modules].filter(([name]) => !running.has(name)).forEach(run);
    }
  }

  const entries = queue.splice(0);
  queue.push = (entry) => {
    if (ready) {
      run(entry);
    } else {
      entries.push(entry);
    }
  };

  function start() {
    ready = true;
    native = isNative();
    entries.splice(0).forEach(run);
  }

  const startup = (subject) => {
    if (subject === window) {
      Services.obs.removeObserver(startup, "browser-delayed-startup-finished");
      start();
    }
  };

  function dispose() {
    clearTimeout(refreshTimer);
    [...running.keys()].reverse().forEach(stop);
    Services.prefs.removeObserver(STYLE_PREF, switchNative);
    if (!ready) {
      Services.obs.removeObserver(startup, "browser-delayed-startup-finished");
    }
    window.removeEventListener("unload", dispose);
  }

  window.zenNowPlayingCoreDispose = dispose;
  Services.prefs.addObserver(STYLE_PREF, switchNative);
  window.addEventListener("unload", dispose);

  if (ready) {
    start();
  } else {
    Services.obs.addObserver(startup, "browser-delayed-startup-finished");
  }
})();
