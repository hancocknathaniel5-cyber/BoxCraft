/* PicoCraft 4.22 client-only shader mod API.
 * Mods register declarative TSL materials/effect profiles through the renderer.
 * WGSL is compile-validated only; arbitrary GPU pipelines are not exposed.
 */
export function createShaderModRuntime(renderer) {
  if (!renderer || renderer.backend !== 'WebGPU') throw new Error('Shader mods require the strict WebGPU renderer.');
  const ID = /^[a-z0-9][a-z0-9._-]{1,47}$/;
  const installed = new Map();
  function register(definition) {
    if (!definition || typeof definition !== 'object') throw new TypeError('Shader mod definition must be an object.');
    const id = String(definition.id || '').toLowerCase();
    if (!ID.test(id) || installed.has(id)) throw new Error('Invalid or duplicate shader mod ID.');
    const createdMaterials = [], createdEffects = [];
    try {
      for (const material of (Array.isArray(definition.materials) ? definition.materials : []).slice(0, 8)) {
        const result = renderer.registerShaderMaterial(id + '.' + String(material.id || ''), material);
        createdMaterials.push(result.id);
      }
      for (const effect of (Array.isArray(definition.effects) ? definition.effects : []).slice(0, 6)) {
        const result = renderer.registerShaderEffect(id + '.' + String(effect.id || ''), effect);
        createdEffects.push(result.id);
      }
      const record = { id, name: String(definition.name || id).slice(0, 64), materials: createdMaterials, effects: createdEffects };
      installed.set(id, record);
      return { ...record, status: 'registered' };
    } catch (error) {
      for (const key of createdMaterials) renderer.removeShaderMaterial(key);
      for (const key of createdEffects) renderer.removeShaderEffect(key);
      throw error;
    }
  }
  function remove(id) {
    id = String(id || '').toLowerCase();
    const record = installed.get(id);
    if (!record) return false;
    for (const key of record.materials) renderer.removeShaderMaterial(key);
    for (const key of record.effects) renderer.removeShaderEffect(key);
    installed.delete(id);
    return true;
  }
  return Object.freeze({
    register,
    remove,
    setEffectEnabled(id, enabled) { return renderer.setShaderEffectEnabled(String(id || '').toLowerCase(), enabled); },
    validateWGSL(source) { return renderer.validateWGSL(source); },
    getStats() { return { ...renderer.getShaderModStats(), installedMods: Array.from(installed.values()).map(x => ({ ...x })) }; },
    attachMaterial(mesh, id) { return renderer.attachShaderMaterial(mesh, String(id || '').toLowerCase()); }
  });
}
if (typeof window !== 'undefined') {
  window.PicoCraftShaderMods = Object.freeze({ create: createShaderModRuntime, apiVersion: 1 });
}
