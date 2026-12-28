# Builds bazaddons.com into ./public as a plain static site.
# Page text defaults to _art/cf/build.py unless content/<slug>.md exists.   python build_site.py
import datetime
import html
import importlib.util
import json
import pathlib
import re
import shutil
import subprocess

import markdown
from board_template import board_body
from PIL import Image

HERE = pathlib.Path(__file__).parent
ROOT = HERE.parent
ART = ROOT / "_art"
OUT = HERE / "public"
STATIC = HERE / "static"
SITE = "https://bazaddons.com"
DISCORD = "https://discord.gg/ZgJMXPM2X"
WAGO = "https://addons.wago.io/addons/"
CF_AUTHOR = "https://www.curseforge.com/members/baz4k/projects"
GITHUB = "https://github.com/BazAddons"

spec = importlib.util.spec_from_file_location("cfpages", ART / "cf" / "build.py")
cf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cf)
spec = importlib.util.spec_from_file_location("make_art", ART / "cf" / "art" / "make_art.py")
make_art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(make_art)

# The website also lists projects outside the shared CurseForge builder.
EXTRA_PAGES = {
    "BazDPS": "See how your group performs.",
    "BazFish": "Cast a line. Keep a fishing journal.",
    "BazMap": "From the whole world to the end of the dock.",
    "BazUI": "One window for your character, quests and collections.",
}
ADDONS = list(cf.ADDONS)
for repo in EXTRA_PAGES:
    if not any(a[1] == repo for a in ADDONS):
        ADDONS.append((repo, repo, repo.lower()))
ADDONS.sort(key=lambda a: a[2])
PAGES = {**cf.PAGES, **{name: (line, "", "") for name, line in EXTRA_PAGES.items()}}

# Screenshots the page text points at on CurseForge, served from the site instead.
LOCAL_SHOTS = {
    "https://media.forgecdn.net/attachments/2406/924/wowfm-studio-bar-png.png": ART / "wowfm-images" / "wowfm-studio-bar.png",
    "https://media.forgecdn.net/attachments/2406/926/wowfm-drawer-png.png": ART / "wowfm-images" / "wowfm-drawer.png",
    "https://media.forgecdn.net/attachments/2407/21/bazquest-quest-list-png.png": ART / "BazQuest-images" / "bazquest-quest-list.png",
}

# Old WordPress addresses that no longer have a page.
OLD_PATHS = ["bazbrokerwidget", "bazcore", "bazflightzoom", "bazmapportals",
             "baznotificationcenter", "bazwidgetdrawers", "bazwidgets", "libbazwidget"]

SWATCH = {"Green": "#3fbf5f", "Amber": "#f0a830", "Red": "#e0453a", "Blue": "#3d7be0"}


# ---------------------------------------------------------------- assets

def save_webp(img, path, w=None, q=88):
    if w and img.width > w:
        img = img.resize((w, round(img.height * w / img.width)), Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "WEBP", quality=q, method=6)
    return img.size


def accent(icon):
    """The icon's most saturated common color, for card glows."""
    small = icon.convert("RGBA").resize((48, 48))
    best, score = (232, 188, 98), 0
    counts = {}
    for r, g, b, a in (small.getpixel((x, y)) for y in range(48) for x in range(48)):
        if a < 200:
            continue
        mx, mn = max(r, g, b), min(r, g, b)
        if mx < 90 or mx - mn < 60:
            continue
        key = (r // 32, g // 32, b // 32)
        counts.setdefault(key, []).append((r, g, b))
    for px in counts.values():
        s = len(px)
        if s > score:
            score = s
            best = tuple(sum(c[i] for c in px) // s for i in range(3))
    return "#%02x%02x%02x" % best


def cut_logo():
    """The logo on its own transparent background, straight from the source file.
    Its alpha tops out at 254, so stretch it to full."""
    src = Image.open(ART / "logo" / "Baz-Addons-v5.png").convert("RGBA")
    src.putalpha(src.getchannel("A").point(lambda v: min(255, v * 255 // 254)))
    return src


def build_assets():
    a = OUT / "assets"
    sizes = {}

    sizes["logo"] = save_webp(cut_logo(), a / "logo.webp", 1100)
    logo = Image.open(a / "logo.webp")
    save_webp(logo, a / "logo-sm.webp", 260)

    # Tab icons: the Baz Addons gem on a transparent background.
    for px, name in ((32, "favicon-32.png"), (64, "favicon.png")):
        make_art.gem(px).save(a / name, optimize=True)
    # Home-screen icon: the gem on navy, since phones fill transparency with black.
    mark = Image.open(ART / "gem" / "Icon.png").convert("RGB")
    mark.resize((180, 180), Image.LANCZOS).save(a / "apple-touch-icon.png", optimize=True)

    accents = {}
    for name, repo, slug in ADDONS:
        icon = Image.open(ART / "icons" / "Classic - Transparent" / "400" / f"{name}.png").convert("RGBA")
        save_webp(icon, a / "icons" / f"{slug}.webp", 256)
        accents[name] = accent(icon)
        ban = Image.open(ART / "cf" / "art" / "out" / f"banner-{repo}.png").convert("RGBA")
        sizes[f"banner-{slug}"] = save_webp(ban, a / "banners" / f"{slug}.webp")
        ban.save(a / "banners" / f"{slug}.png", optimize=True)   # for link previews

    # The Baz Addons mark, at twice its largest on-screen size for sharp screens.
    make_art.gem(96).save(a / "gem.png", optimize=True)

    shots = {}
    for url, src in LOCAL_SHOTS.items():
        im = Image.open(src).convert("RGBA")
        name = src.stem + ".webp"
        shots[url] = ("/assets/shots/" + name, save_webp(im, a / "shots" / name, 1200))
    for scene in ("Azeroth", "Stormwind", "Ironforge", "Windowed"):
        src = ART / "BazMap-images" / f"BazMap-{scene}.png"
        save_webp(Image.open(src).convert("RGB"), a / "shots" / f"bazmap-{scene.lower()}.webp", 1920, q=91)
    for scene in ("Character", "Quests", "Mounts"):
        src = ART / "cf" / "BazUI-gallery" / f"{scene}.jpg"
        save_webp(Image.open(src).convert("RGB"), a / "shots" / f"bazui-{scene.lower()}.webp", 1920, q=91)
    for scene in ("Local catches", "Lifetime haul", "Compact mode"):
        src = ART / "cf" / "BazFish" / f"{scene}.png"
        key = scene.lower().replace(" ", "-")
        save_webp(Image.open(src).convert("RGB"), a / "shots" / f"bazfish-{key}.webp", 1200, q=91)
    return sizes, accents, shots


def releases():
    info = {}
    for name, repo, slug in ADDONS:
        try:
            out = subprocess.run(
                ["gh", "api", f"repos/BazAddons/{repo}/releases/latest", "--jq", "[.tag_name,.published_at]"],
                capture_output=True, text=True, timeout=20)
            tag, when = json.loads(out.stdout)
            d = datetime.datetime.fromisoformat(when.replace("Z", "+00:00"))
            info[name] = (tag, nice_date(d))
        except Exception:
            info[name] = None
    return info


def nice_date(d):
    return f"{d:%B} {d.day}, {d.year}"


# ---------------------------------------------------------------- markdown

def body_html(md_text, shots):
    for url, (local, _) in shots.items():
        md_text = md_text.replace(url, local)
    out = markdown.markdown(md_text, extensions=["tables", "toc"],
                            extension_configs={"toc": {"permalink": False}})

    # Paragraphs that are only an image become screenshots you can open.
    def shot(m):
        alt, src = m.group(1), m.group(2)
        return (f'<figure class="shot reveal"><button class="shot-open" aria-label="Enlarge {alt}">'
                f'<img src="{src}" alt="{alt}" loading="lazy"></button><figcaption>{alt}</figcaption></figure>')
    out = re.sub(r'<p><img alt="([^"]*)" src="([^"]*)" ?/?></p>', shot, out)

    # "**102 songs** · **24 shows**" lines become counters.
    def stats(m):
        items = re.findall(r"<strong>(\d+) ([^<]+)</strong>", m.group(0))
        tiles = "".join(f'<div class="stat"><span class="stat-n" data-count="{n}">{n}</span>'
                        f'<span class="stat-l">{html.escape(l)}</span></div>' for n, l in items)
        return f'<div class="stats reveal">{tiles}</div>'
    out = re.sub(r"<p>(<strong>\d+ [^<]+</strong>\s*·\s*)+<strong>\d+ [^<]+</strong></p>", stats, out)

    # Slash commands copy when you click them.
    out = re.sub(r"<code>(/[^<]+)</code>",
                 lambda m: f'<button class="cmd" data-copy="{m.group(1)}"><code>{m.group(1)}</code></button>', out)

    # Color names in the cast bar table get a swatch.
    for word, col in SWATCH.items():
        out = out.replace(f"<td><strong>{word}</strong></td>",
                          f'<td><span class="swatch" style="--c:{col}"></span><strong>{word}</strong></td>')

    out = out.replace("<table>", '<div class="table-wrap reveal"><table>').replace("</table>", "</table></div>")
    out = re.sub(r"<h2 id=", '<h2 class="reveal" id=', out)
    out = re.sub(r"<p>", '<p class="reveal">', out)
    return out


def toc(body):
    return re.findall(r'<h2 class="reveal" id="([^"]+)">(.*?)</h2>', body)


# ---------------------------------------------------------------- layout

FONTS = ('<link rel="preconnect" href="https://fonts.googleapis.com">'
         '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
         '<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">')


def page(title, desc, path, body, image="/assets/banners/baztip.png", cls=""):
    url = SITE + path
    radio = (STATIC / "radio" / "schedule.json").is_file()
    radio_bar = (STATIC / "radio-bar.html").read_text(encoding="utf-8") if radio else ""
    radio_assets = ('<link rel="stylesheet" href="/radio.css">\n'
                    '<script src="/radio.js" defer></script>') if radio else ""
    if path == "/addons/wow-fm/":
        radio_assets += '\n<link rel="stylesheet" href="/assets/stations.css">'
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}{image}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#070a14">
<link rel="icon" href="/assets/favicon-32.png" sizes="32x32">
<link rel="icon" href="/assets/favicon.png" sizes="64x64">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
{FONTS}
<link rel="stylesheet" href="/site.css">
<script src="/site.js" defer></script>
{radio_assets}
</head>
<body class="{cls}">
<a class="skip" href="#main">Skip to content</a>
<header class="nav{' radio-docked' if radio else ''}">
  <a class="nav-brand" href="/" aria-label="Baz Addons home"><img src="/assets/logo-sm.webp" alt="" width="104" height="69"></a>
  <nav class="nav-links">
    <a href="/#addons">Addons</a>
    <a href="{CF_AUTHOR}" target="_blank" rel="noopener">CurseForge</a>
    <a href="https://addons.wago.io/user/Baz4k" target="_blank" rel="noopener">Wago</a>
    <a href="{GITHUB}" target="_blank" rel="noopener">GitHub</a>
    <a href="{DISCORD}" target="_blank" rel="noopener">Discord</a>
  </nav>
  {radio_bar}
</header>
<main id="main">
{body}
</main>
<footer class="foot">
  <div class="divider" aria-hidden="true"><span></span><img src="/assets/gem.png" alt=""><span></span></div>
  <img class="foot-logo" src="/assets/logo-sm.webp" alt="Baz Addons" width="130" height="86" loading="lazy">
  <p class="foot-links"><a href="/#addons">Addons</a><a href="{CF_AUTHOR}" target="_blank" rel="noopener">CurseForge</a><a href="{GITHUB}" target="_blank" rel="noopener">GitHub</a><a href="{DISCORD}" target="_blank" rel="noopener">Discord</a></p>
  <p class="foot-fine">World of Warcraft is a trademark of Blizzard Entertainment. Baz Addons isn't made by or affiliated with Blizzard.</p>
</footer>
<div class="lightbox" hidden><button class="lightbox-close" aria-label="Close">&times;</button><img alt=""></div>
</body>
</html>
"""


def divider(extra=""):
    return f'<div class="divider reveal {extra}" aria-hidden="true"><span></span><img src="/assets/gem.png" alt=""><span></span></div>'


def card(name, slug, tagline, col, i, small=False):
    cls = "card card-sm" if small else "card"
    return f"""<a class="{cls} reveal" href="/addons/{slug}/" style="--accent:{col};--i:{i}">
  <span class="card-glare" aria-hidden="true"></span>
  <img class="card-icon" src="/assets/icons/{slug}.webp" alt="" width="112" height="112" loading="lazy">
  <span class="card-name">{html.escape(name)}</span>
{'' if small else f'  <span class="card-tag">{html.escape(tagline)}</span><span class="card-more">Take a look <i aria-hidden="true">&rarr;</i></span>'}
</a>"""


def home(accents, shots):
    cards = "\n".join(card(n, s, PAGES[n][0], accents[n], i) for i, (n, r, s) in enumerate(ADDONS) if r != "WoWFM")
    studio = shots[next(u for u in shots if "studio-bar" in u)][0]
    bars = "".join(f'<i style="--d:{(i * 37) % 11 / 10:.1f}s"></i>' for i in range(14))
    body = f"""
<section class="hero">
  <canvas class="embers" aria-hidden="true"></canvas>
  <div class="hero-inner">
    <h1 class="sr-only">Baz Addons</h1>
    <div class="hero-logo"><img src="/assets/logo.webp" alt="Baz Addons" width="1100" height="733" fetchpriority="high"><span class="shine" aria-hidden="true"></span></div>
    <p class="hero-lead">World of Warcraft addons that feel like they shipped with the game.</p>
    <p class="hero-sub">Custom-built for WoW Forever.</p>
    <div class="hero-cta">
      <a class="btn btn-gold" href="#addons">See the addons</a>
      <a class="btn btn-ghost" href="{GITHUB}" target="_blank" rel="noopener">GitHub</a>
    </div>
  </div>
  <a class="hero-scroll" href="#addons" aria-label="Scroll to the addons"><span></span></a>
</section>

<section class="addons" id="addons">
  <h2 class="title reveal">The addons</h2>
  {divider()}
  <div class="grid">
{cards}
  </div>
</section>

<section class="spotlight">
  <div class="spot-text reveal">
    <p class="eyebrow">WoW FM</p>
    <h2 class="title left">Eight stations. One Azeroth.</h2>
    <p>Listen to eight Azeroth radio stations in the player above, or install WoW FM to take them into the game. Put it on while you fish, quest, or ride across the Barrens.</p>
    <div class="spot-actions">
      <div class="eq" aria-hidden="true">{bars}</div>
      <a class="btn btn-gold" href="/addons/wow-fm/#station-downloads">Station downloads</a>
    </div>
  </div>
  <div class="spot-art reveal"><img src="{studio}" alt="The WoW FM Studio bar" loading="lazy">
    <div class="spot-actions spot-desktop-actions">
      <div class="eq" aria-hidden="true">{bars}</div>
      <a class="btn btn-gold" href="/addons/wow-fm/#station-downloads">Station downloads</a>
    </div>
  </div>
</section>

<section class="about">
  {divider()}
  <h2 class="title reveal">Made to fit in</h2>
  <p class="reveal">I build every addon out of the game's own frames and art wherever I can, so they look like they belong, and every click does what you'd expect.</p>
  <p class="reveal">Everything is free and open source under the MIT license. If something breaks or you have an idea, open an issue on the addon's GitHub page and I'll take a look.</p>
</section>
"""
    return page("Baz Addons: World of Warcraft addons for WoW Forever",
                "World of Warcraft addons for WoW Forever that look like part of the game. Free and open source.",
                "/", body, image="/assets/banners/wow-fm.png", cls="home")


# Verified CurseForge builds cover cases where GitHub release data lags.
RELEASE_FALLBACKS = {
    "BazBags": "v082",
    "BazBars": "v075",
    "BazChat": "v011",
    "BazDPS": "v001",
    "BazFish": "v001",
    "BazGPS": "v017",
    "BazLoot": "v004",
    "BazMap": "v007",
    "BazPlates": "v006",
    "BazQuest": "v005",
    "BazTip": "v004",
    "BazUI": "v003",
    "WoWFM": "v017"
}
GALLERY_SHOTS = {
    "bazbags": [
        "/assets/shots/cf-bazbags.jpg",
        "Consumables, equipment, and crafting materials in one backpack window."
    ],
    "bazbars": [
        "/assets/shots/cf-bazbars.jpg",
        "Move and arrange your action bars alongside the rest of your UI."
    ],
    "bazchat": [
        "/assets/shots/cf-bazchat.png",
        "The General tab with timestamps, color-coded messages, and a Copy button."
    ],
    "bazloot": [
        "/assets/shots/cf-bazloot.png",
        "Three stacked loot alerts, each with its own icon and item name."
    ],
    "bazplates": [
        "/assets/shots/cf-bazplates.png",
        "A gold marker and border highlight the targeted Mountain Boar."
    ],
    "bazquest": [
        "/assets/shots/cf-bazquest.jpg",
        "The Quest Journal shows overall progress and a breakdown by zone with QuestieDB."
    ],
    "baztip": [
        "/assets/shots/cf-baztip.png",
        "A Conjured Fresh Water tooltip showing its effect, required level, and auction value."
    ]
}


def gallery_html(slug):
    shot = GALLERY_SHOTS.get(slug)
    if not shot:
        return ""
    src, caption = map(html.escape, shot)
    return (f'<figure class="shot reveal"><button class="shot-open" aria-label="Enlarge {caption}">'
            f'<img src="{src}" alt="{caption}" loading="lazy" decoding="async"></button>'
            f'<figcaption>{caption}</figcaption></figure>')


def station_downloads():
    packs = json.loads((HERE / "content/wow-fm-stations.json").read_text(encoding="utf-8"))
    links = []
    for pack in packs:
        url = f"{GITHUB}/bazaddons.com/releases/download/{pack['tag']}/{pack['file']}"
        name = html.escape(pack['name'])
        size = f"{pack['bytes'] / 1048576:.1f} MiB"
        links.append(f"""<a class="station-zip" href="{url}" aria-label="Download {name} ZIP, {size}">
  <img src="/assets/radio-stations/{pack['icon']}.jpg" width="42" height="42" alt="">
  <span><strong>{name}</strong><small>{html.escape(pack['dial'])} · {html.escape(pack['genre'])}</small></span>
  <span class="zip-action"><b>↓ ZIP</b><small>{size}</small></span>
</a>""")
    return '<div class="station-list">' + "\n".join(links) + '</div>'



def addon_page(name, repo, slug, accents, sizes, shots, rel):
    tagline, hero, md_body = PAGES[name]
    md = (hero + "\n\n" if hero else "") + md_body
    override = HERE / "content" / f"{slug}.md"
    if override.is_file():
        md = override.read_text(encoding="utf-8")
    body = body_html(md, shots)
    if slug == "wow-fm":
        body = body.replace("<!-- station-downloads -->", station_downloads())
    if slug in GALLERY_SHOTS:
        i = body.find("</p>") + 4
        body = body[:i] + "\n" + gallery_html(slug) + body[i:]
    contents = toc(body)
    first = re.sub("<[^>]+>", "", re.search(r"<p[^>]*>(.*?)</p>", body, re.S).group(1))
    w, h = sizes[f"banner-{slug}"]
    pills = []
    tag, when = rel.get(name) or ("", "")
    match = re.fullmatch(r"v?(\d+)", tag, re.I)
    fallback = RELEASE_FALLBACKS[repo]
    if not match or int(match[1]) < int(fallback[1:]):
        tag = fallback
        when = {"wow-fm": "December 28, 2026", "bazmap": "December 23, 2026", "bazui": "December 24, 2026",
                "bazfish": "December 25, 2026", "bazdps": "December 23, 2026"}.get(slug, "December 17, 2026")
    else:
        tag = "v" + match[1]
    pills.append(f'<span class="pill pill-gold" data-release-repo="{html.escape(repo)}">{html.escape(tag)}</span>')
    pills.append(f'<span class="pill" data-release-date>Updated {html.escape(when)}</span>')
    pills += ['<span class="pill pill-forever">Forever 1.60.1</span>',
              '<span class="pill">MIT license</span>']
    pills.append(f'<a class="pill pill-discord" href="{DISCORD}" target="_blank" rel="noopener">Join Discord</a>')
    pills.append(f'<a class="pill pill-forever" href="/addons/{slug}/ideas/">Feature ideas &amp; voting</a>')
    toc_html = "".join(f'<a href="#{i}">{t}</a>' for i, t in contents)
    others = "\n".join(card(n, s, "", accents[n], k, small=True)
                       for k, (n, r, s) in enumerate([a for a in ADDONS if a[0] != name]))
    primary, store = cf.CF + slug, "CurseForge"
    alternate, provider = (WAGO + slug, "Wago")
    if slug in ("bazmap", "bazui"):
        alternate, provider = (f"{GITHUB}/{repo}/releases/latest", "GitHub")
    if slug == "wow-fm":
        alternate = None
    if slug == "bazfish":
        alternate = None
    if slug == "bazdps":
        primary, store = f"{GITHUB}/{repo}/releases/latest", "GitHub"
        alternate = None
    page_body = f"""
<section class="addon-hero" style="--accent:{accents[name]}">
  <div class="banner reveal">
    <img src="/assets/banners/{slug}.webp" alt="{html.escape(name)}. {html.escape(tagline)}" width="{w}" height="{h}" fetchpriority="high">
    <span class="shine" aria-hidden="true" style="--mask:url(/assets/banners/{slug}.webp)"></span>
  </div>
  <div class="pills reveal">{''.join(pills)}</div>
  <div class="hero-cta reveal">
    <a class="btn btn-gold" href="{primary}" target="_blank" rel="noopener">{'Get the receiver' if slug == 'wow-fm' else 'Get it on ' + store}</a>{'<a class="btn btn-ghost" href="#station-downloads">Station ZIPs</a>' if slug == "wow-fm" else ''}
{f'    <a class="btn btn-ghost" href="{alternate}" target="_blank" rel="noopener">Get it on {provider}</a>' if alternate else ''}
{'<a class="btn btn-ghost" href="#optional-hd-maps">HD Maps</a>' if slug == "bazmap" else ''}
{f'    <a class="btn btn-ghost" href="https://github.com/BazAddons/{repo}" target="_blank" rel="noopener">Source on GitHub</a>' if store != 'GitHub' and provider != 'GitHub' else ''}
  </div>
  {divider()}
</section>

<div class="addon-layout">
  <article class="prose">
{body}
    <p class="issue reveal"><a href="/addons/{slug}/ideas/">Suggest a feature or upvote ideas</a> · Found a bug? <a href="https://github.com/BazAddons/{repo}/issues" target="_blank" rel="noopener">Let me know on GitHub.</a></p>
  </article>
  <aside class="toc" aria-label="On this page">
    <p class="toc-title">On this page</p>
    {toc_html}
    <a class="btn btn-gold btn-sm" href="{primary}" target="_blank" rel="noopener">Download</a>
{f'    <a class="btn btn-ghost btn-sm" href="{alternate}" target="_blank" rel="noopener">{provider} download</a>' if alternate else ''}
  </aside>
</div>

<section class="more">
  {divider()}
  <h2 class="title reveal">More from Baz Addons</h2>
  <div class="grid grid-sm">
{others}
  </div>
</section>
"""
    return page(f"{name}: {tagline} | Baz Addons", first[:155], f"/addons/{slug}/",
                page_body, image=f"/assets/banners/{slug}.png", cls="addon")


def not_found():
    body = f"""
<section class="lost">
  <h1 class="title">You've wandered off the map</h1>
  {divider()}
  <p>That page isn't here anymore. The addons are all on the home page.</p>
  <a class="btn btn-gold" href="/#addons">Back to the addons</a>
</section>"""
    return page("Page not found | Baz Addons", "That page isn't here anymore.", "/404", body, cls="lost-page")


def write_board(name, repo, slug):
    path = f"/addons/{slug}/ideas/"
    body = board_body(name, repo, slug, ADDONS, divider)
    output = page(f"{name} Feature Ideas | Baz Addons", f"Suggest features and vote on ideas for {name}.",
                  path, body, image=f"/assets/banners/{slug}.png", cls="ideas-page")
    assets = '<link rel="stylesheet" href="/ideas.css">\n<script src="/ideas.js" defer></script>'
    dest = OUT / path.strip("/")
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "index.html").write_text(output.replace("</head>", assets + "</head>"), encoding="utf-8")


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    sizes, accents, shots = build_assets()
    rel = releases()
    shutil.copytree(STATIC, OUT, dirs_exist_ok=True, ignore=shutil.ignore_patterns("radio-bar.html"))

    (OUT / "index.html").write_text(home(accents, shots), encoding="utf-8")
    for name, repo, slug in ADDONS:
        write_board(name, repo, slug)
        d = OUT / "addons" / slug
        d.mkdir(parents=True, exist_ok=True)
        (d / "index.html").write_text(addon_page(name, repo, slug, accents, sizes, shots, rel), encoding="utf-8")
    (OUT / "404.html").write_text(not_found(), encoding="utf-8")

    # Cloudflare Pages extras.
    redirects = [f"/addons/{p}/* / 301" for p in OLD_PATHS] + [f"/addons/{p} / 301" for p in OLD_PATHS]
    redirects += ["/sample-page/* / 301", "/addons / 301", "/addons/ / 301"]
    (OUT / "_redirects").write_text("\n".join(redirects) + "\n", encoding="utf-8")
    (OUT / "_headers").write_text(
        "/assets/*\n  Cache-Control: public, max-age=604800\n"
        "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n",
        encoding="utf-8")
    urls = ["/"] + [f"/addons/{s}/" for _, _, s in ADDONS]
    urls += [f"/addons/{s}/ideas/" for _, _, s in ADDONS]
    today = datetime.date.today().isoformat()
    (OUT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"  <url><loc>{SITE}{u}</loc><lastmod>{today}</lastmod></url>\n" for u in urls)
        + "</urlset>\n", encoding="utf-8")
    (OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {SITE}/sitemap.xml\n", encoding="utf-8")
    version_assets()
    print("built", len(urls), "pages;", "releases:", {k: (v[0] if v else None) for k, v in rel.items()})


def version_assets():
    """Tag every link to a local file with a short hash of that file, like
    /assets/gem.png?v=1a2b3c4d. Browsers and Cloudflare cache assets for a week,
    so a changed file needs a new address to show up straight away."""
    import hashlib
    tags = {}

    def tag(path):
        if path not in tags:
            f = OUT / path
            tags[path] = hashlib.md5(f.read_bytes()).hexdigest()[:8] if f.is_file() else None
        return tags[path]

    def sub(m):
        v = tag(m.group(2))
        return f"{m.group(1)}/{m.group(2)}?v={v}" if v else m.group(0)

    pat = re.compile(r'((?:src|href)="|url\()/((?:assets/[^"?)\s]+)|site\.css|site\.js|radio\.css|radio\.js|ideas\.css|ideas\.js)(?=[")])')
    for f in [OUT / "site.css", *OUT.rglob("*.html")]:   # CSS first, so its own tag covers its tags
        f.write_text(pat.sub(sub, f.read_text(encoding="utf-8")), encoding="utf-8")


def make_preview():
    """A copy of public/ with relative links, so it works from any folder
    (a private claude.ai artifact, or straight off the disk)."""
    prev = HERE / "preview"
    if prev.exists():
        shutil.rmtree(prev)
    shutil.copytree(OUT, prev, ignore=shutil.ignore_patterns("_redirects", "_headers", "sitemap.xml", "robots.txt"))
    css = prev / "site.css"
    css.write_text(css.read_text(encoding="utf-8").replace("url(/assets/", "url(assets/"), encoding="utf-8")
    for f in prev.rglob("*.html"):
        p = "../" * (len(f.relative_to(prev).parts) - 1)
        t = f.read_text(encoding="utf-8")
        t = re.sub(r'href="/(#[^"]*)?"', lambda m: f'href="{p}index.html{m.group(1) or ""}"', t)
        t = re.sub(r'href="/addons/([^"/]+)/"', rf'href="{p}addons/\1/index.html"', t)
        t = re.sub(r'(href|src)="/(?!/)', rf'\1="{p}', t)
        t = t.replace("url(/assets/", f"url({p}assets/")
        t = t.replace('<meta name="description"',
                      '<meta name="claude:search" content="A preview of the Baz Addons website: World of Warcraft addons '
                      'shown as gold and navy cards, with a page for each addon.">\n<meta name="description"', 1)
        f.write_text(t, encoding="utf-8")
    print("preview at", prev)


if __name__ == "__main__":
    import sys
    main()
    if "--preview" in sys.argv:
        make_preview()
