(() => {
  const stationAt = (station, epoch, now) => {
    const seconds = (now - epoch) / 1000;
    let offset = ((seconds % station.total) + station.total) % station.total;
    for (const track of station.tracks) {
      if (offset < track.duration) return { track, offset };
      offset -= track.duration;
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
  let stations, epoch, clockOffset = 0, active = false, generation = 0, source = "";
  let initialPosition = true, scheduledTrack;
  const live = () => stationAt(stations[Number(select.value)], epoch, Date.now() + clockOffset);
  function enabled(on) {
    active = on;
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", on ? "Turn radio sound off" : "Turn radio sound on");
    button.querySelector("[aria-hidden]").textContent = on ? "◼" : "▶";
    bar.classList.toggle("radio-on", on);
  }
  function stop(message) {
    generation++;
    enabled(false);
    source = "";
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    if (message) title.textContent = message;
  }
  function seek(force = false) {
    if (!active || audio.readyState < 1) return;
    const {track, offset} = live();
    if (track.url !== source || !Number.isFinite(audio.duration)) return;
    const target = (track.start || 0) + offset;
    if (force || Math.abs(audio.currentTime - target) > 2.5) {
      audio.currentTime = Math.min(target, Math.max(0, audio.duration - .1));
    }
  }
  function update(force = false) {
    if (!stations) return;
    const station = stations[Number(select.value)];
    const {track} = live();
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
    if (!active) return;
    const changedTrack = scheduledTrack !== track;
    scheduledTrack = track;
    if (source === track.url && !force) { seek(changedTrack); return; }
    const current = ++generation;
    source = track.url;
    initialPosition = true;
    audio.src = track.url;
    // Call in the click stack to satisfy Safari's media activation policy.
    audio.play().catch(error => {
      if (current !== generation || !active || error.name === "AbortError") return;
      stop("Couldn’t connect. Tap to tune in again.");
    });
  }
  button.addEventListener("click", () => {
    if (active) { stop(); return; }
    enabled(true);
    update(true);
  });
  select.addEventListener("change", () => update(true));
  audio.addEventListener("playing", () => bar.classList.toggle("radio-playing", active));
  for (const event of ["pause", "waiting", "seeking", "ended", "emptied", "error"]) {
    audio.addEventListener(event, () => bar.classList.remove("radio-playing"));
  }
  audio.addEventListener("seeked", () => {
    bar.classList.toggle("radio-playing", active && !audio.paused && audio.readyState >= 3);
  });
  audio.addEventListener("loadedmetadata", () => {
    if (initialPosition) { seek(true); initialPosition = false; }
  });
  audio.addEventListener("ended", () => {
    const scheduled = live();
    if (scheduled.track.url !== source || (scheduled.track.start || 0) + scheduled.offset < audio.duration - .5) update(true);
    // MP3 encoder padding may leave a brief gap before the next clock boundary.
  });
  audio.addEventListener("error", () => {
    if (active && audio.error) stop("Station unavailable. Tap to retry.");
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
  window.addEventListener("pageshow", () => update());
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
    setInterval(() => update(), 1000);
  }).catch(() => { title.textContent = "Radio schedule unavailable"; });
})();
