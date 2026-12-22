# filipryska2001.github.io

Forwarding pages, plus one small app in `training/`. The real site is [Study Greenhouse](https://github.com/filipryska2001/study-greenhouse).

- `ruc-finance-lab/` keeps the old link (filipryska2001.github.io/ruc-finance-lab/, from before the rename) working.
  It sends people to the site, and once the site has its own domain it also carries their saved progress
  across (progress is saved per web address). See the comments in `ruc-finance-lab/move.js`.
- `index.html` sends the bare address to the site.
- `training/` is separate: a private training dashboard. Its code holds no personal data. It reads and saves
  `data.json` in the private repository `training-data`, after a login with an access key and a password.

On domain day: set `HOME` in `ruc-finance-lab/move.js` and the two links in `ruc-finance-lab/index.html`
and `index.html` to the new domain.

The mountain photo in `training/` is "Sharp mountain ridge against blue sky" by Giovanni Corte, released under CC0
([source](https://commons.wikimedia.org/wiki/File:Sharp_mountain_ridge_against_blue_sky_(Unsplash).jpg)).
