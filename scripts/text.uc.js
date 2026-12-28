// Removes emoji from titles and artist names.
(window.zenNowPlayingModules ||= []).push(["text", (np) => {
  // Titles and artist names lose their emoji (a stream's 🔴, say), on by default. Zen
  // writes them just before it asks for the icon, so they're tidied there, before it
  // measures them for scrolling; the full text is kept to put back when this is off.
  const HIDE_EMOJI_PREF = "zen-now-playing-hide-emoji";

  const EMOJI =
    /(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)\p{Emoji_Modifier}?[\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)/gu;

  function withoutEmoji(text) {
    const bare = text.replace(EMOJI, " ").replace(/\s{2,}/g, " ").trim();
    return bare || text;
  }

  function dropCardEmoji(card) {
    let hide = true;
    try {
      hide = Services.prefs.getBoolPref(HIDE_EMOJI_PREF, true);
    } catch (err) {
      hide = true;
    }
    for (const label of [card.titleEl, card.artistEl]) {
      if (!label) {
        continue;
      }
      const text = label.textContent;
      const full = label.__zenNowPlayingShown === text ? label.__zenNowPlayingFull : text;
      const shown = hide ? withoutEmoji(full) : full;
      label.__zenNowPlayingFull = full;
      label.__zenNowPlayingShown = shown;
      if (text !== shown) {
        label.textContent = shown;
      }
    }
  }

  function redropCardEmoji() {
    for (const element of np.cards()) {
      const card = element.__zenNowPlayingCard;
      if (!card) {
        continue;
      }
      try {
        dropCardEmoji(card);
        card.updateLabelOverflows?.();
      } catch (err) {
        np.noteError("text", err);
      }
    }
  }

  np.on("icon", dropCardEmoji);
  np.watchPrefs(HIDE_EMOJI_PREF, redropCardEmoji);
  np.onDispose(() => {
    for (const element of np.cards()) {
      const card = element.__zenNowPlayingCard;
      for (const label of [card?.titleEl, card?.artistEl]) {
        if (label && label.__zenNowPlayingShown === label.textContent) {
          label.textContent = label.__zenNowPlayingFull;
        }
        if (label) {
          delete label.__zenNowPlayingShown;
          delete label.__zenNowPlayingFull;
        }
      }
    }
  });
}]);
