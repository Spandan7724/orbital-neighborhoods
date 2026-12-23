# Orbital Neighborhoods

Everything catalogued in orbit around Earth. Drag the timeline back from today and the sky empties to Sputnik. Switch to Live to see what is over your city now, or make a poster of the sky on the day you were born.

    npm install
    npm run data     # download catalogues (cached) and pack them into public/data
    npm run dev      # develop
    npm test         # needs npm run data first
    npm run build    # static site in dist/

## How it works

- `scripts/fetch-data.mjs` downloads GCAT and CelesTrak files into `data-cache/`. Each file is refetched at most every 12 to 20 hours, and a failed download keeps the last good copy. Run it once a day at most.
- `scripts/build-data.mjs` merges them. An object appears on its separation date, not its launch date, and disappears at the end of its last phase. It refuses to write files that fail its sanity checks.
- `src/orbit.js` holds the orbit maths twice, in GLSL for drawing and JS for picking. Change both together.
- `src/live.js` and `src/live-worker.js` run SGP4 once a second off the main thread; the shader fills in between. `src/observe.js` works out what is above a place and when things pass over.
- `src/lenses.js` defines the colour lenses, `src/timeline.js` draws the chart, `src/poster.js` draws posters.
- `src/sky.js` renders, `src/main.js` runs time and interaction, `src/moments.js` holds the key moments.
- A link ending `?born=1995-08-14` opens the poster for that date.

## What is approximate

Catalogues give the height and tilt of old orbits, but not which way they faced or where the object was along them. Those are invented, consistently, for anything without current elements. Everything from one launch or break-up starts in one plane and fans out to its present position. Today's tracked objects are within about 30 km of SGP4 for 95% of a sample of working satellites.

## Credits

- GCAT, Jonathan C. McDowell, <https://planet4589.org/space/gcat/>, CC BY 4.0, adapted.
- Current elements: CelesTrak, <https://celestrak.org/>.
- Earth at night: NASA Black Marble 2016. Earth by day: NASA Blue Marble, via the three.js examples.
- Cities: Natural Earth, public domain.
- Mona Sans, SIL Open Font License.

## Putting it online

The site is static files, served by Cloudflare Workers with no Worker script. The [`cf` command line](https://developers.cloudflare.com/cf/) uploads `dist/` using the name in `cloudflare.config.ts`. By hand:

    npx cf auth login
    npm run data && npm run deploy

`.github/workflows/deploy.yml` does the same every day, and on every push to `main`. It needs two repository secrets, `CLOUDFLARE_API_TOKEN` (use the "Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`, and stays off until you set the repository variable `DEPLOY` to `true`. The refresh runs on GitHub because it reads about 50 MB of catalogues, far more work than the 10 ms of CPU a free Cloudflare cron job gets.

Paths are relative, so `dist/` also works on GitHub Pages or any other static host. `public/_headers` only applies on Cloudflare.
