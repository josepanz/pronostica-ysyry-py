from pronostica_pipelines import notify


def test_mensaje_incluye_nivel_y_aviso_no_oficial():
    msg = notify.build_message("https://example.invalid/")
    assert "Río Paraguay en Asunción" in msg
    assert "no oficial" in msg
    assert "911" in msg


def test_sin_credenciales_no_envia(monkeypatch, capsys):
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.delenv("TELEGRAM_CHAT_ID", raising=False)
    assert notify.main([]) == 0
    assert "no enviado" in capsys.readouterr().out


def _rain(mm, prob, hourly=0.2):
    return {
        "daily": {"time": ["2026-12-24", "2026-12-25"], "precipitation_sum": mm, "precipitation_probability_max": prob},
        "hourly": {"time": ["2026-12-24T12:00", "2026-12-25T12:00"], "precipitation": [hourly, hourly]},
    }  # sintético


def test_lluvia_fuerte_con_umbrales_y_probabilidad():
    out = notify.heavy_rain_lines(_rain([62, 5], [85, 90]))
    assert out and "muy fuerte" in out[0] and "jueves 24/12" in out[0] and "no oficial" in out[1]
    assert notify.heavy_rain_lines(_rain([62, 5], [30, 90])) == []  # poca probabilidad: no avisa
    assert notify.heavy_rain_lines(_rain([10, 5], [90, 90])) == []
    assert notify.heavy_rain_lines(_rain([10, 5], [90, 90], hourly=8.0))  # ≥ 7,6 mm/h
    assert notify.heavy_rain_lines(None) == []
    assert notify.heavy_rain_lines({"daily": {}}) == []


def test_linea_de_perspectiva_solo_si_vigente():
    from datetime import date

    doc = {"status": "published", "generated_at": "2026-12-20T10:00:00Z", "rows": [["2027-01-19", 30, 7.1, 8.0, 9.2]]}
    line = notify.outlook_line(doc, date(2026, 12, 20))
    assert line and "no oficial" in line and "8,00" in line
    assert notify.outlook_line(doc, date(2027, 1, 20)) is None  # vencida
    assert notify.outlook_line({"status": "withheld"}, date(2026, 12, 20)) is None
