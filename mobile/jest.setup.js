// Jest setup: mock @react-native-async-storage/async-storage untuk testing,
// supaya file yang importnya (mis. ApiService.js, buat ID anonim sesi
// belajar PahamIn) tidak butuh native module asli saat dites.
// Lihat: https://react-native-async-storage.github.io/async-storage/docs/advanced/jest
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);