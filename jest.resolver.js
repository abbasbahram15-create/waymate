/**
 * Jest resolver: React Native's (from jest-expo) composed with Reanimated 4's, which resolves
 * react-native-worklets / reanimated internals to their JS (non-native) implementations so components
 * using Reanimated can render in tests.
 */
const rnResolver = require('@react-native/jest-preset/jest/resolver');
const reanimatedResolver = require('react-native-reanimated/jest/resolver');

module.exports = (request, options) =>
  reanimatedResolver(request, {
    ...options,
    defaultResolver: (req, opts) => rnResolver(req, { ...opts, defaultResolver: options.defaultResolver }),
  });
