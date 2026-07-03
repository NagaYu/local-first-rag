// The vector store is written against the real browser IndexedDB API. This polyfill lets
// its unit tests run against that same code in Node, fast, without a real browser.
import 'fake-indexeddb/auto';
