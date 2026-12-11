"""The overview's two pictures (owner 2026-12-09, kept 2026-12-10): which pair reaches almost everything, and how well
a model judges itself per kind of task, each folded under its heading; drawn from kombination over the honest runs only (auswertung.ehrlich), or one
line saying what is missing. Inline SVG, gestaltung's tokens, phone first. The page only shows: it decides nothing."""
import bilder
import kombination as kb
from seite import e

STIL = """<style>
.sv{width:100%;height:auto;display:block;margin:var(--space-2) 0}.sv .ax{stroke:var(--line)}.sv text{fill:var(--muted);font-size:9px}
</style>"""


def paare_html(bild: dict) -> str:
    if not bild["modelle"]:
        return (f"<p class='klein muted'>Noch zu wenige Aufgaben für das Bild: alle Modelle brauchen mindestens "
                f"{kb.MIN_AUFGABEN} gleiche vollständig bewertete Aufgaben mit ihrer Selbsteinschätzung; bisher sind es {bild['n']}.</p>")
    return (f"<p>Kreis: das Modell allein, Pfeil: berechnet, wenn es an {e(bild['helfer'])} abgibt, was es abgeben wollte; grün "
            f"bis rot: wie oft es Falsches behält, ohne etwas zu sagen; grau: Claude. Gut ist oben links.</p><div class=card>"
            f"{bilder.paare(bild)}<p class='klein muted'>Grundlage: {bild['n']} gleiche Aufgaben je Modell, jede einmal"
            + (f". Noch nicht dabei, zu wenige gleiche Aufgaben: {e(', '.join(bild['ohne']))}" if bild["ohne"] else "") + "</p></div>")


def art_html(rows: list[dict]) -> str:
    if not rows:
        return "<p class='klein muted'>Noch keine Selbsteinschätzung aus einem vollständigen Test.</p>"
    return ("<p>Grün: weiß, ob es abgeben sollte. Rot: behält Falsches und sagt nichts. Gelb: gibt unnötig ab. Rechts: "
            "auf wie vielen Aufgaben.</p><div class=card>" + bilder.je_art(rows, kb.GRUPPEN) + "</div>")


def bilder_html(teile: list[dict]) -> str:
    """the pairs and the self-assessment per kind, each folded under its heading (owner 2026-12-11: the overview short)"""
    r = kb.auswerten(teile)
    return (STIL + bilder.STIL
            + "<details class=bild><summary><h2 id=kombination>Welches Paar schafft fast alles?</h2></summary>"
            + paare_html(r["paarbild"]) + "</details><details class=bild><summary><h2 id=art>Wie gut schätzt sich ein "
            "Modell ein</h2></summary>" + art_html(r["je_gruppe"]) + "</details>")
