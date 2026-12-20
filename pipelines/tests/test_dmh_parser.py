from datetime import date

from pronostica_pipelines.adapters import dmh


def test_parse_fixture(html):
    r = dmh.parse(html)
    assert r.rejected == 0
    assert len(r.readings) == r.read >= 10
    assert r.readings[0].date == date(2026, 12, 20)
    assert r.readings[0].value == 8.26
    assert r.readings[0].raw_value == "8.26m"
    assert len(r.sha256) == 64


def test_parse_rejects_invalid_rows():
    html = """<table id="theDataTable"><tr><th>Fecha</th><th>Nivel</th></tr>
    <tr><td><span>01-01-2026</span></td><td><span>1,50 m</span></td></tr>
    <tr><td><span>31-02-2026</span></td><td><span>1.0m</span></td></tr>
    <tr><td><span>02-01-2026</span></td><td><span>s/d</span></td></tr>
    <tr><td><span>01-01-2026</span></td><td><span>9.0m</span></td></tr>
    <tr><td><span>03-01-2026</span></td></tr></table>"""
    r = dmh.parse(html)
    assert [(x.date.day, x.value) for x in r.readings] == [(1, 1.5)]
    assert r.read == 5 and r.rejected == 4


def test_parse_without_table():
    r = dmh.parse("<html></html>")
    assert r.readings == [] and r.read == 0
