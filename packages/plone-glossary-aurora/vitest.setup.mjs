// The matchers of jest-dom, such as toHaveAttribute, for Vitest's expect.
import '@testing-library/jest-dom/vitest';
import { transferableAbortController } from 'node:util';

// React Router builds a `Request` with an `AbortSignal` for each loader and
// action. Node's `Request` accepts only Node's own `AbortSignal`, and the
// jsdom environment replaces the global `AbortController` with jsdom's, so
// every navigation in a test would throw. The tests take Node's back:
// `transferableAbortController` gives an instance of Node's class.
const NodeAbortController = transferableAbortController().constructor;
globalThis.AbortController = NodeAbortController;
globalThis.AbortSignal = new NodeAbortController().signal.constructor;
