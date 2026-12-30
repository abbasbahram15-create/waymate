/**
 * Full-screen turn-by-turn navigation. Silent: everything is visual, plus optional haptics.
 * `NavigateScreen` finds the route (from `/navigate` params or from the route chosen in the preview)
 * and hands it to `NavigationSession`, which follows the car along it.
 */
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppMap, MAP_PIN_ANCHOR, MapPin, type AppMapHandle, type MapMarker } from '@/components/map';
import { EmptyState, ErrorState, Screen, ScreenHeader, Skeleton, Text, useConfirm } from '@/components/ui';
import { useReportsNear, useRoutes, useVoteReport } from '@/services/queries';
import type { LatLng, Route, RouteRequest } from '@/services/types';
import { useTheme } from '@/theme';
import { selectEffectiveFix, useEffectiveFix, useLocationStore } from '@/stores/location-store';
import { useLocationTracking } from '@/services/location';
import { useSettingsStore } from '@/stores/settings-store';
import { layout, spacing } from '@/theme/tokens';
import { bearingDeg } from '@/utils/geo';
import { haptic } from '@/utils/haptics';

import { AlertsAheadBanner, ReportDetailSheet, ReportSheet, StillTherePrompt, filterEnabledReports, isMoving, useReportMarkers } from '@/features/reports';

import { ArrivalCard } from './components/arrival-card';
import { NavBottomBar } from './components/nav-bottom-bar';
import { RecenterPill } from './components/recenter-pill';
import { RerouteBanner } from './components/reroute-banner';
import { SpeedBubble } from './components/speed-bubble';
import { TurnBanner } from './components/turn-banner';
import { translateInstruction } from './components/translate-instruction';
import { reportsAhead, reportsToConfirm } from './engine/alerts';
import { NAV_PITCH, navigationPadding, zoomForSpeed } from './engine/camera';
import { hapticCue, shouldPulse } from './engine/haptic-cues';
import { instructionFor } from './engine/instructions';
import { maneuverIcon } from './engine/maneuvers';
import { parseNavigateParams, type NavigateTarget, type ParsedNavigateParams } from './engine/navigate-params';
import { projectOnRoute } from './engine/route-path';
import { selectSelectedRoute, useNavigationStore } from './navigation-store';
import { useDemoDrive } from './use-demo-drive';
import { useNavigationSession } from './use-navigation-session';
import { useNow } from './use-now';

const KEEP_AWAKE_TAG = 'axiaway-navigation';
const THEN_MAX_GAP_M = 150;
const THEN_SHOW_WITHIN_M = 500;
const PASSED_WAYPOINT_M = 30;

function exitNavigation() {
  useNavigationStore.getState().clear();
  useLocationStore.getState().setSimulated(null);
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export function NavigateScreen() {
  const { t } = useTranslation('drive');
  const raw = useLocalSearchParams<Record<string, string | string[]>>();
  const parsed = parseNavigateParams(raw);
  const stored = useNavigationStore(selectSelectedRoute);
  const storedDestination = useNavigationStore((s) => s.destination);
  const demo = useNavigationStore((s) => s.demo);

  // Routes asked for through params start where the driver is now (frozen, so the key stays put).
  const [origin] = useState<LatLng>(() => selectEffectiveFix(useLocationStore.getState()).coords);
  const request: RouteRequest | null = parsed
    ? { origin, destination: parsed.destination.location, ...(parsed.waypoints.length ? { waypoints: parsed.waypoints.map((w) => w.location) } : {}) }
    : null;
  const routes = useRoutes(request);

  if (parsed) {
    const route = routes.data?.[0];
    if (route) return <NavigationSession key={route.id} initialRoute={route} parsed={parsed} destinationName={parsed.destination.name ?? t('navigate.destination')} demo={false} />;
    return (
      <Screen header={<ScreenHeader title={t('navigate.destination')} back={exitNavigation} />}>
        {routes.isError ? (
          <ErrorState error={routes.error} onRetry={() => void routes.refetch()} />
        ) : (
          <View style={styles.finding} accessibilityLiveRegion="polite" testID="navigate-finding">
            <Skeleton height={72} radius={24} />
            <Text variant="body" color="textSecondary" align="center">
              {t('navigate.finding')}
            </Text>
          </View>
        )}
      </Screen>
    );
  }

  if (stored) {
    return <NavigationSession key={stored.id} initialRoute={stored} parsed={null} destinationName={storedDestination?.name ?? t('navigate.destination')} demo={demo} />;
  }

  return (
    <Screen header={<ScreenHeader title={t('navigate.destination')} back={exitNavigation} />}>
      <EmptyState
        illustration="navigate"
        title={t('navigate.noRouteTitle')}
        message={t('navigate.noRouteMessage')}
        action={{ label: t('navigate.noRouteAction'), onPress: () => router.replace('/search') }}
      />
    </Screen>
  );
}

interface SessionProps {
  initialRoute: Route;
  parsed: ParsedNavigateParams | null;
  destinationName: string;
  demo: boolean;
}

function NavigationSession({ initialRoute, parsed, destinationName, demo }: SessionProps) {
  const { t } = useTranslation('drive');
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const confirm = useConfirm();
  const mapRef = useRef<AppMapHandle>(null);
  const map = useSettingsStore((s) => s.map);

  useLocationTracking({ mode: 'navigation' });
  const fix = useEffectiveFix();
  const now = useNow(15_000);

  const waypoints: NavigateTarget[] = parsed?.waypoints ?? [];
  const destination: LatLng = parsed?.destination.location ?? initialRoute.geometry[initialRoute.geometry.length - 1];
  const { route, progress, rerouting, arrivedAt } = useNavigationSession(initialRoute, {
    destination,
    waypoints: waypoints.map((w) => w.location),
  });
  useDemoDrive(initialRoute, demo);
  const arrived = arrivedAt !== null;
  const [startedAt] = useState(() => Date.now());
  useEffect(() => {
    if (arrived) haptic('success');
  }, [arrived]);

  // --- Keep awake, back button -------------------------------------------------------------------------
  useEffect(() => {
    if (!map.keepScreenOn) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [map.keepScreenOn]);

  const endNavigation = async () => {
    const ok = await confirm({
      title: t('navigate.endTitle'),
      message: t('navigate.endMessage', { name: destinationName }),
      confirmLabel: t('navigate.endConfirm'),
      cancelLabel: t('navigate.keepGoing'),
      destructive: true,
    });
    if (ok) exitNavigation();
  };
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (arrived) exitNavigation();
      else void endNavigation();
      return true;
    });
    return () => sub.remove();
    // endNavigation closes over stable values (confirm, names).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrived]);

  // --- Haptics ---------------------------------------------------------------------------------------
  const lastDistance = useRef<{ step: number; distanceM: number } | null>(null);
  useEffect(() => {
    const prev = lastDistance.current;
    lastDistance.current = { step: progress.stepIndex, distanceM: progress.distanceToManeuverM };
    if (!map.vibrateBeforeTurns || arrived || !prev || prev.step !== progress.stepIndex) return;
    const cue = hapticCue(prev.distanceM, progress.distanceToManeuverM);
    if (cue === 'single') haptic('light');
    else if (cue === 'double') haptic('double');
  }, [progress.stepIndex, progress.distanceToManeuverM, map.vibrateBeforeTurns, arrived]);

  // --- Camera ------------------------------------------------------------------------------------------
  const [following, setFollowing] = useState(true);
  const [overview, setOverview] = useState(false);
  const onRoute = progress.offRouteSince === undefined;
  const puck = onRoute ? progress.snapped : fix.coords;
  const segment = route.geometry[progress.segmentIndex];
  const nextPoint = route.geometry[progress.segmentIndex + 1];
  const heading = fix.heading ?? (segment && nextPoint ? bearingDeg(segment, nextPoint) : undefined);

  useEffect(() => {
    if (!following || overview) return;
    mapRef.current?.animateCamera(
      { center: puck, zoom: zoomForSpeed(fix.speedKmh ?? 0), ...(heading !== undefined ? { heading } : {}), pitch: NAV_PITCH },
      { durationMs: 900 },
    );
  }, [following, overview, puck, fix.speedKmh, heading]);

  const toggleOverview = () => {
    if (overview) {
      setOverview(false);
      setFollowing(true);
      return;
    }
    setOverview(true);
    setFollowing(false);
    mapRef.current?.fitToCoordinates(route.geometry, { padding: { top: 200, bottom: 200, left: 40, right: 40 }, animated: true });
  };

  // --- Reports (Task R renders them) -----------------------------------------------------------------
  const reports = useReportsNear(map.showReports ? fix.coords : null);
  const reportList = filterEnabledReports(reports.data ?? []);
  const [reportOpen, setReportOpen] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const selectedReport = reportList.find((r) => r.id === selectedReportId) ?? null;
  const castVote = useVoteReport();
  const ahead = reportsAhead(route, progress, reportList);
  const toConfirm = reportsToConfirm(fix, reportList);

  // --- What the banner says ----------------------------------------------------------------------------
  const next = route.steps[progress.stepIndex + 1];
  const afterNext = route.steps[progress.stepIndex + 2];
  const nextIcon = next ? maneuverIcon(next.maneuver) : { icon: 'arrive' as const };
  const nextInstruction = next ? translateInstruction(instructionFor(next)) : translateInstruction({ key: 'drive:maneuver.arrive', params: {} });
  const road = next && next.maneuver.type !== 'arrive' ? next.name : destinationName;
  const showThen = !!next && !!afterNext && progress.distanceToManeuverM <= THEN_SHOW_WITHIN_M && next.distanceM <= THEN_MAX_GAP_M;
  const then = showThen && afterNext ? { ...maneuverIcon(afterNext.maneuver), instruction: translateInstruction(instructionFor(afterNext)) } : null;

  const passedPickups = waypoints.filter((w) => projectOnRoute(route, w.location).alongM <= progress.alongM + PASSED_WAYPOINT_M).length;
  const pickups = parsed?.tripId && waypoints.length > 0 ? { done: passedPickups, total: waypoints.length } : undefined;

  const reportMarkers = useReportMarkers(map.showReports ? reportList : [], {
    onPress: (r) => setSelectedReportId(r.id),
    selectedId: selectedReportId,
    minTouchSize: layout.navTouch,
  });
  const stopMarkers: MapMarker[] = waypoints.map((w, i) => ({
    id: `stop:${i}`,
    coordinate: w.location,
    anchor: MAP_PIN_ANCHOR,
    zIndex: 4,
    version: `${theme.scheme}:${i}`,
    render: () => <MapPin icon={{ name: 'person' }} color={theme.colors.accent} iconColor={theme.colors.onAccent} size="md" badge={i + 1} />,
  }));
  const destinationMarker: MapMarker = {
    id: 'destination',
    coordinate: destination,
    anchor: MAP_PIN_ANCHOR,
    zIndex: 5,
    version: theme.scheme,
    render: () => <MapPin icon={{ name: 'flag' }} color={theme.colors.primary} size="lg" />,
  };
  const markers = [...reportMarkers, ...stopMarkers, destinationMarker];

  const remaining = [progress.snapped, ...route.geometry.slice(progress.segmentIndex + 1)];
  const eta = new Date(now + progress.durationRemainingS * 1000);
  const tripSeconds = ((arrivedAt ?? now) - startedAt) / 1000;
  const barLift = insets.bottom + 124;

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }]} testID="navigate-screen">
      <AppMap
        ref={mapRef}
        testID="navigate-map"
        style={StyleSheet.absoluteFill}
        initialCamera={{ center: fix.coords, zoom: zoomForSpeed(0), heading: heading ?? 0, pitch: NAV_PITCH }}
        colorScheme={theme.scheme}
        mapPadding={navigationPadding(window.height)}
        markers={markers}
        polylines={[
          {
            id: 'route',
            coordinates: remaining,
            color: theme.colors.primary,
            width: 8,
            outlineColor: theme.colors.routeCasing,
            outlineWidth: 2,
            zIndex: 3,
          },
        ]}
        userLocation={{ coordinate: puck, heading, accuracyM: fix.accuracyM, mode: 'navigating' }}
        showsTraffic={map.showTraffic}
        onUserGesture={() => {
          setFollowing(false);
        }}
      />

      {arrived ? null : (
        <TurnBanner
          icon={nextIcon}
          distanceM={progress.distanceToManeuverM}
          road={road}
          instruction={nextInstruction}
          then={then}
          lanes={next?.lanes}
          pulse={shouldPulse(progress.distanceToManeuverM) && progress.distanceToManeuverM > 0}
          below={
            <>
              {rerouting ? <RerouteBanner /> : null}
              {route.source === 'fallback' && !rerouting ? (
                <Text variant="caption" weight="600" color="onPrimary" align="center">
                  {t('navigate.offlineEstimate')}
                </Text>
              ) : null}
              <AlertsAheadBanner items={ahead} />
            </>
          }
        />
      )}

      {arrived ? (
        <ArrivalCard destinationName={destinationName} tripSeconds={tripSeconds} onDone={exitNavigation} />
      ) : (
        <>
          <View style={[styles.floaters, { bottom: barLift }]} pointerEvents="box-none">
            <View style={styles.floaterRow} pointerEvents="box-none">
              <SpeedBubble kmh={fix.speedKmh} />
              {!following && !overview ? <RecenterPill onPress={() => setFollowing(true)} /> : null}
            </View>
          </View>
          <View style={[styles.prompt, { bottom: barLift + 80 }]} pointerEvents="box-none">
            <StillTherePrompt report={toConfirm[0] ?? null} onAnswer={(vote, r) => castVote.mutate({ reportId: r.id, vote })} />
          </View>
          <NavBottomBar
            eta={eta}
            durationRemainingS={progress.durationRemainingS}
            distanceRemainingM={progress.distanceRemainingM}
            pickups={pickups}
            overview={overview}
            onToggleOverview={toggleOverview}
            onReport={() => setReportOpen(true)}
            onEnd={() => void endNavigation()}
          />
        </>
      )}
      <ReportSheet visible={reportOpen} onClose={() => setReportOpen(false)} location={fix.coords} heading={fix.heading} moving={isMoving(fix.speedKmh)} />
      <ReportDetailSheet report={selectedReport} onClose={() => setSelectedReportId(null)} from={fix.coords} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  finding: { gap: spacing.md, paddingTop: spacing.xl },
  floaters: { position: 'absolute', start: spacing.sm, end: spacing.sm },
  floaterRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  prompt: { position: 'absolute', start: spacing.sm, end: spacing.sm },
});
