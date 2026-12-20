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
