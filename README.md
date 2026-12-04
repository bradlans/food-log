# Food Log

A personal, phone-first food log and recipe box aimed at lowering LDL: it tracks **saturated fat** and **fiber** (plus soluble fiber, calories, protein).

**App:** <https://bradlans.github.io/food-log/> · **Data:** private repo `bradlans/food-log-data`

- Log a meal in seconds: one-tap favorites (hold for ½×, 2×…), a photo, or a quick text line. Meals are auto-tagged breakfast / lunch / dinner / snack by time.
- No nutrition lookups while eating. Photos and text are saved as **pending**; later you tell Claude “check my food log” and it estimates everything in one batch and writes it back.
- Day view with sat-fat and fiber rings against your goals (≤ 15 g, ≥ 30 g), per-entry notes and a daily summary from Claude.
- Recipe box: paste or share a recipe URL (schema.org Recipe import), edit or write recipes by hand, servings scaler, checkable ingredients, cooking mode that keeps the screen on, tags, search, favorites, Paprika import, a cholesterol-friendly rating with swaps once analyzed, and “Log a serving”.
- Works offline: changes queue on the phone and sync when you're back online.

## Phone setup (once)

1. Create a token: GitHub → Settings → Developer settings → **Fine-grained tokens** → *Generate new token* (<https://github.com/settings/personal-access-tokens/new>)
   - Name: `Food Log phone` · Expiration: 1 year
   - Repository access: **Only select repositories** → `food-log-data`
   - Permissions → Repository permissions → **Contents: Read and write** and **Actions: Read and write** (the second is for the *Ask Claude* button)
2. On the phone, open <https://bradlans.github.io/food-log/> in Chrome, paste the token, tap **Connect**.
3. Chrome menu ⋮ → **Add to Home screen** / **Install app**. Once installed, *Share* on any recipe page in Chrome lists **Food Log**, which saves the recipe.
4. For sites that block automatic imports (Allrecipes and friends), set up the **Save to Food Log** bookmark: *More → Save recipes from Chrome* has a copy button and the steps. On a recipe page, type `Save to Food Log` in the address bar and tap the bookmark; it reads the recipe from the page you have open and saves it.

The token is stored only in that phone's browser storage. Tap *More → Disconnect* to remove it.

## Ask Claude button

The app's **Ask Claude** button starts the data repo's *Claude review* GitHub Action, which runs Claude Code on the same batch review as “check my food log” and pushes the results; the app follows the run and refreshes when it's done. It never runs on its own. One-time setup: give the phone's token **Actions: Read and write**, and add the repository secret `CLAUDE_CODE_OAUTH_TOKEN` (made with `claude setup-token`) to `food-log-data`.

## How it works

Static site (no build step, no server). Every change is a git commit to the private data repo through the GitHub API, so the data is plain JSON + JPEG files that Claude can read and update. See the data repo README for the file layout and the batch-review steps.

```
index.html, css/app.css, sw.js, manifest.webmanifest
js/app.js         routing, tab bar, share target
js/store.js       offline outbox + sync (one commit per flush, retries on conflicts)
js/gh.js          GitHub Git Data API client
js/mock.js        demo mode (fake repo in the browser)
js/actions.js     logging, favorites, recipes, Paprika import, bookmark clips
js/clip.js        the Save to Food Log bookmark (code + decoding)
js/recipeParse.js copy of the data repo's tools/recipe-parse.mjs
js/views/*.js     screens
```

Local preview: `python -m http.server 5173` in this folder, then open <http://localhost:5173> (the service worker is skipped on localhost). Demo mode needs no token.

After changing files, bump `VERSION` in `sw.js` so phones pick up the new version.
