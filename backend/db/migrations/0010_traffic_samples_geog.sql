-- Traffic reads filter speed samples by distance. Computing st_makepoint(cell_lng, cell_lat)::geography for
-- every sample of the last minutes on each call cannot use an index; a stored generated column plus a GiST
-- index lets st_dwithin(geog, <point>, <reach>) find the cells near the map instead of scanning them all.
-- (st_makepoint, st_setsrid and the geography cast are immutable, so the column can be generated.)
alter table app.traffic_samples
  add column geog extensions.geography(Point, 4326)
  generated always as (extensions.st_setsrid(extensions.st_makepoint(cell_lng, cell_lat), 4326)::extensions.geography) stored;
create index traffic_samples_geog_idx on app.traffic_samples using gist (geog);
