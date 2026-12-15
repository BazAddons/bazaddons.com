# bazaddons.com

The website for my World of Warcraft addons.

`build_site.py` builds the site into `public/`, which Cloudflare Pages serves as is. It reads the art and page text from the other folders on my machine, so `public/` is committed rather than built on Cloudflare.

```
python build_site.py
```
