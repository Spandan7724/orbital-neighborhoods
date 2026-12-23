// satellite.js brings a WebAssembly module with top-level await, so the worker must be an ES module.
// The relative base lets the same build run at a domain root or in a subfolder.
export default { base: './', worker: { format: 'es' }, optimizeDeps: { include: ['satellite.js'] } };
