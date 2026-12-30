/**
 * Google Maps base-map styles (Android, and iOS when a Google key is configured).
 * Axiaway look: warm sand land, lapis-tinted water, white streets with soft saffron highways, and muted
 * points of interest (no business pins) so community reports and the route stay the loudest thing on the map.
 * Apple Maps cannot be styled; it follows `userInterfaceStyle` instead.
 */
import type { MapStyleElement } from 'react-native-maps';

export const googleMapStyleLight: MapStyleElement[] = [
  { elementType: 'geometry', stylers: [{ color: '#F3F0E9' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#5B6170' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#F6F4EF' }, { weight: 3 }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#C9C1B1' }] },
  { featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#2B303B' }] },
  { featureType: 'administrative.neighborhood', elementType: 'labels.text.fill', stylers: [{ color: '#737887' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#EDE9DF' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#F1ECDF' }] },
  { featureType: 'poi', elementType: 'labels.icon', stylers: [{ saturation: -100 }, { lightness: 25 }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#8A8F9C' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#ECE7DB' }] },
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#DCE6CE' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#66805A' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#FFFFFF' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#E2DACB' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#5B6170' }] },
  { featureType: 'road', elementType: 'labels.text.stroke', stylers: [{ color: '#FFFFFF' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#FBE1A2' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#E7BC63' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#5C4510' }] },
  { featureType: 'road.highway.controlled_access', elementType: 'geometry.fill', stylers: [{ color: '#F8CF78' }] },
  { featureType: 'road.highway.controlled_access', elementType: 'geometry.stroke', stylers: [{ color: '#DDA43C' }] },
  { featureType: 'road.local', elementType: 'labels.text.fill', stylers: [{ color: '#8A8F9C' }] },
  { featureType: 'transit', elementType: 'labels.icon', stylers: [{ saturation: -100 }, { lightness: 20 }] },
  { featureType: 'transit.line', elementType: 'geometry', stylers: [{ color: '#D9D1C2' }] },
  { featureType: 'transit.station', elementType: 'labels.text.fill', stylers: [{ color: '#8A8F9C' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#BCD0F5' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#2C4A9E' }] },
  { featureType: 'water', elementType: 'labels.text.stroke', stylers: [{ color: '#E6ECFD' }] },
];

export const googleMapStyleDark: MapStyleElement[] = [
  { elementType: 'geometry', stylers: [{ color: '#0E1322' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8C94AB' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0A0E1A' }, { weight: 3 }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#2A3350' }] },
  { featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#C7CDDC' }] },
  { featureType: 'administrative.neighborhood', elementType: 'labels.text.fill', stylers: [{ color: '#737C96' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#111727' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#0F1524' }] },
  { featureType: 'poi', elementType: 'labels.icon', stylers: [{ saturation: -100 }, { lightness: -45 }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#646D88' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#121A2C' }] },
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#10241F' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#4C7A63' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#1E2640' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#0D1221' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#8C94AB' }] },
  { featureType: 'road', elementType: 'labels.text.stroke', stylers: [{ color: '#0A0E1A' }] },
  { featureType: 'road.arterial', elementType: 'geometry.fill', stylers: [{ color: '#252E4B' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#4A3C1D' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#2A2211' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#E3C27A' }] },
  { featureType: 'road.highway.controlled_access', elementType: 'geometry.fill', stylers: [{ color: '#5B4819' }] },
  { featureType: 'road.local', elementType: 'labels.text.fill', stylers: [{ color: '#6B7490' }] },
  { featureType: 'transit', elementType: 'labels.icon', stylers: [{ saturation: -100 }, { lightness: -30 }] },
  { featureType: 'transit.line', elementType: 'geometry', stylers: [{ color: '#262E48' }] },
  { featureType: 'transit.station', elementType: 'labels.text.fill', stylers: [{ color: '#6B7490' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0C1B40' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#5B7BC9' }] },
  { featureType: 'water', elementType: 'labels.text.stroke', stylers: [{ color: '#0A0E1A' }] },
];

export const googleMapStyles = { light: googleMapStyleLight, dark: googleMapStyleDark } as const;
