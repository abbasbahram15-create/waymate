// AsyncStorage: in-memory mock.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Reanimated 4 / worklets: components using Reanimated render in tests. jest.resolver.js resolves the
// worklets and reanimated internals to their JS implementations; the worklets mock supplies the UI-runtime
// pieces that react-native-gesture-handler asks for (its own mocks are loaded by
// `react-native-gesture-handler/jestSetup` in package.json's setupFiles).
// With @testing-library/react-native 14, `render` and `fireEvent` are async: `await render(...)`.
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));

// Phones report the connection through expo-network; in tests the device is always online.
jest.mock('expo-network', () => ({
  getNetworkStateAsync: jest.fn(() => Promise.resolve({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })),
}));
