# Put the app on GitHub Pages and your iPhone

The app is a plain static site: GitHub Pages serves the files exactly as they are in the repo. There is no build step.

## 1. Turn on GitHub Pages (once)

1. On GitHub, open the repo **letsmoveaway-sys/home-meal-planner**.
2. Go to **Settings › Pages** (left sidebar, under "Code and automation").
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Set **Branch** to **main** and the folder to **/ (root)**, then tap **Save**.
5. Wait a minute or two, then refresh the page. It shows **Your site is live at**
   `https://letsmoveaway-sys.github.io/home-meal-planner/`.

The repo must be public for free GitHub Pages.

## 2. Install it on your iPhone

1. Open the link above in **Safari** (it must be Safari for the install to work offline).
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Open it from the new **Meals** icon. It opens full screen like an app.
4. Open it once while online so it saves itself for offline use. After that it works with no signal, for example in the supermarket.

## 3. Build the Reminders Shortcut

Follow [SHORTCUT.md](SHORTCUT.md). The same steps are in the app under **Settings › iPhone Reminders**.

## Updating the app

Every merge to `main` redeploys automatically within a couple of minutes.

Phones keep a cached copy for offline use. When you change any file, also change the `VERSION` line at the top of `sw.js` (for example `hmp-v1` to `hmp-v2`). The phone then picks up the new version the next time the app is opened online, and shows it from the launch after that.

## Your data

Your plan, recipes and prices live in the browser's storage on that device only. They are not in the repo and not on GitHub.

- Use **Settings › Export backup** now and then. On iPhone this saves a `.json` file to the Files app.
- To move to a new phone, export on the old one and **Import backup** on the new one.
- iOS can clear website data for sites you haven't opened in a few weeks. Adding the app to the Home Screen makes this much less likely, but keep a backup.

## Run it on a computer

ES modules don't load from `file://`, so start a small local server in the repo folder:

```
python3 -m http.server 8000
```

then open `http://localhost:8000`. Run the logic tests with `node --test tests/logic.test.mjs` (Node 20 or newer).
