# Rubizh

**Play: https://sergkarpenko.github.io/rubezh/** — in the browser, nothing to install; desktop, iPad and phone.

[Українською — README.md](README.md)

A single-player turn-based tactics game inspired by X-COM, set in a cyberpunk / technomagic city with steampunk brass.

A crack in the sky over a night megacity — the Rift — lets through Rift probes (demonic drones), and demons land in the streets.

You command Rubizh, a hidden underground node and the city's last line of defense: your sensor grid tracks probes, interceptors (gravi-airships) shoot them down, and your squad of operatives fights the demons on the ground.

## Language

The game speaks Ukrainian and English. On the first launch it picks English if your browser's first language is English, otherwise Ukrainian. Switch any time: **Settings → Мова · Language**, or the **English / Українська** link in the version line of the start screen.
The choice is kept in the browser, outside the save; switching mid-game keeps the game as it is.

## How to play

- **Start.** New Game (difficulty Easy / Normal / Hard, optional seed), Continue (the latest save, including the autosave), Settings (language, sound, music, animation, theme, tutorial), How to Play. Short tutorial cards appear on the first events of a game.
- **Geoscape.** Move time with **+1 tick (30 min)**, **To Event** (stops at the next event) or **+1 Day**. The city has four districts — Port, Spires, Industrial Zone, Slums; each has trust that drops when probes go unanswered and pays a daily subsidy.
- **Operations.** Launch interceptions, probe landing missions and district incidents (rescue, Rift anchor, defense, escort and more) from the Operations panel or by tapping the map.
- **Battle.** Turn-based squad tactics on a 20 × 20 district map: action points, three fire modes, half and full cover, flanking, overwatch, grenades and heavy weapons, fog of war. On touch devices, pinch to zoom and drag to pan.
- **Base.** Build rooms in the underground node: Lab and Forge from day one, then Infirmary, Barracks, Radar Room, Defense Post and more. Technomancers research protocols; the Forge builds weapons, armor and interceptors.
- **Squad.** Operatives have callsigns, biographies and portraits; they gain experience and ranks, choose a role and career branches.
- **Campaign.** Keep the threat below 100 and reach the Rift Gate; after it, more goals open — the Rift Heart, Beyond, Treachery in the City and City Siege — with New Game+.
- **Saves.** Three slots and an autosave in the browser; saves from older versions load.

How to Play in the game (seven tabs with diagrams) explains every rule in full.

## Determinism

All randomness comes from the game seed: the same seed and the same actions give the same result.

## Development

The project is an AI-native SDLC experiment: development is done by agents, the repository is the source of truth. Documentation, decisions (`docs/adr/`) and commit messages are in Ukrainian; see [README.md](README.md), section «Розробка», for commands and structure. Translation: `src/ui/i18n.ts` and dictionaries `src/ui/i18n/{uk,en}/` (ADR-0301); glossary — `docs/design/glossary-en.md`.

```bash
npm install
npm run dev      # local dev server (Vite)
npm test         # all tests (vitest)
npm run build    # production build (dist/)
```

## License

MIT — see [LICENSE](LICENSE).
