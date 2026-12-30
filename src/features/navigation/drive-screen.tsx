/**
 * The Drive tab: a full-bleed map with the search bar, Home/Work shortcuts, layer and recenter buttons,
 * nearby Axiaway users, traffic and (Task R) road reports. Choosing a destination turns the bottom of the
 * screen into the route preview.
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppMap, CAR_GLYPH_ANCHOR, CarGlyph, MAP_PIN_ANCHOR, MapPin, type AppMapHandle, type MapMarker, type MapPolyline } from '@/components/map';
import { DEFAULT_ZOOM } from '@/config/app';
import { useCurrentPosition, useLocationTracking } from '@/services/location';
import { useMe, useNearbyUsers, useReportsNear, useRoutes, useTrafficNear } from '@/services/queries';
import type { Place } from '@/services/types';
import { useSettingsStore } from '@/stores/settings-store';
import { useTheme } from '@/theme';
import { layout, spacing, trafficColors } from '@/theme/tokens';

import { ReportDetailSheet, ReportSheet, filterEnabledReports, isMoving, useReportMarkers } from '@/features/reports';

import { reportsOnRoute } from './engine/alerts';
import { LayersSheet } from './components/layers-sheet';
import { MapControls } from './components/map-controls';
import { NearbyChip } from './components/nearby-chip';
import { QuickPlaceChips } from './components/quick-place-chips';
import { ReportButton } from './components/report-button';
import { SearchBar } from './components/search-bar';
import { useNavigationStore } from './navigation-store';
import { RoutePreviewSheet } from './route-preview-sheet';

/** Space the preview card and the top bar take, so a fitted route is not hidden behind them. */
const PREVIEW_PADDING = { top: 120, bottom: 420, left: 36, right: 36 };

export function DriveScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const mapRef = useRef<AppMapHandle>(null);
  // On iPhones the map runs on under the tab bar: this much of it is hidden, and the map keeps its logo above it.
  const underTabBar = Platform.OS === 'ios' ? insets.bottom : 0;

  useLocationTracking();
  const fix = useCurrentPosition();
  const map = useSettingsStore((s) => s.map);
  const me = useMe();

  const destination = useNavigationStore((s) => s.destination);
  const origin = useNavigationStore((s) => s.origin);
  const routes = useNavigationStore((s) => s.routes);
  const selectedRouteId = useNavigationStore((s) => s.selectedRouteId);
  const previewing = destination != null;

  const [following, setFollowing] = useState(true);
  const [layersOpen, setLayersOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  const nearby = useNearbyUsers(map.showNearby ? fix.coords : null);
  const traffic = useTrafficNear(map.showTraffic ? fix.coords : null);
  const reports = useReportsNear(map.showReports || previewing ? fix.coords : null, 15_000);
  const reportList = filterEnabledReports(reports.data ?? []);
  const selectedReport = reportList.find((r) => r.id === selectedReportId) ?? null;

  const routesQuery = useRoutes(destination && origin ? { origin, destination: destination.location, alternatives: true } : null);
  const routeList = routesQuery.data;
  useEffect(() => {
    if (routeList) useNavigationStore.getState().setRoutes(routeList);
  }, [routeList]);

  // Follow my position while nothing else is on the map.
  const { latitude, longitude } = fix.coords;
  useEffect(() => {
    if (following && !previewing) mapRef.current?.animateCamera({ center: { latitude, longitude } }, { durationMs: 600 });
  }, [following, previewing, latitude, longitude]);

  // Show the whole route when the preview opens (not when switching between alternatives).
  const firstRouteId = routes[0]?.id;
  useEffect(() => {
    const first = useNavigationStore.getState().routes[0];
    if (!firstRouteId || !first) return;
    // The map adds its own padding to this one.
    const padding = { ...PREVIEW_PADDING, bottom: PREVIEW_PADDING.bottom - underTabBar };
    mapRef.current?.fitToCoordinates(first.geometry, { padding, animated: true, maxZoom: 16 });
  }, [firstRouteId, underTabBar]);

  const chooseDestination = (place: Place) => {
    useNavigationStore.getState().setDestination(place, fix.coords);
    setFollowing(false);
  };
  const closePreview = () => {
    useNavigationStore.getState().clear();
    setFollowing(true);
  };
  const go = (demo: boolean) => {
    useNavigationStore.getState().setDemo(demo);
    router.push('/navigate');
  };
  const recenter = () => {
    setFollowing(true);
    mapRef.current?.animateCamera({ center: fix.coords, zoom: DEFAULT_ZOOM + 1.5 }, { durationMs: 450 });
  };
  const onReportPress = () => setReportOpen(true);

  const nearbyMarkers: MapMarker[] =
    map.showNearby && !previewing
      ? (nearby.data ?? []).map((u) => ({
          id: `nearby:${u.id}`,
          coordinate: u.location,
          rotation: u.heading ?? 0,
          flat: true,
          anchor: CAR_GLYPH_ANCHOR,
          version: u.kind,
          zIndex: 1,
          render: () => <CarGlyph kind={u.kind} />,
        }))
      : [];
  const reportMarkers = useReportMarkers(map.showReports && !previewing ? reportList : [], {
    onPress: (r) => setSelectedReportId(r.id),
    selectedId: selectedReportId,
  });
  const destinationMarkers: MapMarker[] = destination
    ? [
        {
          id: 'destination',
          coordinate: destination.location,
          anchor: MAP_PIN_ANCHOR,
          zIndex: 5,
          version: theme.scheme,
          render: () => <MapPin icon={{ name: 'flag' }} color={theme.colors.primary} size="lg" />,
        },
      ]
    : [];
  const markers: MapMarker[] = [...nearbyMarkers, ...reportMarkers, ...destinationMarkers];

  const trafficLines: MapPolyline[] = map.showTraffic
    ? (traffic.data ?? []).map((segment) => ({
        id: `traffic:${segment.id}`,
        coordinates: segment.geometry,
        color: trafficColors[segment.severity],
        width: 6,
        zIndex: 1,
      }))
    : [];
  const routeLines: MapPolyline[] = routes.map((route) => {
    const selected = route.id === (selectedRouteId ?? routes[0]?.id);
    return {
      id: `route:${route.id}`,
      coordinates: route.geometry,
      color: selected ? theme.colors.primary : theme.colors.routeAlternative,
      width: selected ? 7 : 6,
      outlineColor: theme.colors.routeCasing,
      outlineWidth: 2,
      zIndex: selected ? 3 : 2,
      onPress: selected ? undefined : () => useNavigationStore.getState().selectRoute(route.id),
    };
  });

  const reportCounts = Object.fromEntries(routes.map((r) => [r.id, reportsOnRoute(r, reportList).length]));
  // High enough to leave the map's credit line (its licence asks for it) and the Google or Apple logo in view.
  const bottom = insets.bottom + spacing.xxl;

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }]} testID="drive-screen">
      <AppMap
        ref={mapRef}
        testID="drive-map"
        style={StyleSheet.absoluteFill}
        initialCamera={{ center: fix.coords, zoom: DEFAULT_ZOOM }}
        colorScheme={theme.scheme}
        markers={markers}
        polylines={[...trafficLines, ...routeLines]}
        userLocation={{ coordinate: fix.coords, heading: fix.heading, accuracyM: fix.accuracyM }}
        showsTraffic={map.showTraffic}
        mapPadding={{ bottom: underTabBar }}
        pitchEnabled={false}
        onUserGesture={() => setFollowing(false)}
      />

      {previewing ? null : (
        <View style={[styles.top, { top: insets.top + spacing.sm }]} pointerEvents="box-none">
          <SearchBar onPress={() => router.push('/search')} testID="search-bar" />
          <QuickPlaceChips
            home={me.data?.homePlace}
            work={me.data?.workPlace}
            onPick={chooseDestination}
            onSet={(kind) => router.push({ pathname: '/search', params: { set: kind } })}
          />
        </View>
      )}

      <View style={[styles.controls, { top: insets.top + (previewing ? spacing.sm : 140) }]} pointerEvents="box-none">
        <MapControls onLayers={() => setLayersOpen(true)} onRecenter={recenter} following={following} />
      </View>

      {previewing ? (
        <RoutePreviewSheet
          destination={destination}
          routes={routes}
          selectedId={selectedRouteId}
          loading={routesQuery.isLoading || (routesQuery.isSuccess && routes.length === 0)}
          error={routesQuery.error}
          onRetry={() => void routesQuery.refetch()}
          onSelect={(id) => useNavigationStore.getState().selectRoute(id)}
          onClose={closePreview}
          onGo={() => go(false)}
          onDemo={() => go(true)}
          reportCounts={reportCounts}
        />
      ) : (
        <View style={[styles.bottom, { bottom }]} pointerEvents="box-none">
          {map.showNearby ? <NearbyChip count={nearby.data?.length ?? 0} /> : <View />}
          <ReportButton onPress={onReportPress} testID="report-button" />
        </View>
      )}

      <LayersSheet visible={layersOpen} onClose={() => setLayersOpen(false)} />
      <ReportSheet visible={reportOpen} onClose={() => setReportOpen(false)} location={fix.coords} heading={fix.heading} moving={isMoving(fix.speedKmh)} />
      <ReportDetailSheet report={selectedReport} onClose={() => setSelectedReportId(null)} from={fix.coords} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { position: 'absolute', start: spacing.sm, end: spacing.sm, gap: spacing.xs, maxWidth: layout.maxContentWidth },
  controls: { position: 'absolute', end: spacing.sm },
  bottom: { position: 'absolute', start: spacing.sm, end: spacing.sm, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm },
});
