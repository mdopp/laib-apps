# spielhalle

What it does, in one sentence for the family: jedes Spiel, das du dir gewünscht hast, und jedes, das ein
Sprachmodell der Box im Modelltest gebaut hat, zum Selberspielen.

- The Werkstatt's `werkstatt modelltest` sends each scored game (`POST /api/spiel`, its key `SPIELHALLE_KEY`,
  this app's own port 18742); the gallery lists them by game, one card per model (its best run), the best five first, every run behind
  „Alle N Läufe zeigen“ (A-24); nothing is deleted, each run keeps its link; a game plays in a sandboxed frame
  without network (`seiten.go`).
- A game the owner wished for („Bau mir ein Spiel …“, owner 2026-12-14, Q4 option A) comes the same way
  (`werkstatt spiel ablegen` in laib's Werkstatt, after the game's own play test): `suite: "wunsch"`, id
  `wunsch/wunsch-<aufgabe>-1`, a plain `titel` (required, ≤ 80 characters) and optionally the owner's `wunsch`
  (≤ 300), no points. The gallery shows these first under „Gewünscht“, one card per title (its newest build), the newest first; sent again, the new version
  replaces the old (A-20, A-21).
- A voxel world's agents call `./agent` (laib `werkstatt/modelltest/suiten/spiele.py`, the contract); the frame's
  shim hands the call to the player page, which posts it here; `agent.go` asks the household model that is
  already loaded, alongside the Bote and the voice (owner 2026-12-10, option A: „fragt das Haushaltsmodell mit,
  blockiert nichts“). It never takes the model lease, and answers the default move `halten` at once whenever the
  household model is not free (a lease stands, it is loading or not loaded, another game's call is open, slow,
  over the limits).
- An agent learns within a game: the request may carry the game's rules (`regeln`, plain text, ≤ 500 characters) and
  up to three lessons the side wrote before (`merksaetze`, each ≤ 120 characters, plain text); the answer may carry
  a new one (`merksatz`), dropped when longer or not plain text. A game's `localStorage` (an opaque origin has none)
  is the player page's copy on this device, under the game's own key, at most 16 KB (A-15, A-16).
- Code: `main.go`, `speicher.go`, `seiten.go`, `agent.go`; tests: `go test ./...`.
- Image: `ghcr.io/mdopp/spielhalle`, built by CI on every push to main.
- Laib template: `../../templates/spielhalle/` (route `<sites.host>.<domain>/spielhalle/`, the family).
