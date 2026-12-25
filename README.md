# Fuseline

A round-based team shooter for you, a friend and bots. One team plants the charge at site A or B, the other stops them.
One map, 8 agents, 17 guns. Made for weak laptops.

## Play (Windows)

1. Download **Fuseline.zip** from this repository's Releases page and choose *Extract all*.
2. Open **Fuseline.exe**. If Windows shows "Windows protected your PC": *More info*, then *Run anyway*.
3. Press **Create game**, then **Create online link**, and send the link to your friend.
4. Your friend pastes the link on the first screen and presses **Join**, or opens it in Chrome or Edge.
5. Press **Start match**. Bots fill the empty places.

## Keys

| Key | Does |
|---|---|
| WASD, Space, Shift, C or Ctrl | Move, jump, walk silently, crouch |
| Left / right mouse | Fire / aim |
| R, G, 1 2 3 4 | Reload, drop weapon, switch weapon |
| Q, E, V, X | Abilities (X is the ultimate) |
| F | Plant, defuse, pick up |
| B, Tab, M | Shop, scoreboard, big map |
| Z, middle mouse, Enter | Order bots, mark a spot, chat |
| Esc, F11 | Menu and settings, fullscreen on or off |

## Run from source

Needs [Node.js](https://nodejs.org).

```
npm install
npm start
```

`npm run server` plays it in the browser instead.

## Third-party parts

three.js (MIT), ws (MIT), Electron (MIT), and the Barlow and Big Shoulders fonts (OFL). License texts are next to the files
in `client/vendor` and `client/assets/fonts`.
