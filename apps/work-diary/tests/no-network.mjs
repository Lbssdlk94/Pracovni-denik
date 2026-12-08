// Unit tests must never contact live customer, vehicle or geocoding services.
// A test that needs HTTP supplies a local mock and restores this deny-by-default.
globalThis.fetch=async()=>{throw new Error('External network disabled for unit tests');};
