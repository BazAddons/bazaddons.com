(() => {
  const stationAt = (station, epoch, now) => {
    // Schedule entries are precise to a millisecond. Avoid rounding onto the
    // previous clip when tuning exactly on a boundary.
    const total = Math.round(station.total * 1000);
    let ms = (((now - epoch) % total) + total) % total;
    for (const track of station.tracks) {
      const length = Math.round(track.duration * 1000);
      if (ms < length) return {track, offset: ms / 1000};
      ms -= length;
    }
    return {track: station.tracks[0], offset: 0};
  };
  if (typeof module === "object" && module.exports) {
    module.exports = stationAt;
    return;
  }
  const bar = document.querySelector("[data-radio]");
  if (!bar) return;
  const dock = bar.closest(".radio-docked");
  if (dock) {
    const root = document.documentElement;
    const fit = () => {
      const height = Math.ceil(dock.getBoundingClientRect().height);
      root.style.setProperty("--radio-header-height", height + "px");
      root.style.scrollPaddingTop = (height + 10) + "px";
    };
    if ("ResizeObserver" in window) new ResizeObserver(fit).observe(dock);
    fit();
  }
  const select = bar.querySelector("select"), button = bar.querySelector("button");
  const title = bar.querySelector("[data-now]"), dial = bar.querySelector("[data-dial]");
  const audio = bar.querySelector("audio");
  const icon = bar.querySelector(".radio-station-icon");
  const stationIcons = {"101.3 FM":"inv_misc_coin_01","106.7 FM":"spell_fire_fire","99.1 FM":"spell_holy_magicalsentry","1337 AM":"inv_scroll_03","92.5 FM":"inv_drink_05","95.7 FM":"spell_nature_lightning","107.9 FM":"spell_arcane_starfire","103.1 FM":"inv_misc_bone_skull_01"};
  let stations, epoch, clockOffset = 0, current, timer, preload;
  const clock = () => Date.now() + clockOffset;
  const station = () => stations[Number(select.value)];
  const live = () => stationAt(station(), epoch, clock());
  const maxDrift = 2.5; // Seconds before a suspended listener must rejoin the live station.

  function display(station, track) {
    dial.textContent = station.dial;
    const artwork = stationIcons[station.dial];
    if (icon) {
      icon.hidden = !artwork;
      if (artwork) {
        const src = "/assets/radio-stations/" + artwork + ".jpg";
        if (icon.getAttribute("src") !== src) icon.src = src;
      }
    }
    const text = track.artist ? track.title + " · " + track.artist : track.title;
    if (title.textContent !== text) title.textContent = text;
  }
  function enabled(on) {
    button.setAttribute("aria-pressed", String(on));
    bar.classList.toggle("radio-on", on);
  }
  function release(player) {
    player.removeAttribute("src");
    player.load();
  }
  function clearPreload() {
    if (!preload) return;
    preload.oncanplay = null;
    release(preload);
    preload = null;
  }
  function warm(track) {
    if (track.url === audio.src || preload) return;
    const next = new Audio();
    preload = next;
    next.preload = "auto";
    // A DJ segment can start several minutes into its bundle.
    if (track.start) next.oncanplay = () => {
      next.oncanplay = null;
      next.currentTime = track.start;
    };
    next.src = track.url;
  }
  function quiet() {
    clearTimeout(timer);
    bar.classList.remove("radio-playing");
  }
  function stop(message) {
    current = null;
    enabled(false);
    quiet();
    clearPreload();
    audio.pause();
    release(audio);
    if (message) title.textContent = message;
  }

  // Join the shared clock only when tuning or recovering from a real interruption.
  function tune() {
    clearPreload();
    const now = clock();
    const {track, offset} = stationAt(station(), epoch, now);
    start(track, now - offset * 1000, true);
  }
  function start(track, at, joining) {
    quiet();
    const channel = station();
    const next = channel.tracks[(channel.tracks.indexOf(track) + 1) % channel.tracks.length];
    const item = {track, next, at, joining, positioned: false};
    current = item;
    display(channel, track);
    if (audio.playbackRate !== 1) audio.playbackRate = 1;
    if (audio.src === track.url && audio.readyState >= 3) position();
    else audio.src = track.url;
    if (item !== current) return;
    // Always use the same element and call play in the tap stack for iOS.
    audio.play().catch(error => {
      if (current !== item || error.name === "AbortError") return;
      stop("Couldn't connect. Tap to tune in again.");
    });
  }
  function position() {
    if (!current || current.positioned || audio.readyState < 3) return;
    const {track, at, joining} = current;
    const elapsed = (clock() - at) / 1000;
    if (joining && (elapsed < 0 || elapsed >= track.duration)) return tune();
    current.positioned = true;
    clearPreload();
    // Loading time belongs to the listener's delay, never to the next intro.
    const target = (track.start || 0) + (joining ? elapsed : 0);
    if (joining || track.start != null || audio.ended) audio.currentTime = target;
  }
  function advance() {
    const {track, next, at} = current;
    const boundary = at + track.duration * 1000;
    if (Math.abs(clock() - boundary) > maxDrift * 1000) return tune();
    start(next, boundary, false);
  }
  // Whole songs run to 'ended'. Bundled clips have their own media-time end.
  // Check the playhead again when the timer fires: buffering stops it, not the clock.
  function checkClip() {
    clearTimeout(timer);
    if (!current?.positioned || audio.seeking || audio.paused || audio.readyState < 2) return;
    const {track} = current;
    if (track.start == null) return;
    const left = track.start + track.duration - audio.currentTime;
    if (left <= 0) return advance();
    timer = setTimeout(checkClip, Math.max(5, left * 1000));
  }
  function update() {
    if (!stations) return;
    if (!current) return display(station(), live().track);
    if (!current.positioned || audio.seeking || audio.readyState < 3) return;
    const {track, next, at} = current;
    const played = audio.currentTime - (track.start || 0);
    const drift = (clock() - at) / 1000 - played;
    if (Math.abs(drift) > maxDrift) return tune();
    if (audio.paused) return;
    if (track.duration - played < 10) warm(next);
    // Recover small delays gradually during music. Changing rate as a file
    // starts can jump the playhead on WebKit, so leave both edges alone.
    if (track.start == null && played >= 2 && track.duration - played > 5) {
      const rate = Math.abs(drift) < .1 ? 1 : drift > 0 ? 1.01 : .99;
      if (audio.playbackRate !== rate) audio.playbackRate = rate;
    }
  }
  button.addEventListener("click", () => {
    if (current) return stop();
    enabled(true);
    tune();
  });
  select.addEventListener("change", () => {
    if (current) tune();
    else update();
  });
  // A seek at loadedmetadata can strand WebKit at HAVE_CURRENT_DATA.
  audio.addEventListener("canplay", position);
  for (const event of ["playing", "seeked"]) {
    audio.addEventListener(event, () => {
      if (!current?.positioned || audio.paused || audio.seeking || audio.readyState < 3) return;
      bar.classList.add("radio-playing");
      checkClip();
      update();
    });
  }
  for (const event of ["pause", "waiting", "seeking", "ended", "emptied", "error"]) {
    audio.addEventListener(event, quiet);
  }
  audio.addEventListener("timeupdate", () => {
    // Background tabs may throttle timers even while audio keeps playing.
    const track = current?.track;
    if (track?.start != null && audio.currentTime >= track.start + track.duration) checkClip();
  });
  audio.addEventListener("ended", () => { if (current && audio.ended) advance(); });
  audio.addEventListener("error", () => {
    if (current && audio.error) stop("Station unavailable. Tap to retry.");
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
  window.addEventListener("pageshow", update);
  const started = Date.now();
  fetch(bar.dataset.radio, {cache:"no-cache"}).then(async response => {
    if (!response.ok) throw Error("schedule unavailable");
    const received = Date.now(), date = Date.parse(response.headers.get("Date") || "");
    if (Number.isFinite(date) && !Number(response.headers.get("Age"))) {
      clockOffset = date + 500 - (started + received) / 2;
    }
    const data = await response.json();
    epoch = Date.parse(data.epoch);
    if (!Number.isFinite(epoch) || !Array.isArray(data.stations) || !data.stations.length) throw Error("invalid schedule");
    stations = data.stations.map(s => {
      const tracks = s.tracks.filter(t => Number.isFinite(t.duration) && t.duration > 0 && t.url);
      if (!tracks.length) throw Error("empty station");
      return {...s, tracks, total: tracks.reduce((n,t) => n + t.duration, 0)};
    });
    stations.forEach((station, i) => select.add(new Option(station.name, i, false, station.name === "Blackrock Radio")));
    select.disabled = button.disabled = false;
    update();
    setInterval(update, 1000);
  }).catch(() => { title.textContent = "Radio schedule unavailable"; });
})();
