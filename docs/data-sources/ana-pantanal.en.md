# ANA Brazil: upper Paraguay and Pantanal gauges (S35)

**Idioma / Language:** [Español](ana-pantanal.md) · [English](ana-pantanal.en.md)

> Experimental, unofficial, for reference only, may be wrong. Nothing from this source feeds the published forecast today.

**What it is.** **Observed** levels at 9 ANA gauges: Cáceres, Bela Vista do Norte and São Francisco (Paraguay river), Barão de Melgaço and Porto Jofre (Cuiabá), São Lourenço, Taquari (Coxim), Miranda and Aquidauana. Ladário and Porto Murtinho were already used (see [upstream-gauges.en.md](upstream-gauges.en.md)).

**How we get it.** Open service `telemetriaws1.ana.gov.br/ServiceANA.asmx`, no account; one station every 3 s with an identifiable User-Agent. Published from 1995 in `external/ana/*.json`. Command: `python -m pronostica_pipelines external run --only ana-pantanal`.

**Licence.** ANA states no specific licence for the service: **pending verification**; removed on request.

**Limits.** Local gauge zero; some gauges have no telemetry and arrive months late; unvalidated data.

**To plug in after S34.** Features `ana_<code>_lvl` and `ana_<code>_d30` (level with 5 days latency and its 30-day change), as in `external/evaluate.py::ana_feature`, added in `outlook/data.py` / `outlook/models.py`. Only worth it if the evaluation accepts it.

**Verdict (2026-12-28, gain selection 2010–2017 / confirmation 2018+, base with upstream gauges).** 8 of 9 gauges **do not improve** (−12 % to +3 %, always failing one of the two conditions). Only **Miranda at 30 days** passes: +2.1 % / +0.7 %. That is 36 tests: such a small gain can be chance; kept as a candidate, not used. Correlation of the 30-day change with Asunción is weak (0.12 to 0.45).
