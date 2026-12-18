// Run with node --test tests/radio.test.cjs. No network or browser required.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const stationAt = require("../static/radio.js");
const schedule = require("../static/radio/schedule.json");
const script = fs.readFileSync(require.resolve("../static/radio.js"), "utf8");

test("all real station boundaries select the next item, including the loop", () => {
  const epoch = Date.parse(schedule.epoch);
  for (const station of schedule.stations) {
    const total = station.tracks.reduce((n, t) => n + t.duration, 0);
    const at = ms => stationAt({...station, total}, epoch, epoch + ms);
    let ms = 0;
    for (const [i, track] of station.tracks.entries()) {
      assert.equal(at(ms - 1).track, station.tracks.at(i - 1));
      assert.equal(at(ms).track, track);
      assert.equal(at(ms).offset, 0);
      ms += Math.round(track.duration * 1000);
    }
    assert.equal(at(ms).track, station.tracks[0]);
  }
});

// Run the actual browser entry point. Advance wall time independently of the
// playhead so a cold load or a stalled decoder cannot look like played audio.
async function player(bumperStart = 4) {
  let now = 0, tick, pending;
  const timers = new Map(), media = [];
  class Events {
    listeners = {};
    addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
    emit(name) { for (const fn of this.listeners[name] || []) fn(); }
  }
  class Audio extends Events {
    url = ""; currentTime = 0; readyState = 0; playbackRate = 1;
    get src() { return this.url; }
    set src(value) {
      this.url = value;
      this.readyState = this.currentTime = 0;
      this.ended = false;
    }
    paused = true; ended = false; plays = 0; muted = true;
    constructor() { super(); media.push(this); }
    play() {
      this.plays++;
      this.ended = this.paused = false;
      return pending || Promise.resolve();
    }
    pause() { this.paused = true; this.emit("pause"); }
    removeAttribute() { this.src = ""; }
    load() { this.readyState = this.currentTime = 0; }
    ready() {
      this.readyState = 4;
      this.oncanplay?.();
      this.emit("canplay");
      if (!this.paused) this.emit("playing");
    }
    finish() { this.paused = this.ended = true; this.emit("ended"); }
  }
  const audio = new Audio(), button = new Events(), select = new Events();
  const labels = {}, classes = new Set(), window = new Events(), document = new Events();
  select.value = 0;
  select.add = () => {};
  button.setAttribute = (k,v) => { button[k] = v; };
  const bar = {
    closest: () => null, dataset: {radio:"schedule"},
    classList: {add: k => classes.add(k), remove: k => classes.delete(k),
      toggle: (k,v) => v ? classes.add(k) : classes.delete(k)},
    querySelector: s => ({audio, button, select, "[data-now]":labels, "[data-dial]":{}})[s]
  };
  document.querySelector = () => bar;
  const stations = [{name:"Blackrock Radio", tracks:[
    {title:"Song", url:"song", duration:20},
    {title:"DJ", url:"bundle", start:43, duration:3},
    {title:"Bumper", url:"bundle", start:bumperStart, duration:4},
    {title:"Next", url:"next", duration:30}
  ]}, {name:"Station two", tracks:[{title:"Other", url:"other", duration:120}]}];
  vm.runInNewContext(script, {
    document, window, Audio, Option: class {},
    Date: {now: () => now, parse: Date.parse},
    fetch: async () => ({ok:true, headers:{get:()=>null}, json:async () => ({
      epoch:"1970-01-01T00:00:00Z", stations
    })}),
    setInterval(fn) { tick = fn; },
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(button.disabled, false);
  return {audio, media, button, document, window, classes, labels, timers,
    clock(ms) { now = ms; },
    click() { button.emit("click"); },
    change(i) { select.value = i; select.emit("change"); },
    rejectLater(p) { pending = p; },
    tick() { tick(); },
    alarm() {
      assert.equal(timers.size, 1);
      const [fn] = timers.keys();
      timers.delete(fn);
      fn();
    }
  };
}

test("tune mid-song, warm only the next file, keep the tail and start speech at its cue", async () => {
  const p = await player(), a = p.audio;
  p.clock(12300);
  p.click();
  assert.equal(a.plays, 1, "play must run inside the tap");
  p.clock(12600);
  a.readyState = 2;
  a.emit("loadedmetadata");
  assert.equal(a.currentTime, 0, "do not seek while WebKit is still loading");
  a.ready();
  assert.equal(a.currentTime, 12.6);
  assert.equal(p.media[1].src, "bundle");
  p.media[1].ready();
  assert.equal(p.media[1].currentTime, 43);
  assert.equal(p.media[1].plays, 0);
  p.clock(20700);
  a.currentTime = 19.4;
  p.tick();
  assert.equal(a.src, "song");
  assert.equal(p.labels.textContent, "Song");
  a.currentTime = 20;
  a.finish();
  assert.equal(a.src, "bundle");
  p.clock(21500);
  a.ready();
  assert.equal(a.currentTime, 43);
  assert.equal(p.labels.textContent, "DJ");
  assert.equal(p.media[1].src, "");
  assert.equal(a.muted, true);
});

test("a timer cannot finish stalled audio; consecutive clips can share one MP3", async () => {
  const p = await player(), a = p.audio;
  p.clock(20500); p.click(); a.ready();
  assert.equal(a.currentTime, 43.5);
  assert.equal(p.media.length, 1);
  p.clock(23000);
  a.currentTime = 45.25;
  p.alarm();
  assert.equal(p.labels.textContent, "DJ");
  assert.equal([...p.timers.values()][0], 750);
  p.clock(23760); a.currentTime = 46.01; p.alarm();
  assert.equal(a.currentTime, 4);
  assert.equal(p.labels.textContent, "Bumper");
  a.emit("seeked");
  p.clock(27770); a.currentTime = 8.02;
  a.emit("timeupdate"); // throttled background timer
  assert.equal(a.src, "next");
  a.currentTime = 0; p.clock(28100); a.ready();
  assert.equal(a.currentTime, 0);
  assert.equal(p.timers.size, 0);
  assert.equal(a.playbackRate, 1, "leave the opening alone");
  a.currentTime = 2.5; p.clock(30600); p.tick();
  assert.ok(a.playbackRate > 1 && a.playbackRate <= 1.01);
  assert.equal(a.currentTime, 2.5, "gradual correction must not seek");
  a.currentTime = 8.45; p.clock(35500); p.tick();
  assert.equal(a.playbackRate, 1);
});

test("station changes, mute, meter, power and late play failures stay isolated", async () => {
  const p = await player(), a = p.audio;
  let reject;
  p.rejectLater(new Promise((_, fail) => { reject = fail; }));
  p.clock(22100); p.click(); a.ready();
  assert.equal(p.classes.has("radio-playing"), true);
  a.emit("waiting");
  assert.equal(p.classes.has("radio-playing"), false);
  a.emit("playing");
  p.rejectLater(null);
  p.change(1);
  reject(new Error("late failure"));
  await Promise.resolve();
  p.clock(22400); a.ready();
  assert.equal(a.src, "other");
  assert.equal(a.currentTime, 22.4);
  assert.equal(a.muted, true);
  assert.equal(p.timers.size, 0);
  p.click();
  assert.equal(p.button["aria-pressed"], "false");
  assert.equal(p.classes.has("radio-playing"), false);
  p.change(0); p.tick(); a.finish();
  assert.ok(p.media.every(m => !m.src && m.paused));
});

test("return from suspension rejoins the live station, including a different bundle slice", async () => {
  const p = await player(), a = p.audio;
  p.clock(20100); p.click(); a.ready();
  p.clock(25100); p.document.emit("visibilitychange");
  assert.equal(a.currentTime, 6.1);
  p.clock(36500); p.window.emit("pageshow"); a.ready();
  assert.equal(a.src, "next");
  assert.equal(a.currentTime, 9.5);
  assert.equal(p.labels.textContent, "Next");
});

test("a slow initial tune can cross a boundary before playback begins", async () => {
  const p = await player(), a = p.audio;
  p.clock(19900); p.click();
  p.clock(20300); a.ready();
  assert.equal(a.src, "bundle");
  a.ready();
  assert.equal(a.currentTime, 43.3);
});

test("cue zero is still a timed slice, and power off cancels a pending handoff", async () => {
  const p = await player(0), a = p.audio;
  p.clock(21000); p.click(); a.ready();
  p.clock(23020); a.currentTime = 46.02; p.alarm();
  assert.equal(a.currentTime, 0);
  a.emit("seeked");
  assert.equal([...p.timers.values()][0], 4000);
  assert.equal(p.media[1].src, "next");
  p.click();
  assert.equal(p.timers.size, 0);
  a.emit("canplay"); a.emit("timeupdate");
  assert.ok(p.media.every(m => !m.src && m.paused));
});

test("a long interruption rejoins live audio instead of playing a stale queue", async () => {
  const p = await player(), a = p.audio;
  p.clock(18000); p.click(); a.ready();
  a.emit("waiting");
  p.clock(41000);
  a.currentTime = 20;
  a.finish();
  a.ready();
  assert.equal(a.src, "next");
  assert.equal(a.currentTime, 14);
  assert.equal(p.labels.textContent, "Next");
});
