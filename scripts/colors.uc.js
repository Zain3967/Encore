// Reads two colors from each card's artwork.
(window.zenNowPlayingModules ||= []).push(["colors", (np) => {
  const XHTML_NS = "http://www.w3.org/1999/xhtml";
  let disposed = false;
  const mediaColorCache = new Map();

  function artUrlOf(card) {
    const artwork = card.querySelector(".zen-media-focus-button[zen-now-playing-art]")?.getAttribute("zen-now-playing-art");
    if (artwork) {
      return artwork;
    }
    const favicon = card.querySelector(".zen-media-focus-button[zen-now-playing-favicon]")?.getAttribute("zen-now-playing-favicon");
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
    if (card.__zenNowPlayingArtUrl === url) {
      return;
    }
    card.__zenNowPlayingArtUrl = url;
    const isArtwork = !!card.querySelector(".zen-media-focus-button[zen-now-playing-art]");
    if (!isArtwork) {
      if (!card.hasAttribute("zen-now-playing-glow-ready")) {
        card.setAttribute("zen-now-playing-glow-pending", "true");
      }
      await new Promise((resolve) => setTimeout(resolve, ARTWORK_WAIT_MS));
      if (card.__zenNowPlayingArtUrl !== url) {
        return;
      }
    }

    const colors = await cachedArtColors(url);
    if (disposed || card.__zenNowPlayingArtUrl !== url) {
      return;
    }
    if (colors) {
      card.style.setProperty("--zen-now-playing-media-glow-a", colors[0]);
      card.style.setProperty("--zen-now-playing-media-glow-b", colors[1]);
    } else {
      card.style.removeProperty("--zen-now-playing-media-glow-a");
      card.style.removeProperty("--zen-now-playing-media-glow-b");
    }
    card.removeAttribute("zen-now-playing-glow-pending");
    card.setAttribute("zen-now-playing-glow-ready", "true");
    card.__zenNowPlayingColors = colors;
    np.emit("colors", card);
  }

  // other modules tint things from an image with this
  np.shared.colorsOf = cachedArtColors;

  const toolbar = np.toolbar();
  if (!toolbar) {
    return;
  }
  let frame = null;
  const refresh = () => {
    frame = null;
    for (const card of np.cards()) {
      updateCardGlow(card);
    }
  };
  np.onDispose(() => {
    disposed = true;
    cancelAnimationFrame(frame);
    delete np.shared.colorsOf;
    for (const element of np.cards()) {
      element.removeAttribute("zen-now-playing-glow-pending");
      element.removeAttribute("zen-now-playing-glow-ready");
      element.style.removeProperty("--zen-now-playing-media-glow-a");
      element.style.removeProperty("--zen-now-playing-media-glow-b");
      delete element.__zenNowPlayingArtUrl;
      delete element.__zenNowPlayingColors;
    }
  });
  np.observe(toolbar, () => {
    frame ||= requestAnimationFrame(refresh);
  }, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src", "style", "image", "hidden", "zen-now-playing-art", "zen-now-playing-favicon"],
  });
  np.on("refresh", refresh);
  refresh();
}]);
