def board_body(name, repo, slug, addons, divider):
    options = "".join(f'<option value="/addons/{s}/ideas/"{" selected" if slug==s else ""}>{n}</option>'
                      for n, _, s in addons)
    return f"""
<section id="ideas" class="board" data-addon="{slug}" data-name="{name}">
  <div class="board-top">
    <a href="/addons/{slug}/">&larr; <img src="/assets/icons/{slug}.webp" alt=""> {name}</a>
    <select id="switch" aria-label="Switch addon board">{options}</select>
  </div>
  <header class="board-title">
    <h1>{name} Feature Ideas</h1>
    <p>Suggest a feature or upvote the ideas you’d like to see next.</p>
    {divider()}
  </header>
  <div class="board-grid">
    <section aria-label="Feature requests">
      <div class="board-heading">
        <h2>Ideas <span id="total" class="pill"></span></h2>
        <a class="btn btn-gold btn-sm board-jump" href="#compose">+ Suggest an idea</a>
      </div>
      <div class="board-tools">
        <input type="search" id="search" placeholder="Search ideas" aria-label="Search ideas">
        <select id="sort" aria-label="Sort ideas"><option value="top">Most votes</option><option value="new">Newest</option></select>
      </div>
      <div id="notice" class="board-msg" role="alert"></div>
      <div id="suggestions">Loading ideas…</div>
      <noscript>Enable JavaScript to view ideas and vote.</noscript>
    </section>
    <form class="compose" id="compose">
      <h2>Suggest a feature</h2>
      <label for="title">Title</label>
      <input id="title" required minlength="6" maxlength="90" placeholder="What would you add?">
      <label for="detail">Details</label>
      <textarea id="detail" required minlength="10" maxlength="600" placeholder="When would you use it? How would it help?"></textarea>
      <small>Ideas are public. Leave out links and personal details.</small>
      <button type="submit" class="btn btn-gold" id="post" disabled>Post idea</button>
      <div id="feedback" class="board-msg" role="status"></div>
      <small>A cookie remembers your votes on this browser. Click an up arrow again to undo your vote.</small>
      <small>Found a bug? <a href="https://github.com/BazAddons/{repo}/issues">Report it on GitHub ↗</a></small>
    </form>
  </div>
</section>"""
