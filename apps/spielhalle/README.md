# spielhalle

What it does, in one sentence for the family: jedes Spiel, das ein Sprachmodell der Box im Modelltest gebaut hat,
zum Selberspielen.

- The Werkstatt's `werkstatt modelltest` sends each scored game (`POST /api/spiel`, its key `SPIELHALLE_KEY`,
  this app's own port 18742); the gallery lists them by game, the best first; a game plays in a sandboxed frame
  without network (`seiten.go`).
- A voxel world's agents call `./agent` (laib `werkstatt/modelltest/suiten/spiele.py`, the contract); the frame's
  shim hands the call to the player page, which posts it here; `agent.go` asks the smallest model of the model
  lease's `shared` window, by llama's `meta.size`, and answers the default move `halten` whenever no model is
  ready (another holder, a person using the household model, loading, slow, over the limits).
- Code: `main.go`, `speicher.go`, `seiten.go`, `agent.go`; tests: `go test ./...`.
- Image: `ghcr.io/mdopp/spielhalle`, built by CI on every push to main.
- Laib template: `../../templates/spielhalle/` (route `<sites.host>.<domain>/spielhalle/`, the family).
