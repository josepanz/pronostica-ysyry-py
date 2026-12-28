# How we forecast the river (made simple)

[Español](como-pronosticamos.md)

> **Experimental, unofficial, for reference only, may be wrong.** For official warnings: DMH (meteorologia.gov.py) and SEN.

This document has three levels. Read the one you need:

1. **For kids (and anyone):** the idea with everyday examples.
2. **Technical words:** each term with a clear explanation.
3. **For those who want the detail:** how many models, what kind, how they are chosen, and what GloFAS is.

The full technical detail is in [forecasting.en.md](forecasting.en.md) (short term) and [seasonal-outlook.en.md](seasonal-outlook.en.md) (months).

---

## 1. For kids

### What do we do?

We try to guess **how high the river water will get** in the coming days and months. But we don't guess at random: we look at what the river did before.

### The river is like a big bathtub

Picture a bathtub. If the water rose a little yesterday, and a little more today, it will most likely keep rising a little tomorrow. The Paraguay River is huge and slow: **it changes slowly**, so what it did yesterday says a lot about what it will do tomorrow.

### The water comes from upstream

The Paraguay River starts in Brazil and flows down to us. The water that is in **Ladário** or **Porto Murtinho** today (towns upstream, in Brazil) takes days or weeks to reach Asunción. It's like seeing a friend coming down the street: if you see them at the corner, you know they'll ring the bell soon. That's why we watch those upstream towns.

### We try several "guessers" and keep the best one

We have several "guessers" (programs) that use different rules:

- One always says: **"tomorrow, same as today"**. It's the simplest. We use it as the bar to measure the others.
- Another looks at **whether the river is going up or down** and follows that direction.
- Another takes **an average** of the last few days.
- Others do **more complicated math** with many past days and with the upstream towns.

How do we know which one is best? **We test them on old years.** We hide what happened, for example in 2019, ask them to guess it, and then compare with what really happened. The one that makes the fewest mistakes wins. If none beats "tomorrow, same as today", we use that one.

### We don't give an exact number, we give a range

Instead of saying "it will be at 7 meters", we say **"probably between 6.5 and 7.5 meters"**. It's like the weather forecast saying "between 25 and 30 degrees". And we check on old years whether that range was right 8 times out of 10. If it was right less often, we warn about it with a label: **"Less reliable"**.

### Why can it be wrong?

Because a huge rain nobody expected can change everything, because the gauges that measure the river sometimes fail, and because the future is never the same as the past. That's why we always say it **may be wrong** and that the official source is the DMH.

---

## 2. Technical words, explained

| Term | What it means |
|---|---|
| **Forecasting** | Estimating a future value (the river level) from past data. |
| **River level** | Height of the water on a fixed gauge (the station's "zero"). In Asunción it can be negative: −0.25 m in 2023 means the water was 25 cm below that zero. |
| **Time series** | A list of measurements ordered by date: the level of each day. |
| **Lag** | The value from N days ago. "Lag 7" = the level one week ago. |
| **Autoregressive (AR)** | A model that forecasts a variable from **its own past values**. "Auto" = of itself. |
| **Recursive** | Forecast tomorrow, use that forecast as if it were data to forecast the day after, and so on in a chain. |
| **Direct** | The opposite: a separate model for each horizon (one for 30 days, another for 60…), with no chaining. It accumulates less error at long lead times. |
| **Horizon** | How many days ahead we forecast (1 day, 7 days, 90 days…). |
| **External (exogenous) variable** | Data that is not the river itself but helps forecast it: the upstream level, GloFAS discharge, rain. |
| **Travel time** | How long water takes to go from one station to another. That's why we use the upstream level *from several days ago*. |
| **Persistence** | The "tomorrow, same as today" model. It is the minimum reference: if a model can't beat it, it's useless. |
| **Climatology** | What the river "normally" does at that time of year, averaged over many years. |
| **Analogs** | Looking in history for years that started like this one and seeing what happened next. |
| **Ridge regression** | A linear regression (a formula like level = a·x + b·y + …) with a brake that keeps the numbers from going wild when data is scarce. |
| **HistGradientBoosting** | Many small decision trees ("if the river rose more than X, then…") that add up and correct each other. |
| **Backtest / validation on past years** | Testing the model on data it never saw, pretending we are at an old date. |
| **Rolling origin** | The backtest repeats moving forward in time: train up to January and test February, train up to February and test March… So the future is never used to guess the past. |
| **MAE** | Mean absolute error: on average, how many centimeters it was off. |
| **MASE** | MAE divided by the persistence error. Below 1 = beats "tomorrow, same as today". |
| **Pinball loss** | A way to measure how good a *range* is, not just a single number. |
| **Conformal interval / CQR** | A technique that builds the range from real past errors, so it hits the promised share (8 out of 10). |
| **Coverage** | The share of times the real value fell inside the range. We promise 80 %. |
| **Reanalysis** | A reconstruction of the past with a physical model fed with observations. It is "what the model thinks happened". |
| **Ensemble** | Running the same model many times with slightly different conditions to see the spread of possible futures. |
| **MAPE (we don't use it)** | Percentage error. It breaks when the value can be zero or negative, as in Asunción. |

---

## 3. For those who want the detail

### In one sentence

**Data-driven probabilistic river-level forecasting, with model selection by historical validation.** Yes, it is forecasting. It combines **autoregressive** models (the river's own past) with **external variables** (upstream stations and GloFAS modeled discharge).

### Short term: 1 to 14 days

Code: [`pipelines/pronostica_pipelines/forecast/models.py`](../../pipelines/pronostica_pipelines/forecast/models.py).

- **6 candidate model families:**
  1. `Persistence`: tomorrow same as today (reference).
  2. `TrendPersistence`: follows the recent trend.
  3. `MovingAverage`: average of the last days.
  4. `RidgeLags`: Ridge regression on lags.
  5. `AutoRegressive`: AR(p) by least squares with intercept, fit one step ahead and applied **recursively**.
  6. `HistGB`: HistGradientBoosting (trees) on lags.
- **Lags used:** 1, 2, 3, 7, 14, 21 and 28 days.
- **How many models:** each family is tried with several settings (number of lags, brake strength, tree depth), for each horizon. That is dozens of fitted models per station; only the winner for each horizon is published.
- **How one is chosen:** monthly rolling-origin backtest with 2025 as the test year. The lowest MASE per horizon wins.
- **Range:** conformal interval from the backtest errors.
- **Result in Asunción:** mean error of 2, 7 and 17 cm at 1, 3 and 7 days, against 4, 12 and 26 cm for persistence.

### Months ahead: up to 110 days

Code: [`pipelines/pronostica_pipelines/outlook/models.py`](../../pipelines/pronostica_pipelines/outlook/models.py).

- **3 references:** `persist` (persistence), `clim` (climatology), `clim_change` (typical change for the season).
- **4 candidates:**
  - `analog`: the 20 most similar historical years.
  - `ridge_loc`: Ridge with the river itself (current level and 7, 30 and 90-day changes).
  - `ridge_up`: Ridge with the river itself **plus Ladário and Porto Murtinho** upstream.
  - `ridge_glofas`: Ridge with the river itself **plus today's GloFAS discharge** (since 1997).
- **Direct approach:** one model per station and per horizon, predicting **how much the level will change**.
- **Backtest:** 5-year blocks since 1945. The model is chosen on 2010–2017 and confirmed on 2018–2026; it must win by at least 2 % to replace the reference.
- **Range:** CQR. **Coverage rule:** if the range isn't right at least 7 times out of 10 at 7 days, the station is not published. Intermediate horizons that fail are shown as "Less reliable".

### Why not LSTM or neural networks?

We have one daily series per station: little information for a network. Simple models are already very strong on a slow river, and in the tests on past years the linear and tree models win. Their ranges are also easier to calibrate. An LSTM could be added as one more candidate, but **it would only be published if it beats the reference** on the same test.

### Retraining

Every model is retrained and re-evaluated automatically each day with GitHub Actions. Nothing is tuned by hand.

---

## 4. GloFAS: what it is, what it's for and how we use it

### What it is

**GloFAS** (Global Flood Awareness System) is a system of the European **Copernicus** programme, run by the **JRC** and the **ECMWF** (the European weather forecasting centre). It simulates **how much water flows through every river in the world** (the *discharge*, in m³/s), in cells of about 5 km.

### How it works

1. It takes rain, snow and temperature (observed and forecast by the ECMWF).
2. A **hydrological model** computes how much of that water soaks in, evaporates, or runs off into rivers.
3. A **routing model** moves that water through the river network, cell by cell, to the sea.
4. It runs **many times with slightly different conditions** (ensemble) to give a spread of futures up to about 30 days.
5. It also has a **reanalysis**: the same model run backwards to reconstruct past discharge (at our points, since 1997).

Note: GloFAS **does not measure** the river. It is a physical model, so everything from GloFAS is labeled **"modeled"**, never "observed".

### How we get it

We download it for free, without an account, from the **Open-Meteo** API (CC BY 4.0 licence, non-commercial use). Code: [`pipelines/pronostica_pipelines/glofas.py`](../../pipelines/pronostica_pipelines/glofas.py). Source and limitations: [docs/data-sources/glofas.en.md](../data-sources/glofas.en.md).

### How we use it as an external variable

- **In the months-ahead outlook (`ridge_glofas`):** the model receives the river's own level **plus the logarithm of today's GloFAS discharge** at Asunción. That way it learns things like "if GloFAS says a lot of water is coming, the level tends to rise in the next months".
- **It is used only where it passes the test.** `ridge_glofas` competes against the others in the backtest. Today in Asunción it is the chosen model at 7, 14 and 21 days; at other stations and horizons another model wins and it isn't used.
- **On the site:** the GloFAS ensemble forecast is shown separately, labeled as modeled, to compare with what is observed.

### What you should know (honestly)

Compared directly with the DMH level, **GloFAS only matches weakly**: in Asunción the correlation is 0.47, and turning discharge into level has an error of about 1 m. That's why **we never use it alone**: it is one more clue inside a model that also looks at the river itself, and it stays only if it proves it improves the forecast.

---

## External variables: where they come from and whether they help (S35)

**For children:** besides watching the bathtub, we ask others: gauges far upstream, satellites and computers in Europe. But first we give them an exam with old years. If they don't help us guess better, we listen to them as news and **don't use them to guess**.

| Data | Source | Account | What for? | In the forecast? |
|---|---|---|---|---|
| Ladário and Porto Murtinho | ANA Brazil | no | water on its way down | yes, when it wins the exam (`ridge_up`) |
| Today's GloFAS | Copernicus via Open-Meteo | no | estimated discharge | yes, when it wins the exam (`ridge_glofas`) |
| 9 Pantanal gauges | ANA Brazil | no | looking further up | not yet; only Miranda improved slightly at 30 days |
| SWOT height | NASA/CNES satellite | no | checking the river from space | no; a check |
| Radar water (Sentinel-1) | Copernicus Data Space | free | how much ground gets wet | no; a check |
| Seasonal GloFAS, ERA5-Land, SEAS5 | Copernicus | free | wet soil, future rain and discharge | no; no data yet (licences pending) |
| IMERG rain | NASA | free | how much it rained | no; context |

Each source has its page in [docs/data-sources](../data-sources/) and the numbers are in `data/published/v1/external/evaluation.json`. The rule: a new variable is only a candidate if it improves at least 2 % in 2010–2017 **and** does not get worse from 2018 on. With so many tests, a small gain can be pure luck.

---

## 5. What we took from the first prototype (COVID LSTM)

The project's starting point was a notebook with autoregressive LSTM models for the COVID reproduction number, with 7 to 42-day windows and "external factors". From it we took and corrected:

| Original idea | What it became |
|---|---|
| N-day windows | Lags of 1 to 28 days, comparing sizes |
| Autoregressive model | Recursive AR(p) and other lag-based models |
| Validation moving forward in time | Rolling-origin backtest and year blocks |
| Seasonality | Climatology, analogs, day of year |
| External factors | Real variables in their own columns (upstream, GloFAS) |
| MAPE | MAE, MASE, pinball and coverage (the level can be negative) |
| A single number | Probabilistic ranges and a "less reliable" warning |

And we added what was missing: always comparing against a simple reference, training on many examples (not a single window) and evaluating on data the model never saw.
