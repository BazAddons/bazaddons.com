// bazaddons.com: motion and small conveniences. Everything here is optional;
// the pages read fine without it.
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;


  // GitHub's "latest" pointer can lag. Compare stable, installable releases
  // by version and never replace a newer, verified CurseForge fallback.
  const pill = document.querySelector("[data-release-repo]");
  if (pill) {
    const repo = pill.dataset.releaseRepo;
    const version = tag => /^v?(\d+)$/i.exec(tag ?? "");
    const current = version(pill.textContent.trim());
    fetch("https://api.github.com/repos/BazAddons/" + encodeURIComponent(repo) + "/releases?per_page=10",
      { credentials: "omit", signal: AbortSignal.timeout(5000) })
      .then(response => response.ok ? response.json() : null)
      .then(releases => {
        if (!Array.isArray(releases) || !current) return;
        const best = releases.filter(r => !r.draft && !r.prerelease && version(r.tag_name)
          && r.assets?.some(a => /\.zip$/i.test(a.name)))
          .sort((a, b) => Number(version(b.tag_name)[1]) - Number(version(a.tag_name)[1]))[0];
        if (!best || Number(version(best.tag_name)[1]) <= Number(current[1])) return;
        const when = new Date(best.published_at);
        pill.textContent = "v" + version(best.tag_name)[1];
        const date = document.querySelector("[data-release-date]");
        if (date && !Number.isNaN(when.getTime())) {
          date.textContent = "Updated " + new Intl.DateTimeFormat("en-US", {
            month: "long", day: "numeric", year: "numeric", timeZone: "UTC"
          }).format(when);
        }
      }).catch(() => {}); // Keep the verified fallback offline or if rate-limited.
  }


  // Some mobile browser controls can reduce the visible width without
  // updating the layout viewport. Don't reflow in response to pinch zoom.
  const visible = window.visualViewport;
  if (visible && matchMedia("(pointer: coarse)").matches) {
    const root = document.documentElement;
    const fit = () => {
      const limited = Math.abs(visible.scale - 1) < 0.01
        && root.clientWidth - visible.width > 16;
      if (limited) root.style.setProperty("--visible-width", Math.floor(visible.width) + "px");
      else root.style.removeProperty("--visible-width");
      root.classList.toggle("visible-width-limited", limited);
      root.classList.toggle("compact-visible-area",
        limited && visible.width <= 430 && visible.height <= 635);
    };
    visible.addEventListener("resize", fit, { passive: true });
    window.addEventListener("resize", fit, { passive: true });
    window.addEventListener("pageshow", fit);
    fit();
  }

  // Nav gets a glass backdrop once you scroll.
  const nav = document.querySelector(".nav");
  const onScroll = () => nav.classList.toggle("scrolled", scrollY > 30);
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // Things fade up as they come into view.
  const reveals = document.querySelectorAll(".reveal");
  if (still || !("IntersectionObserver" in window)) {
    reveals.forEach((el) => el.classList.add("in"));
  } else {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    reveals.forEach((el) => io.observe(el));
  }

  // Cards tilt toward the mouse and catch the light.
  if (!still && matchMedia("(hover: hover)").matches) {
    document.querySelectorAll(".card").forEach((card) => {
      const max = card.classList.contains("card-sm") ? 10 : 7;
      card.addEventListener("pointermove", (e) => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        card.style.setProperty("--ry", `${(x - 0.5) * max * 2}deg`);
        card.style.setProperty("--rx", `${(0.5 - y) * max * 2}deg`);
        card.style.setProperty("--mx", `${x * 100}%`);
        card.style.setProperty("--my", `${y * 100}%`);
      });
      card.addEventListener("pointerleave", () => {
        card.style.setProperty("--rx", "0deg");
        card.style.setProperty("--ry", "0deg");
      });
    });
  }

  // Embers drifting up behind the logo.
  const canvas = document.querySelector(".embers");
  if (canvas && !still) {
    const ctx = canvas.getContext("2d");
    let w, h, dpr, parts = [], running = true;
    const size = () => {
      dpr = Math.min(devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const spawn = (anywhere) => ({
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : h + 10,
      r: Math.random() * 1.8 + 0.6,
      vy: Math.random() * 0.45 + 0.15,
      vx: (Math.random() - 0.5) * 0.25,
      a: Math.random() * 0.6 + 0.25,
      t: Math.random() * Math.PI * 2,
      blue: Math.random() < 0.12,
    });
    size();
    const count = Math.round(Math.min(90, w / 14));
    for (let i = 0; i < count; i++) parts.push(spawn(true));
    addEventListener("resize", size);
    new IntersectionObserver(([e]) => {
      running = e.isIntersecting;
      if (running) requestAnimationFrame(frame);
    }).observe(canvas);
    function frame() {
      if (!running) return;
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        p.t += 0.02; p.y -= p.vy; p.x += p.vx + Math.sin(p.t) * 0.2;
        if (p.y < -10) Object.assign(p, spawn(false));
        const flick = p.a * (0.6 + Math.sin(p.t * 3) * 0.4);
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4);
        const c = p.blue ? "120,160,255" : "255,200,110";
        g.addColorStop(0, `rgba(${c},${flick})`);
        g.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 4, 0, Math.PI * 2); ctx.fill();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // Numbers count up when they appear.
  const counters = document.querySelectorAll("[data-count]");
  if (counters.length && !still && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        const el = e.target, end = +el.dataset.count, t0 = performance.now(), dur = 1400;
        const step = (t) => {
          const k = Math.min(1, (t - t0) / dur), ease = 1 - Math.pow(1 - k, 3);
          el.textContent = Math.round(end * ease);
          if (k < 1) requestAnimationFrame(step);
        };
        el.textContent = "0";
        requestAnimationFrame(step);
      }
    }, { threshold: 0.6 });
    counters.forEach((el) => io.observe(el));
  }

  // Slash commands copy on click.
  document.querySelectorAll(".cmd").forEach((b) => {
    b.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); } catch { return; }
      b.classList.add("copied");
      setTimeout(() => b.classList.remove("copied"), 1400);
    });
  });

  // "On this page" follows along as you read.
  const links = [...document.querySelectorAll(".toc a[href^='#']")];
  if (links.length && "IntersectionObserver" in window) {
    const byId = new Map(links.map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        links.forEach((a) => a.classList.remove("active"));
        byId.get(e.target.id)?.classList.add("active");
      }
    }, { rootMargin: "-20% 0px -70% 0px" });
    byId.forEach((_, id) => { const h = document.getElementById(id); if (h) io.observe(h); });
  }

  // Screenshots open full size.
  const box = document.querySelector(".lightbox");
  if (box) {
    const img = box.querySelector("img");
    const close = () => { box.hidden = true; };
    document.querySelectorAll(".shot-open").forEach((b) => b.addEventListener("click", () => {
      const src = b.querySelector("img");
      img.src = src.src; img.alt = src.alt; box.hidden = false;
      box.querySelector(".lightbox-close").focus();
    }));
    box.addEventListener("click", close);
    addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  }
})();
