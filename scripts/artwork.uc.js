// Artwork on each card: cover, site icon, favicon tile, channel picture and flip.
(window.zenNowPlayingModules ||= []).push(["artwork", (np) => {
  let disposed = false;

  const faviconTints = new Map();

  function tintFromColors(colors) {
    const m = String(colors?.[0] || "").match(/\d+(\.\d+)?/g);
    if (!m) {
      return "rgb(44, 44, 46)";
    }
    const [r, g, b] = m.map(Number).map((v) => Math.round(v * 0.32 + 26));
    return `rgb(${r}, ${g}, ${b})`;
  }

  async function showFaviconTile(card, button, art) {
    if (art) {
      button.removeAttribute("zen-now-playing-favicon");
      button.removeAttribute("zen-now-playing-initial");
      return;
    }
    const tab = card.browser && gBrowser.getTabForBrowser(card.browser);
    let icon =
      tab?.getAttribute("image") ||
      (tab && gBrowser.getIcon?.(tab)) ||
      card.browser?.mIconURL ||
      (card.browser?.currentURI?.spec ? `page-icon:${card.browser.currentURI.spec}` : "");
    if (/defaultFavicon|globe/i.test(icon)) {
      icon = "";
    }
    if (!icon) {
      let host = "";
      try {
        host = card.browser?.currentURI?.displayHost?.replace(/^www\./, "") || "";
      } catch (err) {
        host = "";
      }
      button.setAttribute("zen-now-playing-favicon", "");
      button.setAttribute("zen-now-playing-initial", (host[0] || "♪").toUpperCase());
      button.style.removeProperty("--zen-now-playing-media-favicon");
      button.style.setProperty("--zen-now-playing-favicon-tint", "rgb(52, 52, 56)");
      return;
    }
    button.removeAttribute("zen-now-playing-initial");
    button.setAttribute("zen-now-playing-favicon", icon);
    button.style.setProperty("--zen-now-playing-media-favicon", `url("${icon.replace(/"/g, "%22")}")`);
    let tint = faviconTints.get(icon);
    if (!tint) {
      tint = tintFromColors(await np.colorsOf?.(icon));
      faviconTints.set(icon, tint);
    }
    if (!disposed && button.getAttribute("zen-now-playing-favicon") === icon) {
      button.style.setProperty("--zen-now-playing-favicon-tint", tint);
    }
  }

  const FLIP_OUT_MS = 200;

  const FLIP_IN_MS = 380;

  function flipArtwork(button, swap) {
    const icon = button.querySelector(":scope > .toolbarbutton-icon") || button.querySelector("image");
    if (!icon || typeof icon.animate !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      swap();
      return;
    }
    // one animation that holds nothing, the picture swapped halfway by a timer: the old
    // two-part flip waited on the first half's finished promise, which Firefox can leave
    // unresolved (seen in a real Zen on Twitch), leaving the picture edge-on, an empty card
    button.__zenNowPlayingFlip?.cancel();
    clearTimeout(button.__zenNowPlayingFlipSwap);
    const half = FLIP_OUT_MS / (FLIP_OUT_MS + FLIP_IN_MS);
    button.__zenNowPlayingFlip = icon.animate(
      [
        { offset: 0, transform: "perspective(240px) rotateY(0deg)", easing: "cubic-bezier(0.55, 0, 1, 0.45)" },
        { offset: half, transform: "perspective(240px) rotateY(90deg)" },
        { offset: half, transform: "perspective(240px) rotateY(-90deg)", easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" },
        { offset: half + 0.75 * (1 - half), transform: "perspective(240px) rotateY(8deg)", easing: "ease-in-out" },
        { offset: 1, transform: "perspective(240px) rotateY(0deg)" },
      ],
      { duration: FLIP_OUT_MS + FLIP_IN_MS }
    );
    button.__zenNowPlayingFlipSwap = setTimeout(swap, FLIP_OUT_MS);
  }

  const isStandInArtwork = (src) =>
    !src || /^(jar|chrome|resource|moz-src):/i.test(src) || /defaultFavicon|globe/i.test(src);

  function bestArtwork(artwork) {
    if (!Array.isArray(artwork)) {
      return "";
    }
    artwork = artwork.filter((a) => !isStandInArtwork(a?.src));
    if (!artwork.length) {
      return "";
    }
    const area = (a) =>
      Math.max(
        0,
        ...String(a.sizes || "")
          .split(/\s+/)
          .map((size) => size.split("x").reduce((w, h) => (parseInt(w) || 0) * (parseInt(h) || 0)))
      );
    return artwork.sort((x, y) => area(y) - area(x))[0]?.src || "";
  }

  const YOUTUBE_AVATAR_PREF = "zen-now-playing-youtube-channel-picture";

  const youTubeAvatars = new Map(); // video id -> picture URL

  let avatarRequest = 0;

  function youTubeVideo(browser) {
    try {
      const url = new URL(browser.currentURI.spec);
      if (!/^(www\.|m\.)?youtube\.com$/.test(url.hostname)) {
        return "";
      }
      return url.searchParams.get("v") || url.pathname.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1] || "";
    } catch (err) {
      return "";
    }
  }

  // reads the channel picture out of the page; "" if there's none
  function askYouTubeAvatar(browser, video) {
    const mm = browser.messageManager;
    const name = `zen-now-playing-avatar-${++avatarRequest}`;
    // kept apart by page type: YouTube leaves the other page's elements around, hidden
    const watch = "ytd-watch-metadata #owner #avatar img, ytd-video-owner-renderer #avatar img, #owner #avatar img";
    const shorts = "yt-reel-channel-bar-view-model yt-decorated-avatar-view-model img";
    const script = `(() => {
      const isShort = content.location.pathname.startsWith("/shorts/");
      const all = [...content.document.querySelectorAll(isShort ? ${JSON.stringify(shorts)} : ${JSON.stringify(watch)})];
      // the page hasn't caught up with the new video yet
      const shown = content.document.querySelector("ytd-watch-flexy")?.getAttribute("video-id");
      if (!isShort && shown && shown !== ${JSON.stringify(video)}) {
        sendAsyncMessage("${name}", "");
        return;
      }
      // the one on screen, as Shorts keeps neighbouring videos loaded
      const img = all.find((i) => {
        const r = i.getBoundingClientRect();
        return r.width && r.bottom > 0 && r.top < content.innerHeight;
      }) || all[0];
      sendAsyncMessage("${name}", img ? img.currentSrc || img.src : "");
    })()`;
    return new Promise((resolve) => {
      const done = (src) => {
        clearTimeout(timer);
        mm.removeMessageListener(name, got);
        // ask for a sharper size than the page uses
        resolve(/^https:\/\//.test(src) ? src.replace(/=s\d+(?=-)/, "=s176") : "");
      };
      const got = (message) => done(message.data);
      const timer = setTimeout(() => done(""), 2000);
      mm.addMessageListener(name, got);
      mm.loadFrameScript("data:," + encodeURIComponent(script), false);
    });
  }

  // Right after a video change YouTube still shows the last channel for a while, so
  // the picture is checked again for about 45 seconds and replaced whenever it differs
  async function loadYouTubeAvatar(card, video) {
    try {
      for (const wait of [0, 700, 1500, 3000, 6000, 12000, 24000]) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        if (disposed || youTubeVideo(card.browser) !== video) {
          break;
        }
        const pic = await askYouTubeAvatar(card.browser, video);
        if (!disposed && pic && youTubeVideo(card.browser) === video && pic !== youTubeAvatars.get(video)) {
          youTubeAvatars.set(video, pic);
          card.updateIcon();
        }
      }
    } catch (err) {
      np.noteError("channel picture", err);
    }
    // nothing found: forget it, so a later update tries again
    if (!youTubeAvatars.get(video)) {
      youTubeAvatars.delete(video);
    }
  }

  // the cached picture, or "" (thumbnail stays) while it's being fetched
  function youTubeAvatar(card) {
    if (!Services.prefs.getBoolPref(YOUTUBE_AVATAR_PREF, false)) {
      return "";
    }
    const video = youTubeVideo(card.browser);
    if (!video) {
      return "";
    }
    // checked again each time the card moves to a video, cached or not
    if (card.__zenAvatarVideo !== video) {
      card.__zenAvatarVideo = video;
      if (!youTubeAvatars.has(video)) {
        youTubeAvatars.set(video, "");
      }
      loadYouTubeAvatar(card, video);
    }
    return youTubeAvatars.get(video) || "";
  }

  function refreshYouTubeAvatars() {
    for (const element of np.cards()) {
      try {
        element.__zenNowPlayingCard?.updateIcon();
      } catch (err) {
        np.noteError("channel picture", err);
      }
    }
  }

  function dressCardIcon(card) {
    const button = card.focusButton;
    let art = "";
    try {
      art = bestArtwork(card.controller?.getMetadata?.()?.artwork);
    } catch (err) {
      np.noteError("artwork", err);
    }
    if (!button) {
      return;
    }
    const thumbnail = art;
    art = youTubeAvatar(card) || art;
    // background for the other styles: the thumbnail, even when the channel picture is on
    const cover = thumbnail || art;
    if (cover) {
      card.element.style.setProperty("--zen-now-playing-cover", `url("${cover.replace(/"/g, "%22")}")`);
    } else {
      card.element.style.removeProperty("--zen-now-playing-cover");
    }
    const siteIcon = card.browser && gBrowser.getTabForBrowser(card.browser)?.getAttribute("image");
    if (siteIcon) {
      card.element.style.setProperty("--zen-now-playing-site", `url("${siteIcon.replace(/"/g, "%22")}")`);
    } else {
      card.element.style.removeProperty("--zen-now-playing-site");
    }
    if (art) {
      const previous = button.getAttribute("zen-now-playing-art");
      button.setAttribute("zen-now-playing-art", art);
      const showArt = () => button.style.setProperty("--zen-now-playing-media-art", `url("${art.replace(/"/g, "%22")}")`);
      if (previous && previous !== art) {
        flipArtwork(button, showArt);
      } else {
        showArt();
      }
    } else {
      button.removeAttribute("zen-now-playing-art");
      button.style.removeProperty("--zen-now-playing-media-art");
    }
    showFaviconTile(card, button, art);
  }

  np.on("icon", dressCardIcon);
  // Zen doesn't always redraw the picture when the next video starts
  np.on("position", (card) => {
    const track = `${youTubeVideo(card.browser)}|${bestArtwork(card.controller?.getMetadata?.()?.artwork)}`;
    if (card.__zenTrack !== track) {
      card.__zenTrack = track;
      card.updateIcon();
    }
  });
  np.watchPrefs(YOUTUBE_AVATAR_PREF, refreshYouTubeAvatars);
  np.onDispose(() => {
    disposed = true;
    for (const element of np.cards()) {
      const card = element.__zenNowPlayingCard;
      if (card) {
        delete card.__zenTrack;
        delete card.__zenAvatarVideo;
      }
      element.style.removeProperty("--zen-now-playing-cover");
      element.style.removeProperty("--zen-now-playing-site");
      const button = element.querySelector(".zen-media-focus-button");
      if (!button) {
        continue;
      }
      clearTimeout(button.__zenNowPlayingFlipSwap);
      button.__zenNowPlayingFlip?.cancel();
      for (const name of ["zen-now-playing-art", "zen-now-playing-favicon", "zen-now-playing-initial"]) {
        button.removeAttribute(name);
      }
      for (const name of ["--zen-now-playing-media-art", "--zen-now-playing-media-favicon", "--zen-now-playing-favicon-tint"]) {
        button.style.removeProperty(name);
      }
    }
  });
}]);
