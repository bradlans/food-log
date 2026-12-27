# Food Log

A personal, phone-first food log and recipe box. You choose what to optimize for (saturated fat, sugar, fiber, soluble fiber, calories, protein); it starts out aimed at lowering LDL with **saturated fat** and **fiber**.

**App:** <https://bradlans.github.io/food-log/> · **Data:** private repo `bradlans/food-log-data`

- Log a meal in seconds: one-tap favorites (hold for ½×, 2×…), a photo, or a quick text line. Meals are auto-tagged breakfast / lunch / dinner / snack by time.
- No nutrition lookups while eating. Photos and text are saved as **pending**; a moment later the review runs by itself, estimates everything in one batch and writes it back (you can also say “check my food log” on your computer).
- **Goals** (Add tab → *Goals*, the Log, or More): pick a preset (Heart health, Calories, Protein, Fiber) or up to three nutrients, and set the daily numbers. The Add tab, log rings, favorites, stats and review notes follow it.
- **Saved foods**: a food you've logged before is filled in right away from `foods.json` in the data repo, with no review. “orange”, “1 orange” and “an Orange” count as the same food. Correct an entry's numbers and those are used next time; *Re-analyze* on an entry gets a fresh estimate.
- **Sugar** is total sugar (fruit and milk included), for foods logged from when it was added on. Recipes and older foods have no sugar number: they show “–”, a total with some missing shows “+”, and stats skip those days for sugar. While sugar is one of your goals, a saved food without a number is reviewed once more when you type it.
- Day view with a ring per goal, per-entry notes and a daily review summary. Any past day can be opened (arrows, swipe or tap the date) to add, edit or delete entries.
- Recipe box: paste or share a recipe URL (schema.org Recipe import), **snap or upload a photo of a recipe** (cookbook page, card, handwriting; one photo per page) and the review turns it into a recipe, edit or write recipes by hand, servings scaler, checkable ingredients, cooking mode that keeps the screen on, tags, search, favorites, Paprika import, a cholesterol-friendly rating with swaps once analyzed, **Suggested changes** (healthier edits you tick and apply with one tap, with Undo; or **Comment first** to say what should or shouldn't change, and the suggestions are revised before you apply), and “Log a serving”.
- Works offline: changes queue on the phone and sync when you're back online.
- **Add** tab (was Favorites): snap, type or log a recipe, plus your favorites. Hold a favorite for a different portion, edit, or **Remove from favorites** (with Undo).
- **Groceries** tab: add items (`2 lb chicken`, or several at once with commas), auto-sorted by aisle, check off, edit amount/note/aisle, remove, clear what's in the cart. **Usual items** are quick-add buttons. On a recipe, tick ingredients and tap **Add to grocery list** (or add them all).
- **Dinners** tab: the week Sunday to Saturday; tap a day to pick a recipe or type a dinner. One button puts the week's ingredients on the grocery list. Recipes also have a **Plan for dinner** button.
- **Share groceries & dinners** (Groceries → share icon, or More): live-shared with someone else, like the hunting map's shared folders. See *Sharing* below.
- **Stats & trends** (More): days you hit each goal, both goals, streaks, daily averages, and a chart per goal with the goal line (tap a bar), for 2 weeks to all time.
- **Food tracking** switch (More): off hides favorites, the log, photos, stats and nutrition, leaving recipes, dinners and groceries. It's per phone.

## Phone setup (once)

1. Create a token: GitHub → Settings → Developer settings → **Fine-grained tokens** → *Generate new token* (<https://github.com/settings/personal-access-tokens/new>)
   - Name: `Food Log phone` · Expiration: 1 year
   - Repository access: **Only select repositories** → `food-log-data`
   - Permissions → Repository permissions → **Contents: Read and write** and **Actions: Read and write** (the second lets the app start the review)
2. On the phone, open <https://bradlans.github.io/food-log/> in Chrome, paste the token, tap **Connect**.
3. Chrome menu ⋮ → **Add to Home screen** / **Install app**. Once installed, *Share* on any recipe page in Chrome lists **Food Log**, which saves the recipe.
4. For sites that block automatic imports (Allrecipes and friends), set up the **Save to Food Log** bookmark: *More → Save recipes from Chrome* has a copy button and the steps. On a recipe page, type `Save to Food Log` in the address bar and tap the bookmark; it reads the recipe from the page you have open and saves it.

The token is stored only in that phone's browser storage. Tap *More → Disconnect* to remove it.

## Automatic review

There is no review button. Whenever something needs estimating (a meal photo or text, a recipe needing nutrition, a recipe photo), the app starts the data repo's review GitHub Action (`claude-review.yml`) about 45 seconds later (5 seconds for a recipe photo), so several adds go in one run. Claude Code runs the same batch review as “check my food log” and pushes the results; the app follows the run and refreshes when it's done. A small status line on Add, Log and More says what's pending and what the review is doing.

- Offline or still uploading: it waits and starts once the changes are up.
- Something added during a run: one more run follows.
- A run fails or can't start (token permission, setup): it tries again the next time the app is opened.
- Items a finished review left pending aren't retried until an app open at least 12 hours later, so a stuck item can't loop.

One-time setup: give the phone's token **Actions: Read and write**, and add the repository secret `CLAUDE_CODE_OAUTH_TOKEN` (made with `claude setup-token`) to `food-log-data`.

## Sharing the grocery list and dinners

Until it's shared, the list is `household.json` in your own data repo. **Share live** moves it to `households/<id>.json` in the private repo `bradlans/food-log-shared`, so the other person never sees your food log.

1. Add `food-log-shared` to your phone's token (GitHub → Fine-grained tokens → the Food Log key → Edit → Repository access). The token stays the same.
2. Groceries → share icon → your name → **Share live**, then **Send the invite**.
3. Make the other person a key from your GitHub account: fine-grained token, **Only select repositories → food-log-shared**, **Contents: Read and write**. Send it privately. This key can't open your food log.
4. They open the invite link, paste the key (the repo is filled in), keep **Just recipes, dinners and groceries** ticked, and tap Join. Recipes they add are saved in the shared repo.
5. To have the same recipe box, turn on **Share recipes too** in the same sheet (on your phone). Your phone then keeps the `recipes/` folders of both repos in step while the app is open: new recipes, edits, photos and deletes go both ways. Meals, favorites and goals are never copied.

Each item, usual item and dinner remembers when it last changed; syncing merges both phones' copies item by item (newest change wins, deletes stick). The list refreshes every 15 s while Groceries or Dinners is open.

## How it works

Static site (no build step, no server). Every change is a git commit to the private data repo through the GitHub API, so the data is plain JSON + JPEG files that Claude can read and update. See the data repo README for the file layout and the batch-review steps.

```
index.html, css/app.css, sw.js, manifest.webmanifest
js/app.js         routing, tab bar, share target
js/store.js       offline outbox + sync (one commit per flush, retries on conflicts)
js/gh.js          GitHub Git Data API client
js/goals.js       the “What are you optimizing for?” sheet
js/foods.js       saved foods: matching what you typed to nutrition you already have
js/mock.js        demo mode (fake repo in the browser)
js/actions.js     logging, favorites, recipes, Paprika import, bookmark clips
js/clip.js        the Save to Food Log bookmark (code + decoding)
js/household.js   grocery list / usual items / dinner plan: one JSON file, merged on sync, shareable
js/shareRecipes.js  two-way recipe sync between your data repo and the shared one
js/plan.js        grocery and dinner sheets (ingredients to list, plan a dinner, share, join)
js/prefs.js       per-phone preferences (food tracking on/off)
js/review.js      automatic review: start/queue the review Action, follow it, status line
js/views/grocery.js, dinners.js, stats.js
js/recipeParse.js copy of the data repo's tools/recipe-parse.mjs
js/views/*.js     screens
```

Local preview: `python -m http.server 5173` in this folder, then open <http://localhost:5173> (the service worker is skipped on localhost). Demo mode needs no token.

After changing files, bump `VERSION` in `sw.js` so phones pick up the new version.
