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

### Checking the training app

Run these before every push. They use made-up data and a stand-in for GitHub, so nothing real is touched. Give the browser tests a free port.

- `node tests/coach.test.js`, `node tests/advice.test.js`, `node tests/body.test.js`, `node tests/ready.test.js`, `node tests/last.test.js` and `node tests/charts.test.js`: the rules and the calculations.
- `node tests/<name>.test.js 8125` for training, flows, calendar, gym, detail, arrived, reliability, views and phone: the app in a browser.
- `node tests/monkey.test.js 8125`: random taps. Set `TRAINING_SYNC` to the private `sync.py` to include the Garmin job.
- `node tests/judge.js`: compares every number in the charts with the raw data.

The look is in `training/dusk.css`, which comes last: colours of the tiles, letters, layout on a wide screen and the motion. The version before it is commit b41598d, also kept as the branch `light-look`, so `git revert` of the commit that added it brings the light look back.

The readiness score is in `training/ready.js`: our own estimate from sleep, heart rate variability, resting heart rate, training load, tired body parts and the day before, each against the last 30 days. Garmin's own score is not in the Personal API.

`training/views.css` holds the layout of the pages (Today, Body, Plan, Trends, Year, Safety). A card names its pages in `data-v`, and `.xt` marks text that only shows after a tap. `tests/show-all.js` opens everything for the tests.

The coach views (Body, Plan, Year, Safety) are in `training/body.js` and `training/body.css`. The tiredness is an estimate, and the goals for the year are read from `app.coach` in the private data.

The page Last workout is in `training/last.js`: `Last.look()` compares a training with its plan and returns plain values, which
the iPhone widget uses too. Laps and heart rate over time come from `app.garmin.more`, which the Garmin job reads from the
watch file of the newest trainings. `Last.jump()` finds a heart rate that the watch read too low.

The advice of the day is in `training/advice.js`: the rules, their order (`RANK`) and the studies behind them (`STUDIES`).
It is worked out in the browser each time the page is drawn, so it needs no job of its own.

Raise all `?v=` numbers in `training/index.html` together when a css or js file changes.

Logging in on a phone is in `training/phone.js`. "Add phone" shows a code and a link with the access key in the encrypted form that
`store.js` keeps. It opens only with the password, it sits after the `#` so it is never sent to a server, and a newer
login never gets replaced by an older link. `training/qr.js` is qrcode-generator 2.0.4 (MIT), unchanged.
