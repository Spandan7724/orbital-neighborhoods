// satellite.js brings a WebAssembly module with top-level await, so the worker must be an ES module.
export default { worker: { format: 'es' }, optimizeDeps: { include: ['satellite.js'] } };
