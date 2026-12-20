from pronostica_pipelines.dem.clip import tile_name, tiles_for_bbox


def test_tile_name_pilot_bbox():
    assert tiles_for_bbox([-57.75, -25.40, -57.35, -25.05]) == ["Copernicus_DSM_COG_10_S26_00_W058_00_DEM"]
    assert tile_name(-26, -58) == "Copernicus_DSM_COG_10_S26_00_W058_00_DEM"
