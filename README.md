# Tojo Files: Tier List viewer

A static, searchable version of the **Tier List EN** tab from the Tojo Files Google Sheet, built for GitHub Pages.

- **Search** by character name or style (e.g. `ruka`, `ss5`, `erika aoi`)
- **Element filter** (Fire, Thunder, Ice, Light, Dark, Null, Multi). Colors match the sheet's Color Legend.
- **Role filter** (Buffer, Debuffer, Defender, Healer, Utility Support, Devastation, Admiral, Main Damage)
- **Attack type filter** (Slash, Pierce, Strike), from the sheet's "Character's Attack Type" legend
- Toggle between the **LB1 + SS1 Generalized** and **LB3+ All Styles** boards
- Filters are kept in the URL, so filtered views can be shared
- **Track your collection**: press *Edit collection*, then tap the styles you own. Your collection is saved in the browser (`localStorage`) on that device only, and nothing is sent to a server. Filter by *Owned* / *Missing*, and use *Export / Import backup* at the bottom of the page to move it between devices.

No build step: plain HTML, CSS and JS.

## Deploy to GitHub Pages

1. Push this folder to a GitHub repository.
2. Go to **Settings → Pages**, set **Source** to *Deploy from a branch*, then choose `main` and `/ (root)`.

## Preview locally

Open `index.html` in a browser. No server needed.

## Updating the data

The sheet's images come from short-lived links, so the portraits are copied into `img/`. To refresh the data from the sheet:

```sh
pip install pillow
python scripts/update_data.py
```

This rewrites `data/units.js` and `img/`.

Or let GitHub do it: go to **Actions → Update tier data → Run workflow**. The workflow only runs when you start it. It runs the script, commits only if the sheet actually changed, and rebuilds the site. A character's attack type comes from `scripts/weapons.json`. When the sheet adds a new character, add them to the matching list there; until then they show as *Unlisted*.
