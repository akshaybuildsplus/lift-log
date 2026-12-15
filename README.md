# Lift log

A small, offline-first workout tracker for a weekly split (by default **Legs A, Push, Legs B, Pull**). It is a single-page web app you install to your phone's Home Screen. No account, no server, no tracking: your data stays on your device.

![Lift log icon](icons/icon-192.png)

## Features

Clean light and dark themes that follow your phone, condensed display type, and a floating tab bar. Fonts are bundled so it looks the same offline.

- **Weekly checklist:** see which of your sessions are done this week, in any order, and get a suggestion for what's left.
- **Remembers your weights:** each set is pre-filled with the weight from your last session, with last time's reps as a hint.
- **Automatic progression:** hit the top of your rep range on every set and the next session starts one weight jump heavier (2.5 kg by default).
- **Notes per exercise:** seat height, grip, how it felt. The last note carries over to the next session.
- **Personal records:** heaviest set and estimated 1-rep max (Epley) for every lift, new PRs on the finish screen, and a per-lift history.
- **Swap by feel:** log how you feel (Strong / Normal / Tired / Sore) and swap any exercise for an alternative from your plan or any exercise you type. You can make a swap the new default.
- **Rest timer** that starts when you tick a set.
- **Editable plan:** rename workouts, add/reorder exercises, sets, rep targets and swap options.
- **Copy as note:** any workout as a Markdown table, ready for your notes app.
- **Backup / restore** as a JSON file.

## Install on your phone

1. Open the app's GitHub Pages URL in **Safari** (iPhone) or **Chrome** (Android).
2. iPhone: tap **Share → Add to Home Screen**. Android: tap **⋮ → Install app**.
3. Launch it from the icon. It opens full-screen and works offline.

## Your data

Everything is stored in the browser's `localStorage` on your phone. Deleting the Home Screen app or clearing website data deletes your log, so use **Plan → Backup → Download backup** now and then. Restore it with **Restore from file**.

## Run locally

No build step. Serve the folder with any static server:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Tech

Plain HTML, CSS and JavaScript in `index.html`, a web app manifest, and a small service worker (`sw.js`) for offline use. Hosted on GitHub Pages.

## License

MIT
