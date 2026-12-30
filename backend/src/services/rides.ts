/** Rides: rider side (rides-rider.ts) and driver side (rides-driver.ts). */
import type { RidesHandlers } from '../rpc/registry';
import { driverHandlers } from './rides-driver';
import { riderHandlers } from './rides-rider';

export const ridesHandlers: RidesHandlers = { ...riderHandlers, ...driverHandlers };
