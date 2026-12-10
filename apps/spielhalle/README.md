# spielhalle

What it does, in one sentence for the family: jedes Spiel, das ein Sprachmodell der Box im Modelltest gebaut hat,
zum Selberspielen.

- The Werkstatt's `werkstatt modelltest` sends each scored game (`POST /api/spiel`, its key `SPIELHALLE_KEY`,
  this app's own port 18742); the gallery lists them by game, the best first; a game plays in a sandboxed frame
  without network (`seiten.go`).
- A voxel world's agents call `./agent` (laib `werkstatt/modelltest/suiten/spiele.py`, the contract); the frame's
  shim hands the call to the player page, which posts it here; `agent.go` asks the household model that is
  already loaded, alongside the Bote and the voice (owner 2026-12-10, option A: „fragt das Haushaltsmodell mit,
  blockiert nichts“). It never takes the model lease, and answers the default move `halten` at once whenever the
  household model is not free (a lease stands, it is loading or not loaded, another game's call is open, slow,
  over the limits).
- Code: `main.go`, `speicher.go`, `seiten.go`, `agent.go`; tests: `go test ./...`.
- Image: `ghcr.io/mdopp/spielhalle`, built by CI on every push to main.
- Laib template: `../../templates/spielhalle/` (route `<sites.host>.<domain>/spielhalle/`, the family).
