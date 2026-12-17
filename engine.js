/*
 * BoxCraft voxel gameplay engine backed by Three.js r187 WebGPU.
 * World simulation stays here; the Three.js scene and GPU pipeline live in renderer-webgpu.js.
 * Public API: window.BoxCraft.create({ canvas, seed, mode }) (aliased to window.PicoCraft)
 */
(function (global) {
  'use strict';

  // UPDATE ID: 9.0.0-realms-and-horizons.

  // Resolve sibling modules against this script's real URL. Dynamic import() in a
  // classic script loaded cross-origin can otherwise inherit an about:blank base.
  const ENGINE_SCRIPT_URL = (global.document && global.document.currentScript && global.document.currentScript.src)
    ? global.document.currentScript.src
    : (global.document ? global.document.baseURI : global.location.href);
  const WEBGPU_RENDERER_URL = new URL('./renderer-webgpu.js?v=9.0.0-realms-and-horizons', ENGINE_SCRIPT_URL).href;

  const VERSION = '9.0.0-desert-expansion';
  const CHUNK_SIZE = 16;
  const WORLD_MIN_Y = -100;
  const WORLD_MAX_Y = 60;
  const WORLD_HEIGHT = WORLD_MAX_Y - WORLD_MIN_Y + 1;
  const MAX_RAY_DISTANCE = 10;
  const AIR = 0;

  const BLOCKS = {
    0: { name: 'Air', solid: false, color: [0, 0, 0] },
    1: { name: 'Grass', solid: true, color: [0.36, 0.68, 0.29] },
    2: { name: 'Dirt', solid: true, color: [0.48, 0.32, 0.20] },
    3: { name: 'Stone', solid: true, color: [0.48, 0.50, 0.52] },
    4: { name: 'Oak Log', solid: true, color: [0.48, 0.34, 0.19] },
    5: { name: 'Leaves', solid: true, color: [0.20, 0.48, 0.19] },
    6: { name: 'Sand', solid: true, color: [0.78, 0.70, 0.48] },
    7: { name: 'Bedrock', solid: true, color: [0.20, 0.21, 0.22] },
    8: { name: 'Coal Ore', solid: true, color: [0.28, 0.29, 0.30] },
    9: { name: 'Planks', solid: true, color: [0.67, 0.48, 0.27] },
    10: { name: 'Cobblestone', solid: true, color: [0.40, 0.42, 0.43] },
    11: { name: 'Glass', solid: true, transparent: true, color: [0.58, 0.78, 0.82] },
    12: { name: 'Torch', solid: false, placeable: true, color: [0.95, 0.72, 0.30] },
    13: { name: 'Iron Ore', solid: true, color: [0.66, 0.52, 0.43] },
    14: { name: 'Gold Ore', solid: true, color: [0.91, 0.72, 0.22] },
    15: { name: 'Diamond Ore', solid: true, color: [0.25, 0.84, 0.83] },
    16: { name: 'Copper Ore', solid: true, color: [0.75, 0.42, 0.25] },
    17: { name: 'Crafting Table', solid: true, color: [0.58, 0.36, 0.19] },
    18: { name: 'Stick', solid: false, color: [0.66, 0.45, 0.25] },
    19: { name: 'Wooden Pickaxe', solid: false, color: [0.66, 0.45, 0.25] },
    20: { name: 'Stone Pickaxe', solid: false, color: [0.55, 0.57, 0.58] },
    21: { name: 'Iron Pickaxe', solid: false, color: [0.78, 0.79, 0.82] },
    22: { name: 'Raw Porkchop', solid: false, color: [0.86, 0.42, 0.43] },
    23: { name: 'Raw Beef', solid: false, color: [0.62, 0.27, 0.25] },
    24: { name: 'Raw Mutton', solid: false, color: [0.76, 0.43, 0.42] },
    25: { name: 'Wooden Sword', solid: false, color: [0.65, 0.44, 0.24] },
    26: { name: 'Stone Sword', solid: false, color: [0.55, 0.57, 0.59] },
    27: { name: 'Iron Sword', solid: false, color: [0.80, 0.83, 0.86] },
    28: { name: 'Snow Block', solid: true, color: [0.88, 0.94, 1.00] },
    29: { name: 'Sandstone', solid: true, color: [0.78, 0.67, 0.43] },
    30: { name: 'Cactus', solid: true, color: [0.20, 0.48, 0.27] },
    31: { name: 'Ice', solid: true, color: [0.66, 0.86, 0.96] },
    32: { name: 'Mossy Stone', solid: true, color: [0.37, 0.48, 0.36] },
    33: { name: 'Spruce Leaves', solid: true, color: [0.15, 0.34, 0.25] },
    34: { name: 'Furnace', solid: true, color: [0.40, 0.42, 0.44] },
    35: { name: 'Iron Ingot', solid: false, color: [0.78, 0.81, 0.84] },
    36: { name: 'Gold Ingot', solid: false, color: [0.95, 0.76, 0.24] },
    37: { name: 'Copper Ingot', solid: false, color: [0.82, 0.49, 0.30] },
    38: { name: 'Cooked Porkchop', solid: false, color: [0.72, 0.35, 0.27] },
    39: { name: 'Cooked Beef', solid: false, color: [0.53, 0.24, 0.18] },
    40: { name: 'Cooked Mutton', solid: false, color: [0.70, 0.36, 0.29] },
    41: { name: 'Iron Helmet', solid: false, color: [0.72, 0.76, 0.80] },
    42: { name: 'Iron Chestplate', solid: false, color: [0.72, 0.76, 0.80] },
    43: { name: 'Iron Leggings', solid: false, color: [0.72, 0.76, 0.80] },
    44: { name: 'Iron Boots', solid: false, color: [0.72, 0.76, 0.80] },
    45: { name: 'Red Wool', solid: true, color: [0.82, 0.20, 0.20] },
    46: { name: 'Orange Wool', solid: true, color: [0.95, 0.43, 0.14] },
    47: { name: 'Yellow Wool', solid: true, color: [0.95, 0.82, 0.20] },
    48: { name: 'Lime Wool', solid: true, color: [0.58, 0.82, 0.20] },
    49: { name: 'Green Wool', solid: true, color: [0.20, 0.58, 0.28] },
    50: { name: 'Cyan Wool', solid: true, color: [0.20, 0.72, 0.72] },
    51: { name: 'Light Blue Wool', solid: true, color: [0.35, 0.66, 0.92] },
    52: { name: 'Blue Wool', solid: true, color: [0.20, 0.32, 0.82] },
    53: { name: 'Purple Wool', solid: true, color: [0.52, 0.28, 0.78] },
    54: { name: 'Magenta Wool', solid: true, color: [0.82, 0.28, 0.66] },
    55: { name: 'Pink Wool', solid: true, color: [0.94, 0.55, 0.68] },
    56: { name: 'Black Wool', solid: true, color: [0.16, 0.17, 0.19] },
    57: { name: 'Bed', solid: true, color: [0.82, 0.22, 0.24] },
    58: { name: 'Wooden Axe', solid: false, color: [0.66, 0.45, 0.25] },
    59: { name: 'Stone Axe', solid: false, color: [0.55, 0.57, 0.58] },
    60: { name: 'Iron Axe', solid: false, color: [0.80, 0.83, 0.86] },
    61: { name: 'Wooden Shovel', solid: false, color: [0.66, 0.45, 0.25] },
    62: { name: 'Stone Shovel', solid: false, color: [0.55, 0.57, 0.58] },
    63: { name: 'Iron Shovel', solid: false, color: [0.80, 0.83, 0.86] },
    64: { name: 'Water Source', solid: false, transparent: true, liquid: true, color: [0.18, 0.48, 0.78] },
    65: { name: 'Birch Log', solid: true, color: [0.78, 0.75, 0.61] },
    66: { name: 'Birch Leaves', solid: true, color: [0.38, 0.66, 0.36] },
    67: { name: 'Mud', solid: true, color: [0.36, 0.30, 0.23] },
    68: { name: 'Gravel', solid: true, color: [0.53, 0.53, 0.50] },
    69: { name: 'Emerald', solid: false, color: [0.20, 0.82, 0.48] },
    70: { name: 'White Wool', solid: true, color: [0.91, 0.91, 0.88] },
    71: { name: 'Light Grey Wool', solid: true, color: [0.69, 0.70, 0.70] },
    72: { name: 'Grey Wool', solid: true, color: [0.39, 0.40, 0.42] },
    73: { name: 'Brown Wool', solid: true, color: [0.48, 0.32, 0.20] },
    74: { name: 'Deepslate', solid: true, color: [0.25, 0.27, 0.29] },
    75: { name: 'Cobbled Deepslate', solid: true, color: [0.30, 0.32, 0.34] },
    76: { name: 'Polished Deepslate', solid: true, color: [0.29, 0.31, 0.33] },
    77: { name: 'Deepslate Bricks', solid: true, color: [0.27, 0.29, 0.31] },
    78: { name: 'Deepslate Tiles', solid: true, color: [0.24, 0.26, 0.28] },
    79: { name: 'Deepslate Coal Ore', solid: true, color: [0.22, 0.23, 0.24] },
    80: { name: 'Deepslate Iron Ore', solid: true, color: [0.45, 0.37, 0.34] },
    81: { name: 'Deepslate Gold Ore', solid: true, color: [0.67, 0.53, 0.22] },
    82: { name: 'Deepslate Diamond Ore', solid: true, color: [0.18, 0.58, 0.59] },
    83: { name: 'Deepslate Copper Ore', solid: true, color: [0.53, 0.31, 0.23] },
    84: { name: 'Mythril Ore', solid: true, color: [0.35, 0.58, 0.72] },
    85: { name: 'Azure Crystal Ore', solid: true, color: [0.30, 0.62, 0.78] },
    86: { name: 'Void Shard Ore', solid: true, color: [0.38, 0.28, 0.48] },
    87: { name: 'Cloud', solid: false, color: [0.82, 0.86, 0.88] },
    88: { name: 'Red Coral Block', solid: true, color: [0.72, 0.31, 0.34] },
    89: { name: 'Orange Coral Block', solid: true, color: [0.82, 0.48, 0.25] },
    90: { name: 'Blue Coral Block', solid: true, color: [0.30, 0.52, 0.72] },
    91: { name: 'Purple Coral Block', solid: true, color: [0.58, 0.39, 0.69] },
    92: { name: 'Prismarine', solid: true, color: [0.36, 0.61, 0.56] },
    93: { name: 'Sea Lantern', solid: true, color: [0.62, 0.75, 0.65] },
    94: { name: 'Seagrass', solid: false, placeable: true, color: [0.22, 0.48, 0.34] },
    95: { name: 'Kelp', solid: false, placeable: true, color: [0.18, 0.39, 0.28] },
    96: { name: 'Sponge', solid: true, color: [0.78, 0.69, 0.31] },
    97: { name: 'Shell', solid: false, color: [0.87, 0.77, 0.65] },
    98: { name: 'Bookshelf', solid: true, color: [0.55, 0.34, 0.19] },
    99: { name: 'Barrel', solid: true, color: [0.58, 0.39, 0.22] },
    100: { name: 'Composter', solid: true, color: [0.48, 0.34, 0.20] },
    101: { name: 'Bell', solid: true, color: [0.85, 0.65, 0.22] },
    102: { name: 'Lantern', solid: false, placeable: true, color: [0.92, 0.70, 0.34] },
    103: { name: 'Chain', solid: false, placeable: true, color: [0.48, 0.50, 0.53] },
    104: { name: 'Lever', solid: false, placeable: true, color: [0.52, 0.43, 0.31] },
    105: { name: 'Stone Button', solid: false, placeable: true, color: [0.55, 0.57, 0.59] },
    106: { name: 'Pressure Plate', solid: false, placeable: true, color: [0.62, 0.52, 0.38] },
    107: { name: 'Piston', solid: true, color: [0.58, 0.48, 0.34] },
    108: { name: 'Sticky Piston', solid: true, color: [0.32, 0.55, 0.34] },
    109: { name: 'Copper Lamp', solid: true, color: [0.72, 0.43, 0.28] },
    110: { name: 'Oak Door', solid: true, color: [0.57, 0.38, 0.22] },
    131: { name: 'Oak Door (upper)', solid: true, internal: true, color: [0.57, 0.38, 0.22] },
    132: { name: 'Oak Door (open)', solid: false, internal: true, color: [0.57, 0.38, 0.22] },
    133: { name: 'Oak Door (open upper)', solid: false, internal: true, color: [0.57, 0.38, 0.22] },
    111: { name: 'Oak Stairs', solid: true, color: [0.62, 0.43, 0.25] },
    112: { name: 'Oak Slab', solid: true, color: [0.66, 0.47, 0.28] },
    113: { name: 'Powered Lever', solid: false, placeable: true, color: [0.78, 0.57, 0.30] },
    114: { name: 'Lit Copper Lamp', solid: true, color: [0.95, 0.69, 0.30] },
    115: { name: 'Extended Piston', solid: true, color: [0.67, 0.57, 0.41] },
    116: { name: 'Flowing Water 1', solid: false, transparent: true, liquid: true, color: [0.18, 0.48, 0.78] },
    117: { name: 'Flowing Water 2', solid: false, transparent: true, liquid: true, color: [0.18, 0.48, 0.78] },
    118: { name: 'Flowing Water 3', solid: false, transparent: true, liquid: true, color: [0.18, 0.48, 0.78] },
    119: { name: 'Flowing Water 4', solid: false, transparent: true, liquid: true, color: [0.18, 0.48, 0.78] },
    120: { name: 'Flowing Water 5', solid: false, transparent: true, liquid: true, color: [0.18, 0.48, 0.78] },
    121: { name: 'Flowing Water 6', solid: false, transparent: true, liquid: true, color: [0.18, 0.48, 0.78] },
    122: { name: 'Puddle', solid: false, transparent: true, liquid: true, color: [0.18, 0.48, 0.78] },
    123: { name: 'Moss Block', solid: true, color: [0.25, 0.48, 0.25] },
    124: { name: 'Glow Berries', solid: false, placeable: true, color: [0.95, 0.62, 0.24] },
    125: { name: 'Dripstone', solid: true, color: [0.55, 0.39, 0.27] },
    126: { name: 'Pointed Dripstone', solid: false, placeable: true, color: [0.62, 0.46, 0.33] },
    127: { name: 'Cherry Log', solid: true, color: [0.55, 0.32, 0.29] },
    128: { name: 'Cherry Leaves', solid: true, color: [0.82, 0.48, 0.65] },
    129: { name: 'Pink Petals', solid: false, placeable: true, color: [0.91, 0.61, 0.75] },
    130: { name: 'Autumn Leaves', solid: true, color: [0.72, 0.37, 0.18] },
    134: { name: 'Bucket', solid: false, color: [0.70, 0.76, 0.81] },
    135: { name: 'Water Bucket', solid: false, color: [0.34, 0.67, 0.88] },
    136: { name: 'Tall Grass', solid: false, placeable: true, model: 'plant', color: [0.32, 0.62, 0.25] },
    137: { name: 'Fern', solid: false, placeable: true, model: 'plant', color: [0.22, 0.52, 0.28] },
    138: { name: 'Poppy', solid: false, placeable: true, model: 'plant', color: [0.86, 0.22, 0.20] },
    139: { name: 'Daisy', solid: false, placeable: true, model: 'plant', color: [0.92, 0.89, 0.75] },
    140: { name: 'Blue Orchid', solid: false, placeable: true, model: 'plant', color: [0.38, 0.62, 0.85] },
    141: { name: 'Dead Bush', solid: false, placeable: true, model: 'plant', color: [0.56, 0.39, 0.22] },
    142: { name: 'Lily Pad', solid: false, placeable: true, model: 'plant', color: [0.22, 0.51, 0.27] },
    143: { name: 'Small Flower Mix', solid: false, placeable: true, model: 'plant', color: [0.88, 0.58, 0.72] },
    144: { name: 'Lava', solid: false, placeable: true, liquid: true, color: [1.00, 0.28, 0.055] },
    145: { name: 'Diamond', solid: false, color: [0.30, 0.91, 0.88], material: 'diamond' },
    146: { name: 'Diamond Pickaxe', solid: false, color: [0.30, 0.91, 0.88], material: 'diamond' },
    147: { name: 'Diamond Sword', solid: false, color: [0.30, 0.91, 0.88], material: 'diamond' },
    148: { name: 'Diamond Axe', solid: false, color: [0.30, 0.91, 0.88], material: 'diamond' },
    149: { name: 'Diamond Shovel', solid: false, color: [0.30, 0.91, 0.88], material: 'diamond' },
    150: { name: 'Acacia Leaves', solid: true, color: [0.40, 0.53, 0.25] },
    151: { name: 'Amethyst Crystal', solid: true, color: [0.68, 0.42, 0.88] },
    152: { name: 'Amethyst Shard', solid: false, color: [0.76, 0.52, 0.96] },
    153: { name: 'Spyglass', solid: false, color: [0.78, 0.56, 0.30] },
    154: { name: 'Campfire', solid: true, color: [0.85, 0.46, 0.16] },
    155: { name: 'TNT', solid: true, color: [0.82, 0.22, 0.18] },
    156: { name: 'Emerald Block', solid: true, color: [0.18, 0.82, 0.44] },
    157: { name: 'Diamond Block', solid: true, color: [0.24, 0.88, 0.86] },
    158: { name: 'Gold Block', solid: true, color: [0.96, 0.78, 0.22] },
    159: { name: 'Amethyst Lamp', solid: true, color: [0.82, 0.64, 0.98] },
    160: { name: 'Glider Wings', solid: false, color: [0.88, 0.86, 0.78] },
    161: { name: 'Wayfinder Compass', solid: false, color: [0.74, 0.78, 0.82] },
    162: { name: 'Golden Apple', solid: false, color: [0.98, 0.82, 0.22] },
    163: { name: 'Obsidian Bricks', solid: true, color: [0.16, 0.11, 0.24] },
    164: { name: 'Magma Bricks', solid: true, color: [0.62, 0.22, 0.09] },
    171: { name: 'Farmland', solid: true, color: [0.42, 0.28, 0.17] },
    172: { name: 'Hydrated Farmland', solid: true, color: [0.30, 0.19, 0.11] },
    173: { name: 'Wheat Stage 1', solid: false, placeable: true, model: 'plant', color: [0.38, 0.68, 0.26] },
    174: { name: 'Wheat Stage 2', solid: false, placeable: true, model: 'plant', color: [0.46, 0.74, 0.28] },
    175: { name: 'Wheat Stage 3', solid: false, placeable: true, model: 'plant', color: [0.72, 0.76, 0.28] },
    176: { name: 'Mature Wheat', solid: false, placeable: true, model: 'plant', color: [0.88, 0.78, 0.32] },
    177: { name: 'Carrot Stage 1', solid: false, placeable: true, model: 'plant', color: [0.36, 0.65, 0.26] },
    178: { name: 'Carrot Stage 2', solid: false, placeable: true, model: 'plant', color: [0.42, 0.72, 0.28] },
    179: { name: 'Carrot Stage 3', solid: false, placeable: true, model: 'plant', color: [0.55, 0.75, 0.28] },
    180: { name: 'Mature Carrot', solid: false, placeable: true, model: 'plant', color: [0.95, 0.52, 0.18] },
    181: { name: 'Chest', solid: true, color: [0.65, 0.44, 0.22] },
    182: { name: 'Vault Mossy Brick', solid: true, color: [0.36, 0.46, 0.38] },
    183: { name: 'Wooden Hoe', solid: false, color: [0.66, 0.45, 0.25], material: 'wood' },
    184: { name: 'Stone Hoe', solid: false, color: [0.55, 0.57, 0.58], material: 'stone' },
    185: { name: 'Iron Hoe', solid: false, color: [0.80, 0.83, 0.86], material: 'iron' },
    186: { name: 'Wheat Seeds', solid: false, placeable: true, color: [0.62, 0.72, 0.32] },
    187: { name: 'Wheat', solid: false, color: [0.88, 0.78, 0.34] },
    188: { name: 'Bread', solid: false, color: [0.78, 0.52, 0.26] },
    189: { name: 'Carrot', solid: false, placeable: true, color: [0.96, 0.52, 0.16] },
    190: { name: 'Bow', solid: false, color: [0.58, 0.38, 0.20] },
    191: { name: 'Arrow', solid: false, color: [0.82, 0.82, 0.82] },
    192: { name: 'Shield', solid: false, color: [0.65, 0.58, 0.50] },
    193: { name: 'Bone', solid: false, color: [0.92, 0.90, 0.85] },
    194: { name: 'Bone Meal', solid: false, color: [0.96, 0.97, 0.94] },
    195: { name: 'String', solid: false, color: [0.94, 0.94, 0.95] },
    196: { name: 'Basalt Pillar', solid: true, color: [0.22, 0.23, 0.26] },
    197: { name: 'Volcanic Ash', solid: true, color: [0.29, 0.28, 0.31] },
    198: { name: 'Magma Block', solid: true, color: [0.76, 0.26, 0.08] },
    199: { name: 'Obsidian', solid: true, color: [0.11, 0.07, 0.17] }
  };

  const registeredMods = new Map();
  let nextModBlockId = 200;
  let modRegistryLocked = false;
  function normalizeModColor(value) {
    if (Array.isArray(value) && value.length >= 3) return value.slice(0,3).map(v => { const n=Number(v); return Number.isFinite(n) ? clamp(n > 1 ? n/255 : n,0,1) : 0.62; });
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return [1,3,5].map(i => parseInt(value.slice(i,i+2),16)/255);
    return [0.62,0.62,0.66];
  }
  function modTextSeed(value) {
    let hash = 2166136261;
    const text = String(value || '');
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash | 0;
  }
  const MOD_ENTITY_BEHAVIOURS = new Set(['wander','follow_player','avoid_player','guard','stationary']);
  const MOD_ENTITY_MODELS = new Set(['orb','quadruped','humanoid']);
  function registerMod(definition) {
    if (modRegistryLocked) throw new Error('Stop the current world before changing its mod set.');
    if (!definition || typeof definition !== 'object') throw new TypeError('A mod must export a definition object.');
    const id=String(definition.id||'').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{1,47}$/.test(id)) throw new Error('Invalid mod id.');
    if (registeredMods.has(id)) throw new Error('Mod already registered: '+id);
    if (definition.apiVersion != null && ![1,2,3].includes(Number(definition.apiVersion))) throw new Error('Unsupported BoxCraft Mod API version.');
    const allocated=[], idsByName=new Map();
    for (const source of (Array.isArray(definition.blocks)?definition.blocks:[])) {
      if (!source || typeof source!=='object' || !String(source.name||'').trim()) continue;
      while(nextModBlockId<=255 && BLOCKS[nextModBlockId]) nextModBlockId++;
      if(nextModBlockId>255) throw new Error('BoxCraft mod block limit reached (56 custom blocks).');
      const blockId=nextModBlockId++, name=String(source.name).slice(0,40);
      BLOCKS[blockId]={
        name, solid:source.solid!==false, transparent:source.transparent===true,
        placeable:source.placeable!==false, model:source.model==='plant'?'plant':'cube',
        color:normalizeModColor(source.color), modId:id
      };
      allocated.push({id:blockId,name});
      idsByName.set(name.toLowerCase(),blockId);
    }
    const resolveItem=value=>{
      if (Number.isInteger(Number(value)) && Number(value)>0 && BLOCKS[Number(value)]) return Number(value);
      return idsByName.get(String(value||'').toLowerCase()) || 0;
    };
    const resolveBlock=value=>{
      const custom=resolveItem(value);
      if(custom)return custom;
      const name=String(value||'').trim().toLowerCase();
      for(const [blockId,block] of Object.entries(BLOCKS)) {
        if(blockId!=='0' && block && String(block.name||'').toLowerCase()===name) return Number(blockId);
      }
      return 0;
    };
    const recipes=[];
    for (const recipe of (Array.isArray(definition.recipes)?definition.recipes:[])) {
      if (!recipe || !Array.isArray(recipe.pattern) || !recipe.pattern.length || !recipe.output) continue;
      const pattern=recipe.pattern.map(row=>Array.isArray(row)?row.map(cell=>cell===0||cell==null?0:resolveItem(cell)):[]);
      const outputId=resolveItem(recipe.output.item ?? recipe.output.id);
      if (!outputId || pattern.some(row=>!row.length)) continue;
      recipes.push({
        name:String(recipe.name||'Mod Recipe').slice(0,48),
        pattern,
        output:{id:outputId,count:clamp(Math.floor(Number(recipe.output.count)||1),1,64)}
      });
    }
    const worldFeatures=[];
    for (const feature of (Array.isArray(definition.worldFeatures)?definition.worldFeatures:[])) {
      if (!feature || typeof feature!=='object') continue;
      const blockId=resolveItem(feature.block);
      if (!blockId || BLOCKS[blockId].model!=='plant') continue;
      worldFeatures.push({
        blockId,
        biomes:Array.isArray(feature.biomes)?feature.biomes.map(String).slice(0,12):[],
        chance:clamp(Number(feature.chance)||0,0,0.35),
        type:feature.type==='cave'?'cave':'surface',
        minY:Number.isFinite(Number(feature.minY))?clamp(Number(feature.minY),WORLD_MIN_Y,WORLD_MAX_Y):WORLD_MIN_Y+1,
        maxY:Number.isFinite(Number(feature.maxY))?clamp(Number(feature.maxY),WORLD_MIN_Y,WORLD_MAX_Y):WORLD_MAX_Y
      });
    }

    // ABI v2 entities use a small built-in behaviour set. Mods describe their
    // entities; the engine owns collision, navigation, scheduling and rendering.
    const entities=[];
    for(const source of (Array.isArray(definition.entities)?definition.entities:[]).slice(0,12)) {
      if(!source || typeof source!=='object') continue;
      const entityTypeId=String(source.id||'').trim().toLowerCase();
      if(!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(entityTypeId)) continue;
      const spawn=source.spawn && typeof source.spawn==='object' ? source.spawn : {};
      const model=MOD_ENTITY_MODELS.has(String(source.model||'')) ? String(source.model) : 'quadruped';
      const behaviour=MOD_ENTITY_BEHAVIOURS.has(String(source.behaviour||source.behavior||'')) ? String(source.behaviour||source.behavior) : 'wander';
      const minY=Number.isFinite(Number(spawn.minY))?clamp(Number(spawn.minY),WORLD_MIN_Y+1,WORLD_MAX_Y):WORLD_MIN_Y+1;
      const maxY=Number.isFinite(Number(spawn.maxY))?clamp(Number(spawn.maxY),minY,WORLD_MAX_Y):WORLD_MAX_Y;
      const groupMin=clamp(Math.floor(Number(spawn.groupMin)||1),1,2);
      const groupMax=clamp(Math.floor(Number(spawn.groupMax)||groupMin),groupMin,3);
      entities.push({
        id:id+':'+entityTypeId, typeId:entityTypeId,
        name:String(source.name||entityTypeId).slice(0,48),
        model, behaviour, color:normalizeModColor(source.color),
        scale:clamp(Number(source.scale)||1,0.35,1.5),
        radius:clamp(Number(source.radius)||0.23,0.12,0.55),
        height:clamp(Number(source.height)||0.9,0.45,1.8),
        health:clamp(Math.floor(Number(source.health)||6),1,40),
        speed:clamp(Number(source.speed)||0.48,0.12,1.2),
        seedSalt:modTextSeed(id+':'+entityTypeId),
        spawn:{
          biomes:Array.isArray(spawn.biomes)?spawn.biomes.map(String).slice(0,12):[],
          chance:clamp(Number(spawn.chance)||0,0,0.12),
          minY,maxY,groupMin,groupMax
        }
      });
    }

    // Structures are immutable block-offset templates. A seeded region grid
    // chooses anchors; every chunk independently places only its own slice.
    const structures=[];
    for(const source of (Array.isArray(definition.structures)?definition.structures:[]).slice(0,12)) {
      if(!source || typeof source!=='object' || !Array.isArray(source.blocks) || !source.blocks.length) continue;
      const structureId=String(source.id||'').trim().toLowerCase();
      if(!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(structureId)) continue;
      const blocks=[];
      for(const item of source.blocks.slice(0,64)) {
        if(!item || typeof item!=='object') continue;
        const blockId=resolveBlock(item.block);
        const x=Math.floor(Number(item.x)||0), y=Math.floor(Number(item.y)||0), z=Math.floor(Number(item.z)||0);
        if(!blockId || !BLOCKS[blockId] || Math.abs(x)>8 || Math.abs(y)>8 || Math.abs(z)>8) continue;
        blocks.push({x,y,z,blockId});
      }
      if(!blocks.length) continue;
      const radius=blocks.reduce((value,item)=>Math.max(value,Math.abs(item.x),Math.abs(item.z)),0);
      structures.push({
        id:id+':'+structureId,
        seedSalt:modTextSeed(id+':'+structureId),
        gridSize:clamp(Math.floor(Number(source.gridSize)||64),32,128),
        chance:clamp(Number(source.chance)||0,0,0.25),
        biomes:Array.isArray(source.biomes)?source.biomes.map(String).slice(0,12):[],
        blocks,radius
      });
    }

    // ABI v3 custom biomes are declarative and bounded. Terrain sampling, chunk
    // scheduling and block writes remain owned by the engine (no JS callbacks).
    const biomes=[];
    const validClimateRange=(value,fallback)=>{
      if(!Array.isArray(value)||value.length!==2)return fallback;
      const min=Number(value[0]),max=Number(value[1]);
      if(!Number.isFinite(min)||!Number.isFinite(max)||min<0||max>1||min>max)return fallback;
      return [min,max];
    };
    const profileNames=new Set(['rolling','dunes','ridges','mesa','flat']);
    for(const source of (Array.isArray(definition.biomes)?definition.biomes:[]).slice(0,8)) {
      if(!source||typeof source!=='object')continue;
      const biomeTypeId=String(source.id||'').trim().toLowerCase();
      if(!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(biomeTypeId))continue;
      const topBlock=resolveBlock(source.topBlock??'Grass');
      const fillerBlock=resolveBlock(source.fillerBlock??'Dirt');
      if(!topBlock||!fillerBlock||!BLOCKS[topBlock]||!BLOCKS[fillerBlock])continue;
      const profile=profileNames.has(String(source.terrainProfile||'rolling'))?String(source.terrainProfile||'rolling'):'rolling';
      const minY=Number.isFinite(Number(source.minY))?clamp(Number(source.minY),WORLD_MIN_Y,WORLD_MAX_Y):WORLD_MIN_Y+1;
      const maxY=Number.isFinite(Number(source.maxY))?clamp(Number(source.maxY),minY,WORLD_MAX_Y):WORLD_MAX_Y;
      biomes.push({
        id:id+':'+biomeTypeId,typeId:biomeTypeId,name:String(source.name||biomeTypeId).slice(0,48),
        temperatureRange:validClimateRange(source.temperature,[0.25,0.65]),
        moistureRange:validClimateRange(source.moisture,[0.35,0.75]),
        minY,maxY,topBlock,fillerBlock,terrainProfile:profile,
        terrainStrength:clamp(Number(source.terrainStrength)||0,0,8),
        terrainScale:clamp(Number(source.terrainScale)||0.012,0.002,0.05),
        priority:clamp(Math.floor(Number(source.priority)||0),0,100),
        seedSalt:modTextSeed(id+':biome:'+biomeTypeId)
      });
    }

    const terrainModifiers=[];
    for(const source of (Array.isArray(definition.terrainModifiers)?definition.terrainModifiers:[]).slice(0,8)) {
      if(!source||typeof source!=='object')continue;
      const modifierId=String(source.id||'').trim().toLowerCase();
      if(!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(modifierId))continue;
      const profile=profileNames.has(String(source.profile||''))?String(source.profile):'rolling';
      const minTemperature=clamp(Number(source.minTemperature)||0,0,1);
      const maxTemperature=clamp(Number(source.maxTemperature??1),0,1);
      const minMoisture=clamp(Number(source.minMoisture)||0,0,1);
      const maxMoisture=clamp(Number(source.maxMoisture??1),0,1);
      if(minTemperature>maxTemperature||minMoisture>maxMoisture)continue;
      const minY=Number.isFinite(Number(source.minY))?clamp(Number(source.minY),WORLD_MIN_Y,WORLD_MAX_Y):WORLD_MIN_Y;
      const maxY=Number.isFinite(Number(source.maxY))?clamp(Number(source.maxY),minY,WORLD_MAX_Y):WORLD_MAX_Y;
      terrainModifiers.push({
        id:id+':'+modifierId,profile,minTemperature,maxTemperature,minMoisture,maxMoisture,minY,maxY,
        strength:clamp(Number(source.strength)||0,0,8),
        scale:clamp(Number(source.scale)||0.012,0.002,0.05),
        seedSalt:modTextSeed(id+':terrain:'+modifierId)
      });
    }

    const record=Object.freeze({
      id, name:String(definition.name||id).slice(0,60),
      version:String(definition.version||'1.0.0').slice(0,24),
      blocks:allocated, recipes, worldFeatures, entities, structures, biomes, terrainModifiers,
      onWorldReady:typeof definition.onWorldReady==='function'?definition.onWorldReady:null
    });
    registeredMods.set(id,record);
    return {
      id:record.id,name:record.name,version:record.version,
      blocks:allocated.map(block=>({...block})),
      recipes:recipes.length,worldFeatures:worldFeatures.length,
      entities:entities.length,structures:structures.length,biomes:biomes.length,terrainModifiers:terrainModifiers.length
    };
  }
  async function loadMod(url) {
    if(typeof url!=='string'||!url.trim()) throw new TypeError('loadMod requires a module URL.');
    const resolved=new URL(url,ENGINE_SCRIPT_URL);
    if(resolved.origin!==global.location.origin && resolved.protocol!=='chrome-extension:') throw new Error('Mods must be loaded from the same origin or installed extension.');
    const module=await import(resolved.href);
    const definition=module.default||module.mod;
    if(!definition) throw new Error('Mod module must export a default definition or named mod export.');
    return registerMod(definition);
  }

  const FACE_DATA = [
    // direction, corners, shade
    { d: [ 1, 0, 0], v: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]], s: 0.82 },
    { d: [-1, 0, 0], v: [[0,0,1],[0,1,1],[0,1,0],[0,0,0]], s: 0.72 },
    { d: [ 0, 1, 0], v: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]], s: 1.00 },
    { d: [ 0,-1, 0], v: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]], s: 0.52 },
    { d: [ 0, 0, 1], v: [[1,0,1],[1,1,1],[0,1,1],[0,0,1]], s: 0.88 },
    { d: [ 0, 0,-1], v: [[0,0,0],[0,1,0],[1,1,0],[1,0,0]], s: 0.76 }
  ];

  // Dedicated multi-face tile slots placed in 256..278 so 151..170 stay free in Uint8Array block space and 200..255 stay reserved for mods.
  const FACE_TILES = {
    GRASS_SIDE: 256,
    OAK_LOG_TOP: 257,
    BIRCH_LOG_TOP: 258,
    CHERRY_LOG_TOP: 259,
    CRAFTING_TOP: 260,
    FURNACE_TOP: 261,
    FURNACE_SIDE: 262,
    CACTUS_TOP: 263,
    SANDSTONE_TOP: 264,
    SANDSTONE_BOTTOM: 265,
    BARREL_TOP: 266,
    COMPOSTER_TOP: 267,
    GRASS_SNOW_SIDE: 268,
    GRASS_SIDE_LUSH: 269,
    GRASS_SIDE_DRY: 270,
    GRASS_SIDE_COLD: 271,
    GRASS_SIDE_SWAMP: 272,
    TORCH_WOOD: 273,
    TORCH_EMBER: 274,
    TORCH_FLAME: 275,
    TNT_TOP: 276,
    TNT_BOTTOM: 277,
    CAMPFIRE_EMBER: 278
  };

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function floorDiv(value, divisor) { return Math.floor(value / divisor); }
  function mod(value, divisor) { return ((value % divisor) + divisor) % divisor; }
  function isWaterBlock(id) { return id === 64 || (id >= 116 && id <= 122); }
  function isOreBlock(id) { return [8,13,14,15,16,79,80,81,82,83,84,85,86,151,164,198].includes(id); }
  function waterLevelOf(id) { return id === 64 ? 0 : (id >= 116 && id <= 121 ? id - 115 : id === 122 ? 7 : 99); }
  function waterBlockForLevel(level) { return level <= 0 ? 64 : level <= 6 ? 115 + level : 122; }
  function waterSurfaceHeight(id) {
    // Eight visibly distinct fluid stages, with a smoother taper toward the
    // shallow edge instead of the old evenly stepped block profile.
    const heights = [1.0, 0.86, 0.72, 0.58, 0.44, 0.30, 0.17, 0.06];
    return heights[waterLevelOf(id)] || 1.0;
  }
  function key2(x, z) { return x + ',' + z; }
  function key3(x, y, z) { return x + ',' + y + ',' + z; }

  function hash2(x, z, seed) {
    let n = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function hash3(x, y, z, seed) {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2246822519) ^ Math.imul(seed | 0, 3266489917);
    n = Math.imul(n ^ (n >>> 15), 2246822519);
    return ((n ^ (n >>> 13)) >>> 0) / 4294967295;
  }

  function smooth(t) { return t * t * (3 - 2 * t); }

  function valueNoise(x, z, seed) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = smooth(x - ix), fz = smooth(z - iz);
    const a = hash2(ix, iz, seed);
    const b = hash2(ix + 1, iz, seed);
    const c = hash2(ix, iz + 1, seed);
    const d = hash2(ix + 1, iz + 1, seed);
    const ab = a + (b - a) * fx;
    const cd = c + (d - c) * fx;
    return ab + (cd - ab) * fz;
  }

  // Smooth deterministic 3D value noise. World-space coordinates keep caves
  // continuous across chunk boundaries instead of creating separate cave chunks.
  function valueNoise3(x, y, z, seed) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const fx = smooth(x - ix);
    const fy = smooth(y - iy);
    const fz = smooth(z - iz);

    const c000 = hash3(ix,     iy,     iz,     seed);
    const c100 = hash3(ix + 1, iy,     iz,     seed);
    const c010 = hash3(ix,     iy + 1, iz,     seed);
    const c110 = hash3(ix + 1, iy + 1, iz,     seed);
    const c001 = hash3(ix,     iy,     iz + 1, seed);
    const c101 = hash3(ix + 1, iy,     iz + 1, seed);
    const c011 = hash3(ix,     iy + 1, iz + 1, seed);
    const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);

    const x00 = c000 + (c100 - c000) * fx;
    const x10 = c010 + (c110 - c010) * fx;
    const x01 = c001 + (c101 - c001) * fx;
    const x11 = c011 + (c111 - c011) * fx;
    const y0 = x00 + (x10 - x00) * fy;
    const y1 = x01 + (x11 - x01) * fy;

    return y0 + (y1 - y0) * fz;
  }

  function mat4Identity() {
    return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  }

  function mat4Multiply(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function mat4Perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    const nf = 1 / (near - far);
    const out = new Float32Array(16);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = (2 * far * near) * nf;
    return out;
  }

  function mat4LookAt(eye, center, up) {
    let zx = eye[0] - center[0];
    let zy = eye[1] - center[1];
    let zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    const out = mat4Identity();
    out[0] = xx; out[1] = yx; out[2] = zx;
    out[4] = xy; out[5] = yy; out[6] = zy;
    out[8] = xz; out[9] = yz; out[10] = zz;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    return out;
  }

  function applyBuiltinTexturePreset(canvas, preset) {
    if (!canvas || preset === 'classic') return;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return;
    const image=ctx.getImageData(0,0,canvas.width,canvas.height),data=image.data;
    const presets={
      lush:{r:1.015,g:1.075,b:0.965,s:1.045},
      sunlit:{r:1.075,g:1.025,b:0.945,s:1.035},
      deepstone:{r:0.945,g:0.965,b:1.055,s:0.96}
    };
    const p=presets[preset];if(!p)return;
    for(let id=1;id<=287;id++){
      if(id===11||id===31||id===64||id===87||(id>=116&&id<=122))continue;
      const col=(id-1)%8,row=Math.floor((id-1)/8);
      for(let y=row*32+8;y<row*32+24;y++)for(let x=col*32+8;x<col*32+24;x++){
        const at=(y*canvas.width+x)*4;
        if(data[at+3]===0)continue;
        const r=data[at],g=data[at+1],b=data[at+2],grey=(r+g+b)/3;
        data[at]=clamp((grey+(r-grey)*p.s)*p.r,0,255);
        data[at+1]=clamp((grey+(g-grey)*p.s)*p.g,0,255);
        data[at+2]=clamp((grey+(b-grey)*p.s)*p.b,0,255);
      }
    }
    ctx.putImageData(image,0,0);
  }

  // Every block uses a native 16x16 pixel tile inside a guttered 8x36 atlas.
  // Generates three synchronized 256x1152 atlases: albedo, tangent normal, and PBR (R=roughness, G=metalness, B=emissive).
  function createBlockAtlas() {
    const cols = 8;
    const rows = 36;
    const tile = 16;
    const slot = 32;
    const gutter = 8;
    const srcW = cols * tile;
    const srcH = rows * tile;
    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = srcW;
    sourceCanvas.height = srcH;
    const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not create the BoxCraft block texture atlas.');
    ctx.imageSmoothingEnabled = false;

    const totalTexels = srcW * srcH;
    const heightGrid = new Float32Array(totalTexels).fill(0.5);
    const roughGrid = new Float32Array(totalTexels).fill(0.84);
    const metalGrid = new Float32Array(totalTexels);
    const emissiveGrid = new Float32Array(totalTexels);

    function writeMatRect(x, y, w, h, opts) {
      if (!opts) return;
      const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0);
      const x1 = Math.min(srcW, (x + w) | 0), y1 = Math.min(srcH, (y + h) | 0);
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const i = py * srcW + px;
          if (opts.h !== undefined) heightGrid[i] = opts.h;
          if (opts.r !== undefined) roughGrid[i] = opts.r;
          if (opts.m !== undefined) metalGrid[i] = opts.m;
          if (opts.e !== undefined) emissiveGrid[i] = opts.e;
        }
      }
    }

    function rect(x, y, w, h, color, matOpts) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
      if (matOpts) writeMatRect(x, y, w, h, matOpts);
    }

    function rnd(x, y, id) {
      return hash2(x + id * 17, y - id * 31, 0x4f31 + id * 113);
    }

    const base = {
      1: '#456834', 2: '#795238', 3: '#777a7d', 4: '#79512e',
      5: '#39783b', 6: '#c7b77d', 7: '#383a3d', 8: '#777a7d',
      9: '#ae814b', 10: '#696d70', 11: '#a7d5df', 12: '#a36e2b',
      13: '#777a7d', 14: '#777a7d', 15: '#777a7d', 16: '#777a7d',
      17: '#80542e', 18: '#a47745', 19: '#a47745', 20: '#777a7d',
      21: '#b6bbc0', 22: '#bd6d73', 23: '#8f4c43', 24: '#b87970',
      25: '#a47745', 26: '#777a7d', 27: '#b6bbc0', 28: '#e8f2f7',
      29: '#c7ad78', 30: '#397447', 31: '#9bcfe3', 32: '#64785a', 33: '#28583e',
      34: '#777a7d', 35: '#bfc5cc', 36: '#e7ba39', 37: '#bd7245',
      98: '#8a603c', 99: '#946a3e', 100: '#80603b', 101: '#d8a83d', 102: '#e8b85b',
      134: '#9aa5ae', 135: '#3e83b5',
      145: '#35d5d0', 146: '#35d5d0', 147: '#35d5d0', 148: '#35d5d0', 149: '#35d5d0',
      136: '#4d8c3d', 137: '#397b46', 138: '#d83c36', 139: '#e8e4cf',
      140: '#5d91d1', 141: '#8b6940', 142: '#40864e', 143: '#d98bb5',
      103: '#777d83', 104: '#8b7659', 105: '#8b8e91', 106: '#a18a64', 107: '#9a805c',
      108: '#5e9560', 109: '#b66d45', 110: '#986b40', 111: '#a47a4b', 112: '#b18a59',
      113: '#c99549', 114: '#ffd27a', 115: '#b39a70',
      88: '#b85a61', 89: '#cf8044', 90: '#527fa7', 91: '#8964a0', 92: '#5d9689',
      93: '#a7c7b2', 94: '#397b51', 95: '#2d6847', 96: '#b5a34c', 97: '#d9c6a9',
      38: '#a64f35', 39: '#78402c', 40: '#a85d45',
      41: '#aeb6c0', 42: '#aeb6c0', 43: '#aeb6c0', 44: '#aeb6c0',
      45: '#d94a4a', 46: '#e98235', 47: '#e6cc45', 48: '#91c94a',
      49: '#3e984c', 50: '#37b8b8', 51: '#64a9e3', 52: '#3e55c4',
      53: '#8651bd', 54: '#c34aab', 55: '#e98ba8', 56: '#282a2d',
      57: '#b84b4e', 58: '#a47745', 59: '#777a7d', 60: '#b6bbc0',
      61: '#a47745', 62: '#777a7d', 63: '#b6bbc0', 64: '#2879bd',
      65: '#d9d0ad', 66: '#579b54', 67: '#594635', 68: '#85847e', 69: '#19a86a',
      70: '#e8e7df', 71: '#b2b3b4', 72: '#64676a', 73: '#805437',
      74: '#41464b', 75: '#50565c', 76: '#4b5157', 77: '#42484e', 78: '#393f45',
      79: '#41464b', 80: '#41464b', 81: '#41464b', 82: '#41464b', 83: '#41464b',
      84: '#41464b', 85: '#41464b', 86: '#41464b', 87: '#dce2e3',
      116: '#2879bd', 117: '#2879bd', 118: '#2879bd', 119: '#2879bd',
      120: '#2879bd', 121: '#2879bd', 122: '#2879bd',
      123: '#426d3a', 124: '#d6a53c', 125: '#8b6650', 126: '#a47a5e',
      144: '#79200a',
      127: '#8e544c', 128: '#d98bb5', 129: '#e8a7c7', 130: '#bd622d',
      131: '#986b40', 132: '#986b40', 133: '#986b40',
      150: '#687d35',
      151: '#9553dc', 152: '#b374f2', 153: '#c88c42', 154: '#a95a22',
      155: '#c8342a', 156: '#20b664', 157: '#2bd8d4', 158: '#f2c12e',
      159: '#c68aff', 160: '#e2dfd4', 161: '#b2bac2', 162: '#f4c738',
      163: '#211632', 164: '#6e2812',
      [FACE_TILES.GRASS_SIDE]: '#795238',
      [FACE_TILES.OAK_LOG_TOP]: '#5e3f23',
      [FACE_TILES.BIRCH_LOG_TOP]: '#d8d0b8',
      [FACE_TILES.CHERRY_LOG_TOP]: '#6e403a',
      [FACE_TILES.CRAFTING_TOP]: '#8d5b32',
      [FACE_TILES.FURNACE_TOP]: '#6c7075',
      [FACE_TILES.FURNACE_SIDE]: '#6c7075',
      [FACE_TILES.CACTUS_TOP]: '#397447',
      [FACE_TILES.SANDSTONE_TOP]: '#d3b882',
      [FACE_TILES.SANDSTONE_BOTTOM]: '#b69862',
      [FACE_TILES.BARREL_TOP]: '#91673c',
      [FACE_TILES.COMPOSTER_TOP]: '#7d5d39',
      [FACE_TILES.GRASS_SNOW_SIDE]: '#795238',
      [FACE_TILES.GRASS_SIDE_LUSH]: '#543622',
      [FACE_TILES.GRASS_SIDE_DRY]: '#64422a',
      [FACE_TILES.GRASS_SIDE_COLD]: '#543622',
      [FACE_TILES.GRASS_SIDE_SWAMP]: '#3e2d20',
      [FACE_TILES.TORCH_WOOD]: '#6e4929',
      [FACE_TILES.TORCH_EMBER]: '#332018',
      [FACE_TILES.TORCH_FLAME]: '#ffab33',
      [FACE_TILES.TNT_TOP]: '#b5342a',
      [FACE_TILES.TNT_BOTTOM]: '#a62c22',
      [FACE_TILES.CAMPFIRE_EMBER]: '#e65a14',
      171: '#543622', 172: '#3d2516',
      173: '#528d36', 174: '#629e3a', 175: '#9eb438', 176: '#d8b642',
      177: '#4d8c36', 178: '#5ba23b', 179: '#e06f22', 180: '#f07c24',
      181: '#946638', 182: '#4a5b4c',
      183: '#a47745', 184: '#777a7d', 185: '#b6bbc0',
      186: '#9cb558', 187: '#e2be4b', 188: '#c0803c', 189: '#f07422',
      190: '#82562c', 191: '#b4b4b8', 192: '#8b8f95', 193: '#e0ded6',
      194: '#f2f5f2', 195: '#eaeaf0',
      196: '#363941', 197: '#47444b', 198: '#9b340e', 199: '#1b1228'
    };

    for (const [rawId, block] of Object.entries(BLOCKS)) {
      const id = Number(rawId);
      if (id >= 200 && block && Array.isArray(block.color)) base[id] = '#' + block.color.map(channel => Math.round(clamp(channel,0,1)*255).toString(16).padStart(2,'0')).join('');
    }
    const oreFlecks = {
      8:  { colors: ['#181b1f', '#242930', '#38404a', '#101215'], m: 0.10, r: 0.44, e: 0.00, shape: 'coal' },
      13: { colors: ['#a96543', '#e4a77b', '#75432f', '#cfd6dc'], m: 0.90, r: 0.25, e: 0.00, shape: 'iron' },
      14: { colors: ['#d99b18', '#ffe36b', '#9e6810', '#fff4a8'], m: 0.96, r: 0.16, e: 0.18, shape: 'gold' },
      15: { colors: ['#19aeb9', '#b1fff6', '#08717f', '#ffffff'], m: 0.26, r: 0.10, e: 0.68, shape: 'diamond' },
      16: { colors: ['#b65b32', '#f5a36d', '#73391f', '#4e917b'], m: 0.86, r: 0.28, e: 0.00, shape: 'copper' },
      79: { colors: ['#121519', '#1e242b', '#2f3842', '#0b0d10'], m: 0.10, r: 0.44, e: 0.00, shape: 'coal' },
      80: { colors: ['#945b43', '#d99b79', '#673c32', '#c3ccd3'], m: 0.90, r: 0.25, e: 0.00, shape: 'iron' },
      81: { colors: ['#c28b20', '#ffe16a', '#805a12', '#fff3a0'], m: 0.96, r: 0.16, e: 0.20, shape: 'gold' },
      82: { colors: ['#118eaa', '#a6faff', '#075c76', '#ffffff'], m: 0.28, r: 0.10, e: 0.72, shape: 'diamond' },
      83: { colors: ['#a94e2e', '#e98e5d', '#6e3327', '#4d8d76'], m: 0.86, r: 0.28, e: 0.00, shape: 'copper' },
      84: { colors: ['#4da9d8', '#c1f1ff', '#28658d', '#ffffff'], m: 0.88, r: 0.14, e: 0.78, shape: 'mythril' },
      85: { colors: ['#38b9e8', '#c1f6ff', '#236c9d', '#e6fdff'], m: 0.28, r: 0.09, e: 0.86, shape: 'crystal' },
      86: { colors: ['#8050b7', '#d4aaff', '#38235f', '#f4dcff'], m: 0.35, r: 0.14, e: 0.90, shape: 'void' }
    };

    function paintNoise(ox, oy, id, palette, roughBase, roughVar, heightAmp, salt = 0) {
      for (let py = 0; py < 16; py++) {
        for (let px = 0; px < 16; px++) {
          const n = rnd(px, py, id + salt);
          const n2 = rnd(Math.floor(px / 2), Math.floor(py / 2), id + salt + 17);
          const blend = n * 0.65 + n2 * 0.35;
          const idx = clamp(Math.floor(blend * palette.length), 0, palette.length - 1);
          rect(ox + px, oy + py, 1, 1, palette[idx], {
            h: 0.45 + (blend - 0.5) * heightAmp,
            r: clamp(roughBase + (0.5 - blend) * roughVar, 0.05, 0.99),
            m: 0,
            e: 0
          });
        }
      }
    }

    function paintStoneCourses(ox, oy, id, dark) {
      const mortar = dark ? '#202429' : '#3d4145';
      const stoneLight = dark ? '#586069' : '#969ca2';
      const stoneMid = dark ? '#454c54' : '#7a8086';
      const stoneShadow = dark ? '#343a40' : '#5e6368';
      paintNoise(ox, oy, id, [stoneShadow, stoneMid, stoneLight], dark ? 0.54 : 0.80, 0.14, 0.20);
      const courseRows = (id === 77 || id === 78) ? [0, 4, 8, 12] : [0, 5, 10];
      for (let ri = 0; ri < courseRows.length; ri++) {
        const ry = courseRows[ri];
        rect(ox, oy + ry, 16, 1, mortar, { h: 0.16, r: 0.96 });
        if (ry + 1 < 16) rect(ox, oy + ry + 1, 16, 1, stoneLight, { h: 0.72, r: 0.68 });
        const offset = (ri % 2) * 4;
        const step = (id === 77 || id === 78) ? 8 : 5;
        const bandH = ri === courseRows.length - 1 ? 16 - ry : courseRows[ri + 1] - ry;
        for (let bx = offset; bx < 16; bx += step) {
          for (let dy = 0; dy < bandH; dy++) {
            rect(ox + (bx % 16), oy + ry + dy, 1, 1, mortar, { h: 0.18, r: 0.96 });
            if (dy > 0) rect(ox + ((bx + 1) % 16), oy + ry + dy, 1, 1, stoneLight, { h: 0.70, r: 0.72 });
          }
        }
      }
    }

    function paintPlankBase(ox, oy, id) {
      for (let py = 0; py < 16; py++) {
        for (let px = 0; px < 16; px++) {
          const seamY = py % 4 === 0;
          const seamX = (py < 8 && px === 7) || (py >= 8 && px === 14);
          const n = rnd(px, py, id + 901);
          const col = (seamY || seamX) ? '#6b4926' : n > 0.72 ? '#be8f56' : n < 0.25 ? '#966b3a' : '#ad7f49';
          rect(ox + px, oy + py, 1, 1, col, {
            h: (seamY || seamX) ? 0.22 : 0.54 + n * 0.08,
            r: (seamY || seamX) ? 0.92 : 0.74 + n * 0.08
          });
        }
      }
    }

    for (let id = 1; id <= 287; id++) {
      const col = (id - 1) % cols;
      const row = Math.floor((id - 1) / cols);
      const ox = col * tile;
      const oy = row * tile;
      rect(ox, oy, tile, tile, base[id] || '#777a7d', { h: 0.50, r: 0.86, m: 0, e: 0 });

      if ((id >= 45 && id <= 56) || (id >= 70 && id <= 73)) {
        // Woven wool fiber grid with high matte roughness (zero plastic glare).
        const woolCol = base[id] || '#d0d0d0';
        for (let py = 0; py < 16; py++) {
          for (let px = 0; px < 16; px++) {
            const weave = (px + py) % 2 === 0;
            rect(ox + px, oy + py, 1, 1, woolCol, {
              h: weave ? 0.58 : 0.38,
              r: 0.97
            });
            if (!weave) rect(ox + px, oy + py, 1, 1, '#00000016');
          }
        }
        for (let y = 2; y < 16; y += 4) {
          rect(ox + 1, oy + y, 14, 1, '#00000014', { h: 0.30, r: 0.98 });
          rect(ox + 2, oy + y + 1, 12, 1, '#ffffff1c', { h: 0.62, r: 0.96 });
        }
      } else if (id === 57) {
        // Bed tile: timber base, woven blanket, and pale pillow.
        rect(ox + 1, oy + 9, 14, 5, '#684a37', { h: 0.54, r: 0.80 });
        rect(ox + 1, oy + 5, 14, 5, '#d84b52', { h: 0.60, r: 0.96 });
        rect(ox + 2, oy + 3, 5, 4, '#f2eee0', { h: 0.72, r: 0.94 });
        rect(ox + 8, oy + 5, 6, 2, '#f46b70', { h: 0.64, r: 0.96 });
        rect(ox + 1, oy + 14, 2, 1, '#3f2a22', { h: 0.42, r: 0.84 });
        rect(ox + 13, oy + 14, 2, 1, '#3f2a22', { h: 0.42, r: 0.84 });
      } else if (oreFlecks[id]) {
        const ore = oreFlecks[id];
        const deepslateOre = id >= 79;
        paintNoise(
          ox, oy, id,
          deepslateOre ? ['#2e3338', '#383e44', '#424950', '#4c545c'] : ['#666a6e', '#74787d', '#82878c', '#91969b'],
          deepslateOre ? 0.78 : 0.85, 0.14, 0.36
        );
        for (let py = 3; py < 16; py += 5) {
          for (let px = 0; px < 16; px++) {
            if (rnd(px, py, 303 + (deepslateOre ? 74 : 3)) > 0.32) {
              rect(ox + px, oy + py, 1, 1, deepslateOre ? '#202429' : '#52565a', { h: 0.24, r: 0.95 });
            }
          }
        }
        const [mid, hi, sh, extra] = ore.colors;
        const socket = deepslateOre ? '#191d22' : '#4a4e52';
        const stampOre = (cx, cy, pts) => {
          for (const [dx, dy, tier] of pts) {
            const px = cx + dx, py = cy + dy;
            if (px < 0 || px > 15 || py < 0 || py > 15) continue;
            if (tier === -1) {
              rect(ox + px, oy + py, 1, 1, socket, { h: 0.22, r: 0.95, m: 0, e: 0 });
            } else if (tier === 0) {
              rect(ox + px, oy + py, 1, 1, sh, { h: 0.72, r: clamp(ore.r + 0.06, 0.06, 0.96), m: ore.m * 0.9, e: ore.e * 0.55 });
            } else if (tier === 1) {
              rect(ox + px, oy + py, 1, 1, mid, { h: 0.84, r: ore.r, m: ore.m, e: ore.e * 0.85 });
            } else if (tier === 2) {
              rect(ox + px, oy + py, 1, 1, hi, { h: 0.92, r: Math.max(0.06, ore.r - 0.04), m: ore.m, e: ore.e });
            } else {
              rect(ox + px, oy + py, 1, 1, extra, {
                h: 0.88,
                r: clamp(ore.r + 0.02, 0.06, 0.96),
                m: ore.shape === 'copper' ? 0.42 : ore.m,
                e: ore.shape === 'copper' ? 0 : ore.e
              });
            }
          }
        };
        if (ore.shape === 'coal') {
          for (const [cx, cy] of [[3, 3], [10, 2], [2, 10], [8, 8], [12, 12]]) {
            stampOre(cx, cy, [[-1,0,-1],[0,-1,-1],[0,0,1],[1,0,0],[2,0,3],[0,1,2],[1,1,1],[2,1,0],[1,2,3]]);
          }
        } else if (ore.shape === 'iron') {
          for (const [cx, cy] of [[2, 3], [9, 5], [3, 9], [10, 12]]) {
            stampOre(cx, cy, [[-1,0,-1],[0,2,-1],[2,2,-1],[0,0,2],[1,0,1],[2,0,3],[3,0,1],[0,1,0],[1,1,2],[2,1,0]]);
          }
        } else if (ore.shape === 'copper') {
          for (const [cx, cy] of [[3, 4], [10, 3], [4, 11], [11, 10]]) {
            stampOre(cx, cy, [[0,-1,-1],[-1,1,-1],[1,2,-1],[0,0,1],[1,0,2],[2,0,3],[-1,0,3],[0,1,0],[1,1,1],[2,1,0]]);
          }
        } else if (ore.shape === 'gold') {
          for (const [cx, cy] of [[2, 3], [8, 2], [4, 9], [11, 8], [7, 13]]) {
            stampOre(cx, cy, [[-1,1,-1],[2,1,-1],[0,0,2],[1,0,1],[1,-1,3],[1,1,0],[2,0,1],[0,1,0]]);
          }
        } else if (ore.shape === 'diamond') {
          for (const [cx, cy] of [[4, 4], [11, 3], [5, 11], [11, 11]]) {
            stampOre(cx, cy, [[0,-2,-1],[-2,0,-1],[2,0,-1],[0,2,-1],[0,-1,1],[-1,0,2],[0,0,3],[1,0,1],[0,1,0],[1,1,0],[-1,-1,1]]);
          }
        } else if (ore.shape === 'mythril') {
          for (const [cx, cy] of [[4, 4], [11, 5], [4, 11], [11, 12]]) {
            stampOre(cx, cy, [[-1,-1,-1],[1,-1,-1],[0,2,-1],[-1,0,2],[0,0,3],[1,0,1],[0,1,1],[-1,1,0],[1,1,0]]);
          }
        } else if (ore.shape === 'crystal') {
          for (const [cx, cy] of [[3, 5], [9, 3], [6, 11], [12, 11]]) {
            stampOre(cx, cy, [[-1,1,-1],[1,2,-1],[0,-2,3],[0,-1,2],[1,-1,1],[0,0,1],[1,0,2],[0,1,0],[1,1,0]]);
          }
        } else {
          for (const [cx, cy] of [[3, 4], [10, 4], [5, 11], [11, 11]]) {
            stampOre(cx, cy, [[-1,-1,-1],[2,1,-1],[-1,0,0],[0,0,2],[0,1,3],[1,1,1],[1,2,0],[2,2,2]]);
          }
        }
      } else if (id === 144) {
        paintNoise(ox, oy, id, ['#4a1408', '#661d0a', '#7c240c'], 0.86, 0.10, 0.34);
        const rivers = [
          [1, 2, 5, 2], [3, 3, 5, 2], [7, 1, 3, 3], [9, 6, 6, 2],
          [10, 7, 4, 2], [1, 9, 6, 2], [2, 10, 4, 2], [7, 12, 7, 2]
        ];
        for (const [rx, ry, rw, rh] of rivers) {
          rect(ox + rx, oy + ry, rw, rh, '#eb5f10', { h: 0.34, r: 0.42, e: 0.86 });
        }
        rect(ox + 4, oy + 3, 4, 1, '#ffa828', { h: 0.32, r: 0.35, e: 0.96 });
        rect(ox + 5, oy + 6, 2, 2, '#ffd34a', { h: 0.30, r: 0.30, e: 1.0 });
        rect(ox + 12, oy + 3, 2, 2, '#ffd34a', { h: 0.30, r: 0.30, e: 1.0 });
        rect(ox + 8, oy + 12, 3, 1, '#ffbd32', { h: 0.30, r: 0.30, e: 1.0 });
      } else if (id === 1) {
        // Original darker woven woodland turf: pairs seamlessly with biome vertex tinting
        paintNoise(ox, oy, id, ['#3c5c2e', '#486d36', '#547d3f', '#5f8b47', '#6a9951'], 0.92, 0.08, 0.30);
        const tufts = [
          [2, 2, 1], [6, 1, -1], [11, 3, 1], [1, 7, -1], [5, 6, 1], [10, 7, 1],
          [13, 6, -1], [3, 11, 1], [8, 10, -1], [12, 12, 1], [6, 14, -1], [14, 14, 1]
        ];
        for (const [bx, by, dir] of tufts) {
          rect(ox + bx, oy + by, 1, 1, '#73a358', { h: 0.74, r: 0.87 });
          rect(ox + ((bx + dir + 16) % 16), oy + by, 1, 1, '#5c8844', { h: 0.66, r: 0.89 });
          rect(ox + bx, oy + ((by + 1) % 16), 1, 1, '#334e26', { h: 0.36, r: 0.96 });
          rect(ox + ((bx - dir + 16) % 16), oy + ((by + 15) % 16), 1, 1, '#80ae63', { h: 0.78, r: 0.85 });
        }
        for (const [sx, sy] of [[4, 4], [9, 2], [13, 9], [2, 13], [9, 14]]) {
          rect(ox + sx, oy + sy, 1, 1, '#304725', { h: 0.28, r: 0.97 });
        }
      } else if (id === FACE_TILES.GRASS_SIDE || id === FACE_TILES.GRASS_SNOW_SIDE ||
                 id === FACE_TILES.GRASS_SIDE_LUSH || id === FACE_TILES.GRASS_SIDE_DRY ||
                 id === FACE_TILES.GRASS_SIDE_COLD || id === FACE_TILES.GRASS_SIDE_SWAMP) {
        const isSwamp = id === FACE_TILES.GRASS_SIDE_SWAMP;
        const soilPal = isSwamp
          ? ['#3e2d20', '#4c3828', '#5b4431', '#674e39']
          : ['#543622', '#64422a', '#744e33', '#83593b'];
        paintNoise(ox, oy, id, soilPal, 0.95, 0.07, 0.30, 2);
        const skirtPalettes = {
          [FACE_TILES.GRASS_SIDE]:       ['#5e8b44', '#4d7637', '#3f622c', '#304c21'],
          [FACE_TILES.GRASS_SIDE_LUSH]:  ['#519444', '#3f7c36', '#31652a', '#234c1f'],
          [FACE_TILES.GRASS_SIDE_DRY]:   ['#908a42', '#7a7434', '#656029', '#4f4a1f'],
          [FACE_TILES.GRASS_SIDE_COLD]:  ['#537e61', '#42694f', '#355640', '#274230'],
          [FACE_TILES.GRASS_SIDE_SWAMP]: ['#526f41', '#425d34', '#354b29', '#27391e'],
          [FACE_TILES.GRASS_SNOW_SIDE]:  ['#eef6fa', '#dcebf3', '#c7dce8', '#a8c3d3']
        };
        const [topCol, midA, midB, tipCol] = skirtPalettes[id] || skirtPalettes[FACE_TILES.GRASS_SIDE];
        const bladeDepths = [3, 4, 5, 3, 2, 4, 5, 4, 3, 5, 4, 3, 2, 4, 5, 3];
        for (let px = 0; px < 16; px++) {
          const overhang = bladeDepths[px] + (rnd(px, 0, 501) > 0.65 ? 1 : 0);
          for (let py = 0; py < overhang; py++) {
            const tip = py === overhang - 1;
            const c = tip ? tipCol : py === 0 ? topCol : (px + py) % 2 === 0 ? midA : midB;
            rect(ox + px, oy + py, 1, 1, c, { h: tip ? 0.63 : 0.70, r: id === FACE_TILES.GRASS_SNOW_SIDE ? 0.72 : 0.91 });
          }
          rect(ox + px, oy + overhang, 1, 1, isSwamp ? '#2a1d14' : '#3d2516', { h: 0.30, r: 0.97 });
        }
      } else if (id === 2 || id === 67 || id === 68) {
        const pal = id === 2
          ? ['#5b3b25', '#6b472d', '#7b5336', '#8a5f40', '#996d4b']
          : id === 67
            ? ['#372a20', '#453528', '#544132', '#644e3d']
            : ['#5b5a55', '#74736d', '#8c8a83', '#a6a49c'];
        paintNoise(ox, oy, id, pal, id === 67 ? 0.62 : id === 68 ? 0.84 : 0.95, 0.14, id === 68 ? 0.44 : 0.34);
        if (id === 2 || id === 67) {
          for (let k = 0; k < 8; k++) {
            const px = Math.floor(rnd(k, 3, 21) * 15);
            const py = Math.floor(rnd(k, 4, 22) * 15);
            rect(ox + px, oy + py, 1, 1, id === 2 ? '#8f8479' : '#2e241b', { h: 0.68, r: 0.74 });
          }
        }
      } else if (id === 3 || id === 7 || id === 32) {
        const pal = id === 7 ? ['#1b1d20', '#272a2e', '#363a40', '#484d54'] : ['#666a6e', '#74787d', '#82878c', '#91969b'];
        paintNoise(ox, oy, id, pal, 0.85, 0.14, 0.36);
        for (let py = 3; py < 16; py += 5) {
          for (let px = 0; px < 16; px++) {
            if (rnd(px, py, 303 + id) > 0.28) {
              rect(ox + px, oy + py, 1, 1, id === 7 ? '#111316' : '#52565a', { h: 0.24, r: 0.95 });
              if (py + 1 < 16 && rnd(px, py + 1, 304 + id) > 0.45) {
                rect(ox + px, oy + py + 1, 1, 1, id === 7 ? '#545a63' : '#9ca1a6', { h: 0.64, r: 0.72 });
              }
            }
          }
        }
        if (id === 32) {
          for (let py = 0; py < 16; py++) {
            for (let px = 0; px < 16; px++) {
              if (rnd(Math.floor(px / 2), Math.floor(py / 2), 320) > 0.60) {
                rect(ox + px, oy + py, 1, 1, rnd(px, py, 321) > 0.45 ? '#4c7b40' : '#65964e', { h: 0.66, r: 0.96 });
              }
            }
          }
        }
      } else if (id === 6) {
        paintNoise(ox, oy, id, ['#bfa86e', '#cbb67b', '#d7c48a', '#e2d29b'], 0.88, 0.12, 0.24);
        for (let py = 2; py < 16; py += 4) {
          for (let px = 0; px < 16; px++) {
            if ((px + py) % 5 < 3) rect(ox + px, oy + py, 1, 1, '#dfd099', { h: 0.62, r: 0.84 });
          }
        }
      } else if (id === 10 || id === FACE_TILES.FURNACE_SIDE || id === FACE_TILES.FURNACE_TOP) {
        paintStoneCourses(ox, oy, id, false);
        if (id === FACE_TILES.FURNACE_TOP) {
          rect(ox + 4, oy + 4, 8, 8, '#383c40', { h: 0.35, r: 0.90 });
          rect(ox + 5, oy + 5, 6, 6, '#26292c', { h: 0.22, r: 0.95 });
        }
      } else if (id === 34) {
        paintStoneCourses(ox, oy, id, false);
        rect(ox + 2, oy + 2, 12, 12, '#3c4045', { h: 0.42, r: 0.55, m: 0.35 });
        rect(ox + 3, oy + 3, 10, 10, '#1e2124', { h: 0.18, r: 0.92, m: 0 });
        rect(ox + 4, oy + 8, 8, 4, '#c74c18', { h: 0.25, r: 0.85, e: 0.72 });
        rect(ox + 5, oy + 7, 6, 4, '#ff8e26', { h: 0.28, r: 0.85, e: 0.92 });
        rect(ox + 6, oy + 8, 4, 2, '#ffe169', { h: 0.30, r: 0.80, e: 1.00 });
        rect(ox + 3, oy + 2, 10, 1, '#98a0a8', { h: 0.74, r: 0.34, m: 0.75 });
      } else if (id === 4 || id === 65 || id === 127) {
        const pal = id === 65
          ? ['#dcd4bc', '#cfc6ad', '#bfb49a']
          : id === 127
            ? ['#6e403a', '#7e4c45', '#915a52']
            : ['#5a3d22', '#6a4829', '#7b5532'];
        for (let py = 0; py < 16; py++) {
          for (let px = 0; px < 16; px++) {
            const groove = px % 4 === 0 || (px % 4 === 2 && rnd(px, py, 401 + id) > 0.65);
            const ridge = px % 4 === 1;
            const c = groove ? pal[0] : ridge ? pal[2] : pal[1];
            rect(ox + px, oy + py, 1, 1, c, {
              h: groove ? 0.24 : ridge ? 0.72 : 0.50,
              r: groove ? 0.94 : 0.82
            });
          }
        }
        if (id === 65) {
          for (const [lx, ly, lw] of [[2, 3, 4], [9, 6, 5], [1, 10, 3], [8, 13, 4]]) {
            rect(ox + lx, oy + ly, lw, 1, '#3d3935', { h: 0.30, r: 0.90 });
            rect(ox + lx + 1, oy + ly + 1, Math.max(1, lw - 2), 1, '#6f695f', { h: 0.38, r: 0.88 });
          }
        }
      } else if (id === FACE_TILES.OAK_LOG_TOP || id === FACE_TILES.BIRCH_LOG_TOP || id === FACE_TILES.CHERRY_LOG_TOP) {
        const bark = id === FACE_TILES.BIRCH_LOG_TOP ? '#d8d0b8' : id === FACE_TILES.CHERRY_LOG_TOP ? '#6e403a' : '#5e3f23';
        const heart = id === FACE_TILES.BIRCH_LOG_TOP ? '#c4ab77' : id === FACE_TILES.CHERRY_LOG_TOP ? '#b66960' : '#be9259';
        const ring = id === FACE_TILES.BIRCH_LOG_TOP ? '#9b8252' : id === FACE_TILES.CHERRY_LOG_TOP ? '#85453e' : '#8c6434';
        rect(ox, oy, 16, 16, bark, { h: 0.64, r: 0.86 });
        rect(ox + 2, oy + 2, 12, 12, heart, { h: 0.50, r: 0.78 });
        for (let py = 2; py < 14; py++) {
          for (let px = 2; px < 14; px++) {
            const d = Math.max(Math.abs(px - 7.5), Math.abs(py - 7.5));
            if (Math.abs(d - 2.5) < 0.6 || Math.abs(d - 5.0) < 0.6) {
              rect(ox + px, oy + py, 1, 1, ring, { h: 0.40, r: 0.84 });
            }
          }
        }
        rect(ox + 7, oy + 7, 2, 2, ring, { h: 0.36, r: 0.84 });
      } else if ([5,33,66,128,130,150].includes(id)) {
        // Leaf blocks use individual pixel clusters with transparent gaps,
        // layered highlights and darker edges instead of a few flat blobs.
        ctx.clearRect(ox, oy, tile, tile);
        writeMatRect(ox, oy, tile, tile, { h: 0.45, r: 0.90, m: 0, e: 0 });
        const leafPalettes = {
          5:   ['#285532','#3f793d','#68a34b','#a1c96a'],
          33:  ['#173e32','#285c43','#477d52','#83a96a'],
          66:  ['#496d35','#709848','#9dbd60','#c7dc83'],
          128: ['#843e5c','#b7577b','#df8baa','#f5c2d4'],
          130: ['#793b20','#a95025','#d77b32','#f2b34e'],
          150: ['#4b642b','#687d35','#899746','#b6bd63']
        };
        const palette = leafPalettes[id] || leafPalettes[5];
        const clusters = [[1,1],[7,1],[13,1],[4,7],[10,7],[1,13],[7,13],[13,13]];
        for (const [cx, cy] of clusters) {
          for (let dy = -3; dy <= 3; dy++) {
            for (let dx = -3; dx <= 3; dx++) {
              const x = cx + dx, y = cy + dy;
              if (x < 0 || x >= 16 || y < 0 || y >= 16) continue;
              const distance = Math.abs(dx) + Math.abs(dy);
              if (distance > 3) continue;
              const detail = rnd(x + cx * 3, y + cy * 5, id + 0x51);
              if (distance === 3 && detail < 0.42) continue;
              if (distance === 2 && detail < 0.08) continue;
              let shade = distance === 0 ? 3 : distance === 1 ? 2 : distance === 2 ? 1 : 0;
              if (detail > 0.94 && shade > 0) shade--;
              rect(ox + x, oy + y, 1, 1, palette[shade], { h: 0.42 + shade * 0.14, r: 0.90 });
            }
          }
        }
        for (const [vx, vy] of [[3,4],[9,4],[6,10],[12,10],[3,14],[10,14]]) {
          rect(ox + vx, oy + vy, 1, 1, palette[0], { h: 0.34, r: 0.94 });
        }
      } else if (id === 9 || id === 98 || id === 99 || id === FACE_TILES.BARREL_TOP || id === 100 || id === FACE_TILES.COMPOSTER_TOP) {
        paintPlankBase(ox, oy, id);
        if (id === 98) {
          const spines = ['#b83b3b', '#3b73b8', '#42914b', '#d4a13b', '#874da6', '#c96f38'];
          for (const shelfY of [2, 9]) {
            rect(ox + 1, oy + shelfY, 14, 5, '#3b2514', { h: 0.16, r: 0.95 });
            let bx = 1;
            while (bx < 14) {
              const bw = bx % 3 === 0 ? 3 : 2;
              const bookCol = spines[(bx + shelfY) % spines.length];
              const bh = (bx + shelfY) % 2 === 0 ? 5 : 4;
              rect(ox + bx, oy + shelfY + (5 - bh), Math.min(bw, 15 - bx), bh, bookCol, { h: 0.42, r: 0.52 });
              rect(ox + bx, oy + shelfY + 1, 1, 1, '#f3dfb0', { h: 0.46, r: 0.45, m: 0.4 });
              bx += bw;
            }
          }
        } else if (id === 99) {
          for (let px = 0; px < 16; px += 4) rect(ox + px, oy, 1, 16, '#5c3c20', { h: 0.28, r: 0.88 });
          rect(ox, oy + 2, 16, 2, '#545b63', { h: 0.76, r: 0.34, m: 0.86 });
          rect(ox, oy + 12, 16, 2, '#545b63', { h: 0.76, r: 0.34, m: 0.86 });
        } else if (id === FACE_TILES.BARREL_TOP) {
          rect(ox + 2, oy + 2, 12, 12, '#9e7240', { h: 0.48, r: 0.78 });
          rect(ox + 5, oy + 5, 2, 2, '#4a5058', { h: 0.66, r: 0.36, m: 0.80 });
        } else if (id === 100) {
          for (let px = 1; px < 16; px += 3) rect(ox + px, oy + 1, 1, 14, '#5a3c20', { h: 0.30, r: 0.90 });
          rect(ox, oy + 2, 16, 2, '#8b6337', { h: 0.68, r: 0.78 });
          rect(ox, oy + 12, 16, 2, '#8b6337', { h: 0.68, r: 0.78 });
        } else if (id === FACE_TILES.COMPOSTER_TOP) {
          for (let py = 2; py < 14; py++) {
            for (let px = 2; px < 14; px++) {
              const v = rnd(px, py, 162);
              rect(ox + px, oy + py, 1, 1, v > 0.75 ? '#557d3e' : v < 0.25 ? '#342417' : '#4a3522', { h: 0.28 + v * 0.14, r: 0.95 });
            }
          }
        }
      } else if (id === 11) {
        rect(ox, oy, 16, 16, '#bfe8f0', { h: 0.50, r: 0.06 });
        rect(ox + 2, oy + 2, 2, 12, '#d3f1f2', { h: 0.56, r: 0.05 });
        rect(ox + 3, oy + 2, 1, 12, '#efffff', { h: 0.60, r: 0.04 });
        rect(ox + 11, oy + 5, 2, 1, '#8abcc8', { h: 0.48, r: 0.08 });
      } else if (id === 17 || id === FACE_TILES.CRAFTING_TOP) {
        paintPlankBase(ox, oy, id);
        if (id === FACE_TILES.CRAFTING_TOP) {
          rect(ox + 1, oy + 1, 14, 14, '#8d5b32', { h: 0.56, r: 0.76 });
          for (let gx = 0; gx < 3; gx++) {
            for (let gy = 0; gy < 3; gy++) {
              rect(ox + 2 + gx * 4, oy + 2 + gy * 4, 3, 3, '#c89658', { h: 0.46, r: 0.72 });
              rect(ox + 5 + gx * 4, oy + 2, 1, 12, '#4b2d16', { h: 0.28, r: 0.90 });
            }
            rect(ox + 2, oy + 5 + gx * 4, 12, 1, '#4b2d16', { h: 0.28, r: 0.90 });
          }
        } else {
          rect(ox, oy, 16, 3, '#633c20', { h: 0.68, r: 0.76 });
          rect(ox + 3, oy + 5, 3, 7, '#a7b0b8', { h: 0.64, r: 0.30, m: 0.86 });
          rect(ox + 3, oy + 4, 3, 2, '#623b20', { h: 0.68, r: 0.78 });
          rect(ox + 10, oy + 5, 2, 6, '#87919b', { h: 0.64, r: 0.32, m: 0.85 });
        }
      } else if (id === 28) {
        paintNoise(ox, oy, id, ['#d5e4ee', '#e4eff6', '#f2f8fc', '#ffffff'], 0.78, 0.20, 0.22);
        for (let k = 0; k < 12; k++) {
          rect(ox + Math.floor(rnd(k, 5, 28) * 16), oy + Math.floor(rnd(k, 6, 28) * 16), 1, 1, '#ffffff', { h: 0.72, r: 0.24 });
        }
      } else if (id === 29 || id === FACE_TILES.SANDSTONE_TOP || id === FACE_TILES.SANDSTONE_BOTTOM) {
        paintNoise(ox, oy, id, ['#b69862', '#c5a871', '#d3b882'], 0.86, 0.10, 0.24);
        if (id === 29) {
          rect(ox, oy, 16, 3, '#dcc48e', { h: 0.60, r: 0.82 });
          rect(ox, oy + 5, 16, 1, '#9c804e', { h: 0.28, r: 0.94 });
          rect(ox, oy + 11, 16, 1, '#9c804e', { h: 0.28, r: 0.94 });
        }
      } else if (id === 30 || id === FACE_TILES.CACTUS_TOP) {
        paintNoise(ox, oy, id, ['#2b5d36', '#387645', '#478e52'], 0.82, 0.08, 0.20);
        if (id === FACE_TILES.CACTUS_TOP) {
          rect(ox + 7, oy + 7, 2, 2, '#86ba68', { h: 0.72, r: 0.78 });
        } else {
          for (let px = 2; px < 16; px += 4) rect(ox + px, oy, 1, 16, '#1f4627', { h: 0.25, r: 0.88 });
          for (const [sx, sy] of [[1, 4], [14, 6], [5, 10], [10, 13]]) {
            rect(ox + sx, oy + sy, 1, 1, '#e5e8c2', { h: 0.88, r: 0.65 });
          }
        }
      } else if (id === 31) {
        paintNoise(ox, oy, id, ['#7ec2dc', '#95d2e8', '#b1e2f2'], 0.10, 0.06, 0.18);
        for (let k = 0; k < 6; k++) {
          rect(ox + 2 + k, oy + 2 + k, 1, 1, '#e8fbff', { h: 0.66, r: 0.06 });
          rect(ox + 9 + (k % 4), oy + 10 - k, 1, 1, '#ffffff', { h: 0.68, r: 0.05 });
        }
      } else if ([110,131,132,133].includes(id)) {
        rect(ox,oy,16,16,'#674329', { h: 0.50, r: 0.78 });
        rect(ox+1,oy,14,16,'#93643b', { h: 0.54, r: 0.74 });
        rect(ox+3,oy,3,16,'#a87949', { h: 0.58, r: 0.72 });
        rect(ox+7,oy,3,16,'#79502f', { h: 0.52, r: 0.76 });
        rect(ox+11,oy,3,16,'#a06f40', { h: 0.58, r: 0.72 });
        rect(ox+1,oy,1,16,'#4e321f', { h: 0.30, r: 0.88 });
        rect(ox+14,oy,1,16,'#4e321f', { h: 0.30, r: 0.88 });
        rect(ox+2,oy+1,12,1,'#c08c55', { h: 0.62, r: 0.72 });
        rect(ox+2,oy+14,12,1,'#4c301e', { h: 0.32, r: 0.88 });
        rect(ox+4,oy+2,8,4,'#4d3827', { h: 0.42, r: 0.82 });
        rect(ox+5,oy+3,2,2,'#83b9c9', { h: 0.36, r: 0.08 });
        rect(ox+9,oy+3,2,2,'#a8d7df', { h: 0.36, r: 0.08 });
        rect(ox+7,oy+3,1,3,'#493522', { h: 0.56, r: 0.80 });
        rect(ox+5,oy+5,6,1,'#d0a06a', { h: 0.64, r: 0.72 });
        rect(ox+3,oy+7,10,3,'#573820', { h: 0.30, r: 0.86 });
        rect(ox+4,oy+8,8,1,'#b17b46', { h: 0.46, r: 0.76 });
        rect(ox+3,oy+11,10,3,'#573820', { h: 0.30, r: 0.86 });
        rect(ox+4,oy+12,8,1,'#a87542', { h: 0.46, r: 0.76 });
        rect(ox+2,oy+6,12,1,'#c18a51', { h: 0.62, r: 0.72 });
        rect(ox+2,oy+10,12,1,'#59391f', { h: 0.34, r: 0.86 });
        rect(ox+2,oy+3,1,2,'#343638', { h: 0.70, r: 0.32, m: 0.88 });
        rect(ox+2,oy+12,1,2,'#343638', { h: 0.70, r: 0.32, m: 0.88 });
        rect(ox+12,oy+8,2,2,'#d5a842', { h: 0.78, r: 0.22, m: 0.92 });
        rect(ox+12,oy+8,1,1,'#fff0a0', { h: 0.84, r: 0.18, m: 0.94 });
      } else if (id === 64 || (id >= 116 && id <= 122)) {
        paintNoise(ox, oy, id, ['#236aa6', '#2a78b9', '#3488cb'], 0.08, 0.06, 0.20);
        rect(ox + 2, oy + 3, 5, 1, '#84d0f5', { h: 0.62, r: 0.05 });
        rect(ox + 9, oy + 10, 5, 1, '#9be0ff', { h: 0.64, r: 0.05 });
      } else if (id >= 74 && id <= 78) {
        if (id === 76) {
          paintNoise(ox, oy, id, ['#3d444b', '#495059', '#545c65'], 0.32, 0.12, 0.14);
          rect(ox, oy, 16, 1, '#68717a', { h: 0.72, r: 0.28 });
          rect(ox, oy, 1, 16, '#68717a', { h: 0.72, r: 0.28 });
          rect(ox, oy + 15, 16, 1, '#252a30', { h: 0.25, r: 0.55 });
          rect(ox + 15, oy, 1, 16, '#252a30', { h: 0.25, r: 0.55 });
        } else if (id === 75 || id === 77 || id === 78) {
          paintStoneCourses(ox, oy, id, true);
        } else {
          paintNoise(ox, oy, id, ['#2e3338', '#383e44', '#424950', '#4c545c'], 0.78, 0.14, 0.38);
          for (let py = 3; py < 16; py += 5) {
            for (let px = 0; px < 16; px++) {
              if (rnd(px, py, 374) > 0.28) {
                rect(ox + px, oy + py, 1, 1, '#202429', { h: 0.26, r: 0.95 });
                if (py + 1 < 16 && rnd(px, py + 1, 375) > 0.45) {
                  rect(ox + px, oy + py + 1, 1, 1, '#586069', { h: 0.64, r: 0.72 });
                }
              }
            }
          }
        }
      } else if ((id >= 136 && id <= 143) || (BLOCKS[id] && BLOCKS[id].model === 'plant')) {
        ctx.clearRect(ox,oy,tile,tile);
        writeMatRect(ox, oy, tile, tile, { h: 0.52, r: 0.86, m: 0, e: 0 });
        if(id===142){
          rect(ox+3,oy+4,10,8,'#438b50', { h: 0.58, r: 0.68 });
          rect(ox+5,oy+5,6,6,'#68aa60', { h: 0.64, r: 0.64 });
          rect(ox+7,oy+6,2,3,'#2d6d3c', { h: 0.46, r: 0.74 });
          rect(ox+11,oy+4,2,2,'#8dc878', { h: 0.68, r: 0.62 });
        }else{
          const modPlant = id >= 200;
          const customPlantColor = BLOCKS[id] && Array.isArray(BLOCKS[id].color)
            ? '#' + BLOCKS[id].color.map(channel=>Math.round(clamp(channel,0,1)*255).toString(16).padStart(2,'0')).join('')
            : '#65a64d';
          const stem=id===141?'#87633c':'#397c3e';
          for(let k=0;k<4;k++){
            const x=3+k*3,top=4+(k%2)*2;
            rect(ox+x,oy+top,1,16-top,stem,{h:0.58,r:0.88});
            rect(ox+x-2,oy+top+2,3,2,modPlant?customPlantColor:id===138?'#d83c36':id===139?'#eee9d6':id===140?'#6c9fe2':id===143?'#df8ab9':id===141?'#a4814e':'#6aa64c',{h:0.64,r:0.84});
            rect(ox+x-1,oy+15,3,1,stem,{h:0.54,r:0.90});
          }
          if(modPlant||id===138||id===139||id===140||id===143){
            const bloom=modPlant?customPlantColor:id===138?'#de3b32':id===139?'#f4f0dc':id===140?'#79b8ed':'#edabd0';
            rect(ox+5,oy+2,5,4,bloom,{h:0.70,r:0.82});
            rect(ox+7,oy+3,2,2,'#e8c65c',{h:0.76,r:0.76});
          }
        }
      } else if (id === 87) {
        rect(ox + 1, oy + 8, 14, 6, '#a9c8df', { h: 0.44, r: 0.96 });
        rect(ox + 2, oy + 6, 12, 6, '#d5e8f5', { h: 0.56, r: 0.96 });
        rect(ox + 4, oy + 4, 9, 6, '#f4faff', { h: 0.68, r: 0.96 });
        rect(ox + 6, oy + 2, 6, 6, '#ffffff', { h: 0.78, r: 0.96 });
      } else if (id >= 88 && id <= 91) {
        const coral = ['#b85a61','#cf8044','#527fa7','#8964a0'][id-88];
        const shadow = ['#713b45','#87512f','#34556f','#5b426f'][id-88];
        paintNoise(ox, oy, id, [shadow, coral, coral], 0.88, 0.10, 0.36);
        rect(ox+3,oy+3,4,3,coral,{h:0.72,r:0.86}); rect(ox+9,oy+8,4,4,shadow,{h:0.32,r:0.94});
      } else if (id === 92) {
        paintNoise(ox, oy, id, ['#3c716a', '#4f8a80', '#69a698', '#86beae'], 0.44, 0.14, 0.30);
      } else if (id === 93) {
        rect(ox, oy, 16, 16, '#5c9387', { h: 0.65, r: 0.36 });
        rect(ox + 2, oy + 2, 12, 12, '#b9e5d4', { h: 0.50, r: 0.18, e: 0.78 });
        rect(ox + 4, oy + 4, 8, 8, '#ebfff8', { h: 0.48, r: 0.12, e: 1.00 });
      } else if (id === 101 || id === 103) {
        paintNoise(ox, oy, id, id === 101 ? ['#9f7017', '#be8b25', '#d9ad43'] : ['#4f565f', '#656e78', '#808993'], 0.24, 0.10, 0.22);
        writeMatRect(ox, oy, 16, 16, { m: 0.92 });
      } else if (id === 109) {
        paintNoise(ox, oy, id, ['#7d442b', '#985636', '#b16944'], 0.28, 0.10, 0.20);
        writeMatRect(ox, oy, 16, 16, { m: 0.88 });
        rect(ox, oy, 16, 1, '#c27b52', { h: 0.70, r: 0.22, m: 0.90 });
        rect(ox, oy, 1, 16, '#c27b52', { h: 0.70, r: 0.22, m: 0.90 });
        rect(ox, oy + 15, 16, 1, '#542d1c', { h: 0.28, r: 0.35, m: 0.86 });
        rect(ox + 15, oy, 1, 16, '#542d1c', { h: 0.28, r: 0.35, m: 0.86 });
        for (const [rx, ry] of [[2, 2], [13, 2], [2, 13], [13, 13]]) {
          rect(ox + rx, oy + ry, 1, 1, '#498c74', { h: 0.74, r: 0.58, m: 0.45 });
        }
      } else if (id === 114) {
        rect(ox, oy, 16, 16, '#965736', { h: 0.68, r: 0.28, m: 0.88 });
        rect(ox + 3, oy + 3, 10, 10, '#ffb444', { h: 0.44, r: 0.20, m: 0.10, e: 0.88 });
        rect(ox + 5, oy + 5, 6, 6, '#ffe994', { h: 0.48, r: 0.14, m: 0.00, e: 1.00 });
      } else if (id === 94 || id === 95) {
        const green=id===94?'#438b59':'#286b49';
        for(let k=0;k<5;k++){ const x=3+k*2; rect(ox+x,oy+13-k%2,1,2+k%3,green,{h:0.60,r:0.86}); rect(ox+x+1,oy+8-k%3,1,4, id===94?'#6da66b':'#4a8a5d',{h:0.64,r:0.84}); }
        rect(ox+2,oy+14,12,1,'#315d42',{h:0.44,r:0.90});
      } else if (id === 96) {
        paintNoise(ox, oy, id, ['#9e8d3d', '#b5a34c', '#d0bd5e'], 0.94, 0.06, 0.40);
        for(let y=1;y<16;y+=3) for(let x=1;x<16;x+=4) if(rnd(x,y,id)>.25) rect(ox+x,oy+y,2,2,'#6e622a',{h:0.22,r:0.98});
      } else if (id === 97) {
        rect(ox+3,oy+5,10,7,'#d7c2a1',{h:0.62,r:0.42}); rect(ox+4,oy+4,8,2,'#f0e2c7',{h:0.70,r:0.35});
        rect(ox+5,oy+7,6,3,'#b99f7b',{h:0.52,r:0.48}); rect(ox+7,oy+8,2,2,'#e9d8b8',{h:0.60,r:0.38});
      } else if (id >= 123 && id <= 129) {
        if (id === 123) {
          paintNoise(ox, oy, id, ['#2d5628', '#3e6f35', '#558b43', '#71a854'], 0.94, 0.06, 0.36);
        } else if (id === 125 || id === 126) {
          paintNoise(ox, oy, id, ['#6e4d39', '#835e47', '#9b7157'], 0.84, 0.12, 0.34);
          rect(ox+1,oy+4,14,1,'#5b3e2c',{h:0.28,r:0.94});
          rect(ox+2,oy+8,12,2,'#624331',{h:0.32,r:0.92});
          rect(ox+3,oy+12,10,1,'#a88064',{h:0.68,r:0.78});
        } else if (id === 129) {
          ctx.clearRect(ox,oy,tile,tile);
          rect(ox+2,oy+6,4,3,'#f5c2d8',{h:0.64,r:0.86}); rect(ox+5,oy+4,3,3,'#e98ab8',{h:0.66,r:0.84});
          rect(ox+9,oy+5,5,3,'#f7d0e0',{h:0.64,r:0.86}); rect(ox+7,oy+9,4,3,'#d66e9f',{h:0.60,r:0.88});
          rect(ox+3,oy+11,3,2,'#d978a5',{h:0.60,r:0.88}); rect(ox+11,oy+10,3,3,'#f2b4d1',{h:0.64,r:0.86});
        }
      } else if (id === FACE_TILES.TORCH_WOOD) {
        paintNoise(ox, oy, id, ['#4e331c', '#634124', '#76502d', '#875c35'], 0.86, 0.08, 0.24);
        for (let py = 0; py < 16; py++) {
          rect(ox + 3, oy + py, 1, 1, '#3d2715', { h: 0.34, r: 0.92 });
          rect(ox + 11, oy + py, 1, 1, '#93683f', { h: 0.68, r: 0.80 });
        }
        rect(ox, oy, 16, 3, '#2d1d12', { h: 0.38, r: 0.94 });
      } else if (id === FACE_TILES.TORCH_EMBER) {
        paintNoise(ox, oy, id, ['#241712', '#372116', '#4a2b1a'], 0.90, 0.08, 0.28);
        rect(ox + 2, oy + 1, 12, 5, '#d94d14', { h: 0.56, r: 0.45, e: 0.82 });
        rect(ox + 3, oy + 1, 10, 3, '#ff9426', { h: 0.60, r: 0.36, e: 0.96 });
        rect(ox + 5, oy + 1, 6, 2, '#ffe073', { h: 0.64, r: 0.28, e: 1.00 });
        rect(ox + 3, oy + 9, 4, 2, '#b83e12', { h: 0.48, r: 0.55, e: 0.62 });
        rect(ox + 10, oy + 7, 3, 2, '#d9581a', { h: 0.50, r: 0.52, e: 0.68 });
      } else if (id === FACE_TILES.TORCH_FLAME) {
        rect(ox, oy, 16, 16, '#ff6e14', { h: 0.55, r: 0.28, e: 0.92 });
        rect(ox + 2, oy + 2, 12, 12, '#ffa828', { h: 0.62, r: 0.22, e: 0.98 });
        rect(ox + 4, oy + 3, 8, 9, '#ffdf66', { h: 0.70, r: 0.16, e: 1.00 });
        rect(ox + 6, oy + 5, 4, 5, '#fff9c4', { h: 0.76, r: 0.12, e: 1.00 });
      } else if (id === 171 || id === 172) {
        const moist = id === 172;
        const soil = moist
          ? ['#26150b', '#321c0e', '#3f2413', '#4d2c18']
          : ['#3e2617', '#4b2f1d', '#5a3924', '#6a432b'];
        paintNoise(ox, oy, id, soil, moist ? 0.65 : 0.94, 0.08, 0.28, 5);
        for (let py = 0; py < 16; py++) {
          if (py % 4 === 0) {
            rect(ox, oy + py, 16, 1, moist ? '#160d07' : '#28170c', { h: 0.20, r: 0.98 });
          } else if (py % 4 === 1) {
            rect(ox, oy + py, 16, 1, moist ? '#482c1a' : '#643f25', { h: 0.62, r: moist ? 0.60 : 0.88 });
          }
        }
      } else if (id >= 173 && id <= 176) {
        ctx.clearRect(ox, oy, tile, tile);
        writeMatRect(ox, oy, tile, tile, { h: 0.52, r: 0.84, m: 0, e: 0 });
        const stage = id - 173;
        const wheatPals = [
          ['#3a742c', '#549c3e'],
          ['#458832', '#6ab848'],
          ['#78a436', '#b4cc48'],
          ['#a89030', '#e2c452', '#f6dc6e']
        ];
        const pal = wheatPals[stage];
        const topY = stage === 0 ? 11 : stage === 1 ? 7 : stage === 2 ? 4 : 1;
        for (let k = 0; k < 4; k++) {
          const x = 3 + k * 3;
          rect(ox + x, oy + topY, 1, 16 - topY, pal[0], { h: 0.58, r: 0.85 });
          rect(ox + x - 1, oy + topY + 2, 3, 2, pal[1] || pal[0], { h: 0.64, r: 0.80 });
          if (stage >= 2) rect(ox + x, oy + topY, 2, 3, pal[pal.length - 1], { h: 0.72, r: 0.75 });
        }
      } else if (id >= 177 && id <= 180) {
        ctx.clearRect(ox, oy, tile, tile);
        writeMatRect(ox, oy, tile, tile, { h: 0.52, r: 0.84, m: 0, e: 0 });
        const stage = id - 177;
        const topY = stage === 0 ? 12 : stage === 1 ? 8 : stage === 2 ? 5 : 2;
        for (let k = 0; k < 4; k++) {
          const x = 3 + k * 3;
          rect(ox + x, oy + topY, 1, 16 - topY, '#3e8432', { h: 0.58, r: 0.88 });
          rect(ox + x - 1, oy + topY + 1, 3, 2, '#58a844', { h: 0.64, r: 0.82 });
        }
        if (stage >= 2) {
          rect(ox + 5, oy + 13, 6, 3, '#f27824', { h: 0.75, r: 0.68 });
          rect(ox + 6, oy + 12, 4, 1, '#ffa048', { h: 0.80, r: 0.60 });
        }
      } else if (id === 181) {
        paintPlankBase(ox, oy, id);
        rect(ox, oy, 16, 2, '#2c2e32', { h: 0.72, r: 0.40, m: 0.85 });
        rect(ox, oy + 7, 16, 2, '#202224', { h: 0.22, r: 0.90 });
        rect(ox, oy + 14, 16, 2, '#2c2e32', { h: 0.72, r: 0.40, m: 0.85 });
        rect(ox, oy, 2, 16, '#2c2e32', { h: 0.72, r: 0.40, m: 0.85 });
        rect(ox + 14, oy, 2, 16, '#2c2e32', { h: 0.72, r: 0.40, m: 0.85 });
        rect(ox + 7, oy + 6, 2, 4, '#cfd6dc', { h: 0.88, r: 0.20, m: 0.95 });
        rect(ox + 7, oy + 7, 2, 1, '#8b949e', { h: 0.75, r: 0.30, m: 0.90 });
      } else if (id === 182) {
        paintStoneCourses(ox, oy, id, false);
        for (let py = 0; py < 16; py++) {
          for (let px = 0; px < 16; px++) {
            if (rnd(px, py, 182) > 0.64) {
              rect(ox + px, oy + py, 1, 1, rnd(px, py, 183) > 0.45 ? '#3e6a32' : '#558842', { h: 0.68, r: 0.95 });
            }
          }
        }
      } else if (id === 196) {
        // Columnar Basalt: fluted vertical dark charcoal-slate stone with pitted pores
        paintNoise(ox, oy, id, ['#23262c', '#2d3138', '#393e47', '#454b56'], 0.84, 0.12, 0.30);
        for (let py = 0; py < 16; py++) {
          for (let px = 0; px < 16; px++) {
            const groove = px % 4 === 0;
            const edge = px % 4 === 1;
            if (groove) {
              rect(ox + px, oy + py, 1, 1, '#191c21', { h: 0.22, r: 0.94 });
            } else if (edge) {
              rect(ox + px, oy + py, 1, 1, '#4c525e', { h: 0.72, r: 0.76 });
            } else if (rnd(px, py, 1960) > 0.88) {
              rect(ox + px, oy + py, 1, 1, '#1c1f24', { h: 0.26, r: 0.96 });
            }
          }
        }
        rect(ox, oy + 5, 16, 1, '#1e2127', { h: 0.30, r: 0.92 });
        rect(ox, oy + 12, 16, 1, '#1e2127', { h: 0.30, r: 0.92 });
      } else if (id === 197) {
        // Volcanic Ash: fine matte charcoal-slate cinder soil with pumice flecks
        paintNoise(ox, oy, id, ['#343238', '#403e45', '#4c4951', '#58555e'], 0.96, 0.06, 0.28);
        for (let k = 0; k < 14; k++) {
          const px = Math.floor(rnd(k, 7, 197) * 16);
          const py = Math.floor(rnd(k, 11, 197) * 16);
          rect(ox + px, oy + py, 1, 1, k % 3 === 0 ? '#78737d' : '#262429', { h: k % 3 === 0 ? 0.66 : 0.28, r: 0.95 });
        }
      } else if (id === 198) {
        // Magma Block: dark cracked volcanic crust with self-illuminating molten fissures
        paintNoise(ox, oy, id, ['#241715', '#321e1a', '#422721'], 0.88, 0.10, 0.34);
        const veins = [
          [1, 3, 4, 1], [4, 2, 2, 3], [6, 4, 4, 1], [9, 3, 2, 4],
          [11, 6, 4, 1], [2, 8, 5, 1], [6, 7, 2, 4], [8, 10, 5, 1],
          [3, 12, 4, 2], [11, 12, 4, 1], [0, 14, 3, 1], [13, 1, 2, 3]
        ];
        for (const [vx, vy, vw, vh] of veins) {
          rect(ox + vx, oy + vy, vw, vh, '#d9450d', { h: 0.30, r: 0.44, e: 0.84 });
        }
        rect(ox + 4, oy + 3, 2, 1, '#ff8e1e', { h: 0.26, r: 0.32, e: 0.96 });
        rect(ox + 9, oy + 5, 2, 2, '#ffd03e', { h: 0.22, r: 0.26, e: 1.00 });
        rect(ox + 6, oy + 9, 2, 2, '#ff9f24', { h: 0.26, r: 0.30, e: 0.96 });
        rect(ox + 4, oy + 12, 2, 1, '#ffdc58', { h: 0.22, r: 0.26, e: 1.00 });
        rect(ox + 12, oy + 12, 2, 1, '#ff7f18', { h: 0.28, r: 0.34, e: 0.92 });
      } else if (id === 199) {
        // Obsidian: glassy dark violet-black volcanic glass with sharp crystalline glints
        paintNoise(ox, oy, id, ['#0f0a17', '#181024', '#231734', '#2d1e42'], 0.18, 0.08, 0.22);
        const shards = [
          [2, 2, '#5a3c85'], [3, 3, '#7b56b0'], [10, 1, '#4d3273'], [11, 2, '#69469c'],
          [5, 8, '#624191'], [6, 9, '#8c65c4'], [12, 9, '#4c3270'], [13, 10, '#6a479e'],
          [2, 13, '#583a82'], [8, 14, '#734fa8']
        ];
        for (const [sx, sy, col] of shards) {
          rect(ox + sx, oy + sy, 1, 1, col, { h: 0.72, r: 0.11, m: 0.18 });
        }
      } else if (id === 151) {
        // Amethyst Crystal: faceted violet geode crystal with luminescent inner edges
        paintNoise(ox, oy, id, ['#552899', '#6e38bf', '#894be0', '#a96ef7'], 0.14, 0.08, 0.32);
        rect(ox + 2, oy + 2, 4, 9, '#b882ff', { h: 0.84, r: 0.10, m: 0.22, e: 0.55 });
        rect(ox + 3, oy + 3, 2, 6, '#ead2ff', { h: 0.92, r: 0.06, m: 0.28, e: 0.82 });
        rect(ox + 9, oy + 4, 5, 9, '#a668f2', { h: 0.82, r: 0.10, m: 0.20, e: 0.52 });
        rect(ox + 10, oy + 5, 2, 6, '#e2c4ff', { h: 0.90, r: 0.06, m: 0.25, e: 0.78 });
        rect(ox + 6, oy + 8, 3, 6, '#612ca8', { h: 0.58, r: 0.18, e: 0.24 });
      } else if (id === 154) {
        paintNoise(ox, oy, id, ['#4e311a', '#634023', '#78502e', '#8c5e36'], 0.86, 0.08, 0.28);
        for (let py = 0; py < 16; py += 4) rect(ox, oy + py, 16, 1, '#3a2312', { h: 0.24, r: 0.94 });
      } else if (id === FACE_TILES.CAMPFIRE_EMBER) {
        paintNoise(ox, oy, id, ['#241410', '#381d14', '#522814'], 0.88, 0.08, 0.30);
        rect(ox + 2, oy + 2, 12, 12, '#c8420c', { h: 0.42, r: 0.44, e: 0.84 });
        rect(ox + 4, oy + 4, 8, 8, '#ff861e', { h: 0.52, r: 0.32, e: 0.96 });
        rect(ox + 6, oy + 6, 4, 4, '#ffe169', { h: 0.62, r: 0.22, e: 1.00 });
      } else if (id === 155 || id === FACE_TILES.TNT_TOP || id === FACE_TILES.TNT_BOTTOM) {
        if (id === 155) {
          for (let px = 0; px < 16; px++) {
            const stickCol = px % 2 === 0 ? '#bd2d24' : '#a1221a';
            rect(ox + px, oy, 1, 16, stickCol, { h: 0.58, r: 0.66 });
            if (px % 4 === 0) rect(ox + px, oy, 1, 16, '#751812', { h: 0.32, r: 0.82 });
          }
          rect(ox, oy + 5, 16, 6, '#e8e5dc', { h: 0.72, r: 0.84 });
          rect(ox, oy + 5, 16, 1, '#c9c4b8', { h: 0.60, r: 0.88 });
          rect(ox, oy + 10, 16, 1, '#c9c4b8', { h: 0.60, r: 0.88 });
          // Bold TNT lettering across center white band
          rect(ox + 2, oy + 6, 3, 1, '#1d1d21', { h: 0.78, r: 0.92 });
          rect(ox + 3, oy + 7, 1, 3, '#1d1d21', { h: 0.78, r: 0.92 });
          rect(ox + 6, oy + 6, 1, 4, '#1d1d21', { h: 0.78, r: 0.92 });
          rect(ox + 7, oy + 7, 1, 1, '#1d1d21', { h: 0.78, r: 0.92 });
          rect(ox + 8, oy + 8, 1, 1, '#1d1d21', { h: 0.78, r: 0.92 });
          rect(ox + 9, oy + 6, 1, 4, '#1d1d21', { h: 0.78, r: 0.92 });
          rect(ox + 11, oy + 6, 3, 1, '#1d1d21', { h: 0.78, r: 0.92 });
          rect(ox + 12, oy + 7, 1, 3, '#1d1d21', { h: 0.78, r: 0.92 });
        } else {
          paintNoise(ox, oy, id, ['#94211a', '#b82e24', '#cf3c31'], 0.72, 0.10, 0.24);
          for (let y0 = 2; y0 < 14; y0 += 4) for (let x0 = 2; x0 < 14; x0 += 4) {
            rect(ox + x0, oy + y0, 3, 3, '#c83a30', { h: 0.68, r: 0.64 });
            rect(ox + x0 + 1, oy + y0 + 1, 1, 1, id === FACE_TILES.TNT_TOP ? '#2c292b' : '#731812', { h: 0.34, r: 0.85 });
          }
          if (id === FACE_TILES.TNT_TOP) {
            rect(ox + 6, oy + 6, 4, 4, '#242326', { h: 0.42, r: 0.90 });
            rect(ox + 7, oy + 7, 2, 2, '#d6b478', { h: 0.76, r: 0.75 });
          }
        }
      } else if (id === 156 || id === 157 || id === 158) {
        const pal = id === 156
          ? ['#0d7845', '#1eb864', '#5bf09c', '#baffd8']
          : id === 157
            ? ['#12919c', '#2cd8d6', '#8afffa', '#e8ffff']
            : ['#a67210', '#e8b626', '#ffe45c', '#fff7ba'];
        const m = id === 158 ? 0.95 : 0.32;
        const r = id === 158 ? 0.16 : 0.12;
        const e = id === 158 ? 0.10 : 0.35;
        rect(ox, oy, 16, 16, pal[1], { h: 0.64, r, m, e });
        rect(ox, oy, 16, 2, pal[2], { h: 0.84, r, m, e });
        rect(ox, oy, 2, 16, pal[2], { h: 0.84, r, m, e });
        rect(ox, oy + 14, 16, 2, pal[0], { h: 0.38, r: r + 0.08, m, e: e * 0.5 });
        rect(ox + 14, oy, 2, 16, pal[0], { h: 0.38, r: r + 0.08, m, e: e * 0.5 });
        rect(ox + 3, oy + 3, 10, 10, pal[1], { h: 0.68, r, m, e });
        rect(ox + 4, oy + 4, 5, 5, pal[2], { h: 0.78, r: Math.max(0.06, r - 0.04), m, e: e * 1.2 });
        rect(ox + 5, oy + 5, 2, 2, pal[3], { h: 0.90, r: 0.06, m, e: e * 1.4 });
      } else if (id === 159) {
        // Amethyst Lamp: polished basalt/gold filigree frame with glowing violet crystal core
        rect(ox, oy, 16, 16, '#2a2038', { h: 0.68, r: 0.32, m: 0.45 });
        rect(ox + 1, oy + 1, 14, 14, '#7d47c8', { h: 0.62, r: 0.18, e: 0.68 });
        rect(ox + 3, oy + 3, 10, 10, '#bc82ff', { h: 0.54, r: 0.12, e: 0.92 });
        rect(ox + 5, oy + 5, 6, 6, '#f0dbff', { h: 0.50, r: 0.08, e: 1.00 });
        for (const [cx, cy] of [[1, 1], [13, 1], [1, 13], [13, 13]]) {
          rect(ox + cx, oy + cy, 2, 2, '#d8ac42', { h: 0.82, r: 0.22, m: 0.90 });
        }
      } else if (id === 163 || id === 164) {
        const mortar = id === 163 ? '#0a0612' : '#ff7b1c';
        const mortarGlow = id === 164 ? 0.92 : 0;
        const brickPal = id === 163 ? ['#191026', '#251738', '#33204d'] : ['#2e1612', '#421e17', '#54261c'];
        paintNoise(ox, oy, id, brickPal, id === 163 ? 0.22 : 0.72, 0.10, 0.26);
        for (const ry of [0, 4, 8, 12]) {
          rect(ox, oy + ry, 16, 1, mortar, { h: 0.18, r: id === 163 ? 0.45 : 0.30, e: mortarGlow });
          const offset = ((ry / 4) % 2) * 4;
          for (let bx = offset; bx < 16; bx += 8) {
            rect(ox + bx, oy + ry, 1, 4, mortar, { h: 0.18, r: id === 163 ? 0.45 : 0.30, e: mortarGlow });
          }
        }
        if (id === 164) rect(ox + 6, oy + 4, 3, 1, '#ffd452', { h: 0.20, r: 0.24, e: 1.00 });
      } else if (id >= 200) {
        // Mod blocks get tactile micro-grain & subtle relief instead of flat color.
        const cHex = base[id] || '#8b8f94';
        const br = parseInt(cHex.slice(1,3), 16) || 130;
        const bg = parseInt(cHex.slice(3,5), 16) || 134;
        const bb = parseInt(cHex.slice(5,7), 16) || 138;
        const shade = d => '#' + [br,bg,bb].map(v => clamp(Math.round(v + d), 0, 255).toString(16).padStart(2, '0')).join('');
        paintNoise(ox, oy, id, [shade(-18), shade(-6), shade(6), shade(18)], 0.78, 0.14, 0.32);
      }

      // Fine deterministic micro-relief grain on natural stone/soil/wood tiles.
      if (id <= 17 || (id >= 28 && id <= 34) || (id >= 65 && id <= 68) ||
          (id >= 74 && id <= 86) || (id >= 92 && id <= 96) || ((id >= 123 && id <= 130) && id !== 129) || id === 144 ||
          [151,154,155,159,163,164,171,172,181,182,196,197,198,199].includes(id)) {
        for (let py = 0; py < 16; py++) {
          for (let px = 0; px < 16; px++) {
            const grain = rnd(px + 19, py + 37, id + 211);
            if (grain > 0.965) {
              ctx.fillStyle = '#ffffff0d';
              ctx.fillRect(ox + px, oy + py, 1, 1);
              heightGrid[(oy + py) * srcW + (ox + px)] = Math.min(1, heightGrid[(oy + py) * srcW + (ox + px)] + 0.08);
            } else if (grain < 0.035) {
              ctx.fillStyle = '#0c0e102c';
              ctx.fillRect(ox + px, oy + py, 1, 1);
              heightGrid[(oy + py) * srcW + (ox + px)] = Math.max(0, heightGrid[(oy + py) * srcW + (ox + px)] - 0.08);
            }
          }
        }
      }
    }

    // BoxCraft grounded tonal pass: deepens overly bright albedos while keeping
    // pixel contrast crisp and preserving glowing ores, lava, and furnace embers.
    const blockSheet = ctx.getImageData(0, 0, srcW, srcH);
    const bs = blockSheet.data;
    for (let sy = 0; sy < srcH; sy++) {
      for (let sx = 0; sx < srcW; sx++) {
        const gIdx = sy * srcW + sx;
        const pi = gIdx * 4;
        if (bs[pi + 3] < 180) continue;
        if (emissiveGrid[gIdx] > 0.12 || metalGrid[gIdx] > 0.20) continue;
        const tileId = Math.floor(sy / tile) * cols + Math.floor(sx / tile) + 1;
        const scale = tileId === 28 ? 0.84 : 0.80;
        bs[pi] = Math.round(clamp(Math.pow(bs[pi] / 255, 1.14) * scale * 255, 0, 255));
        bs[pi + 1] = Math.round(clamp(Math.pow(bs[pi + 1] / 255, 1.14) * scale * 255, 0, 255));
        bs[pi + 2] = Math.round(clamp(Math.pow(bs[pi + 2] / 255, 1.14) * scale * 255, 0, 255));
      }
    }
    ctx.putImageData(blockSheet, 0, 0);

    // Transparent pixel-art inventory tiles: shaped icons for tools, food and equipment.
    const drawItemTile = id => {
      const col=(id-1)%cols,row=Math.floor((id-1)/cols),ox=col*tile,oy=row*tile;
      ctx.clearRect(ox,oy,tile,tile);
      writeMatRect(ox, oy, tile, tile, { h: 0.50, r: 0.75, m: 0, e: 0 });
      const p=(x,y,w,h,color,mOpts)=>rect(ox+x,oy+y,w,h,color,mOpts);
      const line=(x0,y0,x1,y1,color,width=1,mOpts)=>{
        const steps=Math.max(Math.abs(x1-x0),Math.abs(y1-y0));
        for(let i=0;i<=steps;i++){const t=steps?i/steps:0;p(Math.round(x0+(x1-x0)*t),Math.round(y0+(y1-y0)*t),width,width,color,mOpts);}
      };
      const woodHi='#c99a5c',woodDark='#52351f';
      const metals={wood:['#b17b42','#e2bd78','#714724'],stone:['#777d83','#c2c7ca','#42484f'],iron:['#aeb9c4','#f3f6f7','#64717c'],diamond:['#33bec7','#b8fff6','#176f86']};
      const materialFor=id=>[19,25,58,61].includes(id)?'wood':[20,26,59,62].includes(id)?'stone':[21,27,60,63].includes(id)?'iron':'diamond';
      if(id===18){line(4,13,11,3,woodDark,3,{h:0.65,r:0.82});line(5,12,12,2,woodHi,1,{h:0.72,r:0.78});p(4,11,2,2,'#986438');p(10,3,2,2,woodDark);}
      else if([19,20,21,25,26,27,58,59,60,61,62,63,146,147,148,149].includes(id)){
        const tier = materialFor(id);
        const mOpts = tier === 'iron' ? { h: 0.78, r: 0.24, m: 0.90 } : tier === 'diamond' ? { h: 0.80, r: 0.14, m: 0.35, e: 0.45 } : { h: 0.72, r: 0.78, m: 0 };
        const kind=(id===25||id===26||id===27||id===147)?'sword':(id===19||id===20||id===21||id===146)?'pickaxe':(id===58||id===59||id===60||id===148)?'axe':'shovel',m=metals[tier];
        line(4,14,12,4,woodDark,3,{h:0.60,r:0.82});line(5,13,11,5,woodHi,1,{h:0.66,r:0.78});
        if(kind==='pickaxe'){line(3,4,13,3,m[2],3,mOpts);line(4,3,13,2,m[0],2,mOpts);p(11,3,3,2,m[1],mOpts);}
        else if(kind==='sword'){line(5,11,12,3,m[2],3,mOpts);line(7,9,13,2,m[1],1,mOpts);line(3,11,8,6,m[0],2,mOpts);p(3,12,2,2,woodDark);}
        else if(kind==='axe'){p(8,3,5,6,m[2],mOpts);p(7,4,6,4,m[0],mOpts);p(8,3,3,2,m[1],mOpts);p(11,8,2,2,m[2],mOpts);}
        else{p(8,3,6,5,m[2],mOpts);p(9,3,5,3,m[0],mOpts);p(10,3,3,1,m[1],mOpts);}
      }else if([22,23,24,38,39,40].includes(id)){
        const cooked=id>=38,meat=id===22?'#c86d79':id===23?'#9c4b42':id===24?'#c27b70':id===38?'#a95338':id===39?'#783d2c':'#a65b43';
        p(3,6,9,6,meat,{h:0.66,r:cooked?0.58:0.38});p(5,4,7,3,meat,{h:0.70,r:cooked?0.58:0.38});p(2,8,2,3,meat);p(11,7,3,4,meat);
        p(4,11,7,2,cooked?'#603423':'#873d45');p(5,5,3,2,cooked?'#e7b17a':'#f2c5bd');p(9,7,2,2,cooked?'#d18a53':'#f0aaa3');p(4,7,2,2,'#432d29');
      }else if(id===35||id===36||id===37){
        const m=id===35?['#84939e','#f2f5f5','#53616c']:id===36?['#bd8b20','#ffdf61','#78510b']:['#a75e3b','#f4ac76','#663d2c'];
        const mOpts = { h: 0.78, r: 0.20, m: 0.94 };
        p(2,7,12,5,m[2],mOpts);p(3,5,10,6,m[0],mOpts);p(5,4,6,2,m[1],mOpts);p(4,10,8,1,m[1],mOpts);p(3,11,10,1,m[2],mOpts);
      }else if(id===69||id===145){
        const g=id===69?['#087a50','#47e7a0','#b6ffce']:['#087f98','#35d4df','#c1fff8'];
        const gOpts = { h: 0.82, r: 0.12, m: 0.25, e: 0.55 };
        p(5,2,6,2,g[1],gOpts);p(3,4,10,5,g[0],gOpts);p(4,9,8,3,g[0],gOpts);p(6,12,4,2,g[0],gOpts);p(6,4,3,3,g[2],gOpts);p(9,7,2,2,g[1],gOpts);
      }else if(id>=41&&id<=44){
        const m=['#788792','#dce5eb','#4b5864'];
        const aOpts = { h: 0.76, r: 0.26, m: 0.90 };
        if(id===41){p(3,6,10,5,m[0],aOpts);p(4,4,8,3,m[1],aOpts);p(4,9,8,2,m[2],aOpts);p(3,4,2,4,m[0],aOpts);p(11,4,2,4,m[0],aOpts);}
        if(id===42){p(3,3,10,10,m[0],aOpts);p(5,2,6,3,m[1],aOpts);p(6,6,4,4,m[1],aOpts);p(4,12,8,2,m[2],aOpts);}
        if(id===43){p(3,2,10,5,m[0],aOpts);p(4,6,4,8,m[1],aOpts);p(9,6,4,8,m[1],aOpts);p(4,13,3,1,m[2],aOpts);p(9,13,3,1,m[2],aOpts);}
        if(id===44){p(3,7,4,7,m[0],aOpts);p(9,7,4,7,m[0],aOpts);p(2,12,6,2,m[2],aOpts);p(8,12,6,2,m[2],aOpts);p(4,8,2,3,m[1],aOpts);p(10,8,2,3,m[1],aOpts);}
      }else if(id===134||id===135){
        const bOpts = { h: 0.74, r: 0.28, m: 0.88 };
        p(2,3,12,2,'#65727a',bOpts);p(3,5,2,7,'#87949d',bOpts);p(11,5,2,7,'#87949d',bOpts);p(4,11,8,2,'#65727a',bOpts);
        p(4,6,8,5,id===135?'#3589bf':'#aebbc3',id===135?{h:0.65,r:0.08,m:0.05}:bOpts);p(5,7,6,1,id===135?'#85d5f1':'#e7edf0');p(5,13,6,1,'#3b454d',bOpts);
      }else if(id===12){line(6,14,9,5,woodDark,2,{h:0.62,r:0.82});line(7,13,10,4,woodHi,1);p(7,2,4,4,'#ffb32f',{h:0.78,r:0.4,e:0.95});p(8,1,2,3,'#fff09a',{h:0.84,r:0.3,e:1.0});p(6,4,1,2,'#f46b24',{h:0.74,r:0.5,e:0.85});}
      else if(id===102||id===124){p(5,3,6,3,id===102?'#e3ac43':'#e9b33f',{h:0.74,r:0.25,e:0.92});p(6,6,4,7,id===102?'#a4c8b3':'#e49c2b',{h:0.76,r:0.20,e:1.0});p(4,5,2,7,'#76532f',{h:0.68,r:0.35,m:0.8});p(10,5,2,7,'#76532f',{h:0.68,r:0.35,m:0.8});p(5,13,6,1,'#65452a');}
      else if(id>=183&&id<=185){
        const tier = id===183?'wood':id===184?'stone':'iron';
        const m = metals[tier];
        const mOpts = tier === 'iron' ? { h: 0.78, r: 0.24, m: 0.90 } : { h: 0.72, r: 0.78, m: 0 };
        line(4,14,11,5,woodDark,3,{h:0.60,r:0.82});
        line(5,13,10,6,woodHi,1,{h:0.66,r:0.78});
        p(7,3,6,2,m[2],mOpts); p(7,5,2,4,m[0],mOpts); p(9,3,4,1,m[1],mOpts);
      }else if(id===186){
        p(4,7,3,2,'#9cb658',{h:0.68,r:0.8}); p(8,5,2,3,'#b8d268',{h:0.72,r:0.78});
        p(10,9,3,2,'#859e45',{h:0.66,r:0.82}); p(5,11,3,2,'#a8c35f',{h:0.70,r:0.79});
        p(7,8,2,2,'#cce778',{h:0.75,r:0.75});
      }else if(id===187){
        line(6,14,10,2,'#d8b042',2,{h:0.70,r:0.75});
        p(8,2,4,3,'#f6d564',{h:0.76,r:0.7}); p(7,4,3,2,'#e8c148',{h:0.72,r:0.72});
        p(9,5,3,2,'#f8dd72',{h:0.75,r:0.7}); p(6,7,3,2,'#d8ae3a',{h:0.70,r:0.76});
        p(8,8,3,2,'#eec852',{h:0.72,r:0.72}); p(5,12,3,2,'#8c6a24',{h:0.62,r:0.85});
      }else if(id===188){
        p(3,6,10,6,'#965825',{h:0.65,r:0.82}); p(4,4,8,8,'#ba7636',{h:0.72,r:0.78});
        p(5,5,6,3,'#d8964e',{h:0.78,r:0.74}); p(4,10,8,2,'#6d3a14',{h:0.58,r:0.88});
        p(5,6,2,2,'#f0be72',{h:0.82,r:0.7}); p(8,6,2,2,'#f0be72',{h:0.82,r:0.7});
        p(6,8,4,1,'#7e4418');
      }else if(id===189){
        p(6,5,4,2,'#ea681c',{h:0.74,r:0.68}); p(6,7,3,3,'#f27824',{h:0.76,r:0.65});
        p(7,10,2,3,'#f27824',{h:0.74,r:0.65}); p(7,13,1,2,'#d25412',{h:0.70,r:0.72});
        p(7,6,1,5,'#ffa048',{h:0.82,r:0.60}); p(5,2,3,3,'#46922d',{h:0.68,r:0.85});
        p(8,1,3,4,'#5eb83c',{h:0.70,r:0.82});
      }else if(id===190){
        line(11,2,13,4,'#7a4c25',2,{h:0.72,r:0.78});
        line(13,4,12,12,'#8c582c',2,{h:0.72,r:0.78});
        line(12,12,10,14,'#7a4c25',2,{h:0.72,r:0.78});
        line(11,2,3,10,'#dedcd6',1,{h:0.65,r:0.5,m:0.2});
        line(3,10,10,14,'#dedcd6',1,{h:0.65,r:0.5,m:0.2});
        p(12,7,2,3,'#4e3018');
      }else if(id===191){
        line(4,12,12,4,'#8e7048',1,{h:0.65,r:0.8});
        p(12,3,2,2,'#626870',{h:0.82,r:0.35,m:0.7}); p(13,2,2,1,'#7c848e',{h:0.85,r:0.3,m:0.75});
        p(3,12,2,2,'#d8d8de',{h:0.68,r:0.9}); p(2,13,2,2,'#f0f0f4',{h:0.70,r:0.9});
      }else if(id===192){
        p(4,3,8,9,'#885930',{h:0.65,r:0.8}); p(5,4,6,7,'#a26c3c',{h:0.70,r:0.76});
        p(4,2,8,2,'#7c8894',{h:0.78,r:0.28,m:0.85}); p(3,4,2,7,'#7c8894',{h:0.78,r:0.28,m:0.85});
        p(11,4,2,7,'#7c8894',{h:0.78,r:0.28,m:0.85}); line(4,11,8,14,'#7c8894',2,{h:0.78,r:0.28,m:0.85});
        line(11,11,8,14,'#7c8894',2,{h:0.78,r:0.28,m:0.85}); p(7,6,2,3,'#56626d',{h:0.84,r:0.24,m:0.9});
      }else if(id===193){
        line(4,12,11,5,'#e0ddd4',3,{h:0.75,r:0.85});
        p(3,11,2,2,'#c8c4b8'); p(4,13,2,2,'#c8c4b8');
        p(10,3,2,2,'#f2efe8'); p(12,5,2,2,'#f2efe8');
      }else if(id===194){
        p(3,8,4,4,'#e6e6e2',{h:0.7,r:0.95}); p(7,5,4,4,'#f4f4f0',{h:0.75,r:0.95});
        p(10,9,3,3,'#dadad6',{h:0.68,r:0.95}); p(6,10,3,3,'#ffffff',{h:0.78,r:0.95});
        p(8,7,2,2,'#ffffff',{h:0.82,r:0.95});
      }else if(id===195){
        line(3,11,8,4,'#f0f0f5',1,{h:0.68,r:0.9}); line(8,4,13,7,'#dcdce2',1,{h:0.65,r:0.9});
        line(13,7,9,13,'#f8f8fc',1,{h:0.70,r:0.9}); line(9,13,4,8,'#c8c8d0',1,{h:0.62,r:0.9});
      }else if(id===152){
        // Amethyst Shard
        line(5,12,11,3,'#7838c8',3,{h:0.78,r:0.12,e:0.55});
        line(6,11,11,3,'#b678ff',2,{h:0.86,r:0.08,e:0.78});
        p(10,3,2,3,'#eedbff',{h:0.94,r:0.05,e:0.92});
      }else if(id===153){
        // Spyglass (copper barrel + amethyst lens)
        const cOpts={h:0.78,r:0.22,m:0.90};
        line(3,13,11,5,'#b86834',3,cOpts);
        line(5,11,12,4,'#e4a058',2,cOpts);
        p(11,2,3,3,'#30263a',{h:0.84,r:0.24,m:0.65});
        p(12,3,2,2,'#b888ff',{h:0.90,r:0.06,e:0.62});
        p(2,12,2,2,'#5e341c',cOpts);
      }else if(id===154){
        // Campfire icon
        p(2,11,12,2,'#6e4322',{h:0.62,r:0.84});
        p(3,10,10,2,'#8c572e',{h:0.66,r:0.82});
        p(5,8,6,3,'#ff7418',{h:0.72,r:0.35,e:0.92});
        p(6,5,4,4,'#ffaf28',{h:0.78,r:0.25,e:0.98});
        p(7,3,2,4,'#fff288',{h:0.84,r:0.18,e:1.00});
      }else if(id===160){
        // Glider Wings
        const wOpts={h:0.76,r:0.68,m:0.12};
        p(2,4,5,8,'#cfc6b4',wOpts); p(9,4,5,8,'#cfc6b4',wOpts);
        p(3,5,4,6,'#efe9dc',wOpts); p(9,5,4,6,'#efe9dc',wOpts);
        p(6,3,4,6,'#7c5838',{h:0.80,r:0.74});
        p(7,5,2,5,'#a66ef2',{h:0.82,r:0.22,e:0.50});
      }else if(id===161){
        // Wayfinder Compass
        const mOpts={h:0.78,r:0.22,m:0.88};
        p(4,2,8,12,'#8c96a0',mOpts); p(2,4,12,8,'#8c96a0',mOpts);
        p(4,4,8,8,'#262b33',{h:0.46,r:0.55});
        p(5,5,6,6,'#d8dee6',{h:0.62,r:0.40});
        line(8,5,8,8,'#d6332c',1,{h:0.86,r:0.24,e:0.40});
        p(7,8,2,3,'#3e4652');
      }else if(id===162){
        // Golden Apple
        const gOpts={h:0.80,r:0.14,m:0.92,e:0.22};
        p(7,2,2,2,'#6b4722',{h:0.65,r:0.82});
        p(8,1,3,2,'#4a8e36',{h:0.70,r:0.80});
        p(4,4,8,9,'#e8ac1e',gOpts); p(3,6,10,5,'#f7ca36',gOpts);
        p(5,5,3,3,'#fff49c',{h:0.90,r:0.08,m:0.96,e:0.45});
      }
    };
    const itemIconIds=[12,18,19,20,21,22,23,24,25,26,27,35,36,37,38,39,40,41,42,43,44,58,59,60,61,62,63,69,102,124,134,135,145,146,147,148,149,152,153,154,160,161,162,183,184,185,186,187,188,189,190,191,192,193,194,195];
    for(const id of itemIconIds)drawItemTile(id);

    // 8-pixel extruded gutters keep neighbouring block tiles from bleeding into
    // one another when atlas filtering is applied by the WebGPU sampler.
    const canvas = document.createElement('canvas');
    canvas.width = cols * slot;
    canvas.height = rows * slot;
    const atlasCtx = canvas.getContext('2d');

    const normalCanvas = document.createElement('canvas');
    normalCanvas.width = cols * slot;
    normalCanvas.height = rows * slot;
    const normalCtx = normalCanvas.getContext('2d');

    const pbrCanvas = document.createElement('canvas');
    pbrCanvas.width = cols * slot;
    pbrCanvas.height = rows * slot;
    const pbrCtx = pbrCanvas.getContext('2d');

    if (!atlasCtx || !normalCtx || !pbrCtx) throw new Error('Could not create the filtered block atlases.');
    atlasCtx.imageSmoothingEnabled = false;
    normalCtx.imageSmoothingEnabled = false;
    pbrCtx.imageSmoothingEnabled = false;

    const paddedAlbedo = atlasCtx.createImageData(slot, slot);
    const paddedNormal = normalCtx.createImageData(slot, slot);
    const paddedPbr = pbrCtx.createImageData(slot, slot);
    const tileNormals = new Uint8ClampedArray(tile * tile * 4);
    const normalStrength = 2.8;

    for (let id = 1; id <= 287; id++) {
      const col = (id - 1) % cols;
      const row = Math.floor((id - 1) / cols);
      const sx0 = col * tile;
      const sy0 = row * tile;
      const sourcePixels = ctx.getImageData(sx0, sy0, tile, tile).data;

      // Compute tangent-space Sobel micro-normals strictly inside this 16x16 tile.
      const sampleH = (lx, ly) => {
        const cx = Math.max(0, Math.min(tile - 1, lx));
        const cy = Math.max(0, Math.min(tile - 1, ly));
        return heightGrid[(sy0 + cy) * srcW + (sx0 + cx)];
      };
      for (let ly = 0; ly < tile; ly++) {
        for (let lx = 0; lx < tile; lx++) {
          const dx = (sampleH(lx - 1, ly) - sampleH(lx + 1, ly)) * normalStrength;
          const dy = (sampleH(lx, ly - 1) - sampleH(lx, ly + 1)) * normalStrength;
          const invLen = 1 / Math.hypot(dx, dy, 1.0);
          const ni = (ly * tile + lx) * 4;
          tileNormals[ni] = Math.round(((dx * invLen) * 0.5 + 0.5) * 255);
          tileNormals[ni + 1] = Math.round(((dy * invLen) * 0.5 + 0.5) * 255);
          tileNormals[ni + 2] = Math.round(((1.0 * invLen) * 0.5 + 0.5) * 255);
          tileNormals[ni + 3] = 255;
        }
      }

      for (let py = 0; py < slot; py++) {
        const ly = Math.max(0, Math.min(tile - 1, py - gutter));
        for (let px = 0; px < slot; px++) {
          const lx = Math.max(0, Math.min(tile - 1, px - gutter));
          const srcIdx = (ly * tile + lx) * 4;
          const gridIdx = (sy0 + ly) * srcW + (sx0 + lx);
          const dstIdx = (py * slot + px) * 4;

          paddedAlbedo.data[dstIdx] = sourcePixels[srcIdx];
          paddedAlbedo.data[dstIdx + 1] = sourcePixels[srcIdx + 1];
          paddedAlbedo.data[dstIdx + 2] = sourcePixels[srcIdx + 2];
          paddedAlbedo.data[dstIdx + 3] = sourcePixels[srcIdx + 3];

          paddedNormal.data[dstIdx] = tileNormals[srcIdx];
          paddedNormal.data[dstIdx + 1] = tileNormals[srcIdx + 1];
          paddedNormal.data[dstIdx + 2] = tileNormals[srcIdx + 2];
          paddedNormal.data[dstIdx + 3] = 255;

          paddedPbr.data[dstIdx] = Math.round(clamp(roughGrid[gridIdx], 0.04, 1) * 255);
          paddedPbr.data[dstIdx + 1] = Math.round(clamp(metalGrid[gridIdx], 0, 1) * 255);
          paddedPbr.data[dstIdx + 2] = Math.round(clamp(emissiveGrid[gridIdx], 0, 1) * 255);
          paddedPbr.data[dstIdx + 3] = 255;
        }
      }

      atlasCtx.putImageData(paddedAlbedo, col * slot, row * slot);
      normalCtx.putImageData(paddedNormal, col * slot, row * slot);
      pbrCtx.putImageData(paddedPbr, col * slot, row * slot);
    }

    return { canvas, normalCanvas, pbrCanvas };
  }

  // Make a tiny pixel-art atlas in memory.  // Make a tiny pixel-art atlas in memory. These are PNG-style transparent
  // sprites, but no external image files are needed.
  function createAnimalAtlas() {
    const atlas = document.createElement('canvas');
    atlas.width = 384;
    atlas.height = 64;
    const ctx = atlas.getContext('2d');
    if (!ctx) throw new Error('Could not create the BoxCraft animal sprite canvas.');
    ctx.imageSmoothingEnabled = false;

    function rect(x, y, w, h, color) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }

    function outline(x, y, w, h, color) {
      rect(x, y, w, h, color);
    }

    // Pig sprite, atlas region 0..63.
    ctx.save();
    ctx.translate(0, 0);
    rect(11, 39, 9, 17, '#7f4148');
    rect(23, 40, 9, 16, '#7f4148');
    rect(39, 40, 9, 16, '#7f4148');
    rect(50, 39, 8, 17, '#7f4148');
    rect(9, 20, 46, 27, '#ad5963');
    rect(12, 17, 40, 27, '#e58b97');
    rect(39, 12, 20, 25, '#e58b97');
    rect(42, 8, 7, 9, '#bd6872');
    rect(53, 9, 6, 9, '#bd6872');
    rect(51, 27, 12, 11, '#f4a6ad');
    rect(54, 30, 3, 4, '#7d4650');
    rect(59, 30, 3, 4, '#7d4650');
    rect(45, 20, 3, 4, '#262329');
    rect(57, 20, 3, 4, '#262329');
    rect(9, 29, 6, 11, '#f3a0a7');
    ctx.restore();

    // Cow sprite, atlas region 64..127.
    ctx.save();
    ctx.translate(64, 0);
    rect(12, 39, 9, 17, '#383331');
    rect(24, 40, 9, 16, '#383331');
    rect(40, 40, 9, 16, '#383331');
    rect(51, 39, 8, 17, '#383331');
    rect(8, 20, 48, 27, '#d9d4c6');
    rect(12, 17, 42, 27, '#f0eadc');
    rect(17, 20, 13, 12, '#5a4339');
    rect(38, 31, 13, 11, '#5a4339');
    rect(40, 12, 19, 25, '#eee7d7');
    rect(43, 7, 6, 8, '#8c8171');
    rect(54, 7, 6, 8, '#8c8171');
    rect(49, 28, 14, 10, '#d49c8f');
    rect(52, 31, 3, 3, '#44332e');
    rect(59, 31, 3, 3, '#44332e');
    rect(45, 20, 3, 4, '#252326');
    rect(57, 20, 3, 4, '#252326');
    ctx.restore();

    // Sheep sprite, atlas region 128..191.
    ctx.save();
    ctx.translate(128, 0);
    rect(12, 40, 9, 16, '#49403b');
    rect(24, 40, 9, 16, '#49403b');
    rect(40, 40, 9, 16, '#49403b');
    rect(51, 40, 8, 16, '#49403b');
    rect(8, 21, 49, 27, '#bdbdb5');
    rect(11, 15, 43, 33, '#f0eee4');
    rect(15, 11, 12, 11, '#e4e2d9');
    rect(30, 9, 13, 13, '#f4f1e8');
    rect(45, 14, 10, 11, '#e6e3da');
    rect(42, 17, 18, 23, '#4a403d');
    rect(48, 29, 15, 10, '#af867d');
    rect(52, 32, 3, 3, '#342b2a');
    rect(59, 32, 3, 3, '#342b2a');
    rect(46, 23, 3, 4, '#111');
    rect(57, 23, 3, 4, '#111');
    ctx.restore();

    // Dog sprite, atlas region 192..255.
    ctx.save(); ctx.translate(192, 0);
    rect(12,40,8,16,'#65432e'); rect(25,40,8,16,'#65432e');
    rect(40,40,8,16,'#65432e'); rect(52,40,8,16,'#65432e');
    rect(8,22,47,25,'#b98555'); rect(13,17,39,26,'#d7ad7d');
    rect(42,10,18,25,'#c49360'); rect(43,7,7,9,'#694633'); rect(55,7,7,9,'#694633');
    rect(49,26,13,10,'#4e3429'); rect(52,29,3,3,'#151515'); rect(59,29,3,3,'#151515');
    rect(45,19,3,4,'#161616'); rect(57,19,3,4,'#161616'); rect(7,25,5,17,'#7a4f34');
    ctx.restore();

    // Cat sprite, atlas region 256..319.
    ctx.save(); ctx.translate(256, 0);
    rect(12,40,8,16,'#4a4543'); rect(25,40,8,16,'#4a4543');
    rect(40,40,8,16,'#4a4543'); rect(52,40,8,16,'#4a4543');
    rect(8,22,48,25,'#77716d'); rect(13,18,39,25,'#aaa29a');
    rect(40,10,20,25,'#aaa29a'); rect(42,5,8,13,'#4e4845'); rect(54,5,8,13,'#4e4845');
    rect(44,8,4,7,'#d79b9a'); rect(56,8,4,7,'#d79b9a');
    rect(49,27,13,9,'#bd9990'); rect(53,29,2,2,'#262222'); rect(60,29,2,2,'#262222');
    rect(46,19,3,4,'#111'); rect(58,19,3,4,'#111');
    ctx.restore();

    // Villager sprite, atlas region 320..383.
    ctx.save(); ctx.translate(320, 0);
    rect(13,40,10,16,'#55483b'); rect(27,40,10,16,'#55483b');
    rect(8,21,49,28,'#6e5942'); rect(14,17,39,27,'#856c52');
    rect(40,8,20,29,'#c69a72'); rect(42,5,8,9,'#5a4437'); rect(55,5,7,9,'#5a4437');
    rect(44,19,4,4,'#25201c'); rect(57,19,4,4,'#25201c');
    rect(49,27,13,5,'#71503a'); rect(48,32,14,4,'#4d372a');
    rect(47,11,14,5,'#6b4d38'); rect(45,24,16,2,'#d4ae8b');
    ctx.restore();

    return atlas;
  }

  function create(config) {
    const options = config && typeof config === 'object' && !('getContext' in config)
      ? config
      : { canvas: config };
    const canvas = typeof options.canvas === 'string'
      ? document.querySelector(options.canvas)
      : options.canvas;

    if (!canvas || typeof canvas.getContext !== 'function') {
      throw new Error('BoxCraft.create needs a valid canvas element in { canvas }.');
    }

    if (typeof global.isSecureContext === 'boolean' && !global.isSecureContext) {
      throw new Error('BoxCraft requires a secure context for WebGPU. Open it using trusted HTTPS on this device.');
    }
    if (!global.navigator || !global.navigator.gpu) {
      throw new Error('WebGPU is unavailable in this browser. Use a current browser and device with WebGPU support.');
    }
    const renderingBackend = 'Three.js r187 WebGPU (strict, no fallback)';
    const extensionInfo = { webgpu: true, noFallback: true, renderer: 'Three.js r187' };

    const seedInput = options.seed == null || options.seed === '' ? Date.now() : options.seed;
    let seedNumber = Number(seedInput);
    if (!Number.isFinite(seedNumber) || seedNumber === 0) {
      const seedText = String(seedInput);
      seedNumber = 2166136261;
      for (let i = 0; i < seedText.length; i++) {
        seedNumber ^= seedText.charCodeAt(i);
        seedNumber = Math.imul(seedNumber, 16777619);
      }
    }
    const seed = seedNumber | 0;
    const seedDisplay = String(seedInput).slice(0,40);
    const worldId = options.worldId == null || options.worldId === ''
      ? null
      : String(options.worldId);
    const persistentWorldId = worldId && !worldId.startsWith('legacy:')
      ? worldId
      : null;
    const worldStorageKey = persistentWorldId
      ? 'picocraft-world-id-' + persistentWorldId
      : 'picocraft-world-' + seed;
    const databaseWorldKey = persistentWorldId
      ? 'world-' + persistentWorldId
      : 'seed-' + seed;
    const voidWorld = options.worldType === 'void';
    const activeModIds = new Set(Array.isArray(options.enabledMods) ? options.enabledMods.map(String) : Array.from(registeredMods.keys()));
    const activeModRecords = Array.from(registeredMods.values()).filter(mod => activeModIds.has(mod.id));
    const activeModEntities = activeModRecords.flatMap(mod => mod.entities || []);
    const activeModStructures = activeModRecords.flatMap(mod => mod.structures || []);
    const activeModBiomes = activeModRecords.flatMap(mod => mod.biomes || []).slice(0,32);
    const activeModTerrainModifiers = activeModRecords.flatMap(mod => mod.terrainModifiers || []).slice(0,32);
    const MOD_EVENT_NAMES = Object.freeze(['world.ready', 'block.changed', 'block.placed', 'block.broken', 'entity.spawned', 'entity.damaged', 'entity.despawned']);
    const modEventListeners = new Map();
    function emitModEvent(name, detail = {}) {
      if (!MOD_EVENT_NAMES.includes(name)) return;
      const listeners = modEventListeners.get(name);
      if (!listeners || !listeners.size) return;
      const event = Object.freeze({ ...detail, type: name, worldSeed: seed });
      for (const listener of Array.from(listeners)) {
        try { listener(event); }
        catch (error) { console.warn('[BoxCraft mod event:' + name + '] Listener failed:', error); }
      }
    }
    function subscribeModEvent(name, callback) {
      if (!MOD_EVENT_NAMES.includes(name)) throw new Error('Unsupported BoxCraft mod event: ' + name);
      if (typeof callback !== 'function') throw new TypeError('Mod event listener must be a function.');
      let listeners = modEventListeners.get(name);
      if (!listeners) { listeners = new Set(); modEventListeners.set(name, listeners); }
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
        if (!listeners.size) modEventListeners.delete(name);
      };
    }
    const texturePackPreset = ['classic','lush','sunlit','deepstone'].includes(options.texturePackPreset) ? options.texturePackPreset : 'classic';
    let renderDistance = clamp(Number(options.renderDistance) || 4, 1, 16);
    let lookSensitivity = clamp(Number(options.lookSensitivity) || 4, 1, 12) / 1000;
    let fieldOfView = clamp(Number(options.fieldOfView) || 70, 60, 100);
    let fogMode = ['off', 'light', 'balanced', 'dense'].includes(options.fogMode) ? options.fogMode : 'balanced';
    let textureFilter = 'pixel';
    let brightnessMode = ['adaptive', 'balanced', 'darker'].includes(options.brightnessMode) ? options.brightnessMode : 'adaptive';
    let colorProfile = ['natural', 'muted', 'vibrant'].includes(options.colorProfile) ? options.colorProfile : 'natural';
    let renderScale = clamp(Number(options.renderScale) || 100, 65, 115) / 100;
    let shaderEffectsState = {
      waterWaves: options.waterWaves !== false,
      waterShimmer: options.waterShimmer !== false,
      colorGrading: options.colorGrading === true,
      warmLighting: options.warmLighting === true,
      terrainDither: options.terrainDither === true,
      waterTint: options.waterTint !== false
    };
    let activeFogStart = 0;
    let activeFogEnd = 1;
    let activeFogColor = [0.40, 0.66, 0.88];
    let gpuTimeMs = null;
    const canBreakBlock = typeof options.canBreakBlock === 'function' ? options.canBreakBlock : null;
    const canPlaceBlock = typeof options.canPlaceBlock === 'function' ? options.canPlaceBlock : null;
    let mode = options.mode === 'creative' ? 'creative' : 'survival';
    let running = true;
    let paused = false;
    let inventoryOpen = false;
    let craftingTableOpen = false;
    let furnaceOpen = false;
    let inventoryTab = mode === 'creative' ? 'creative' : 'inventory';
    let creativeCategory = 'all';
    let creativeSearch = '';
    let creativeGrid = null;
    let furnacePanel = null;
    let furnaceState = { input: { id: 0, count: 0 }, fuel: { id: 0, count: 0 }, output: { id: 0, count: 0 }, burnTime: 0, burnMax: 0, progress: 0 };
    const furnaceStates = new Map();
    let activeFurnaceKey = 'default';
    let furnaceRefreshTimer = 0;
    let dead = false;
    let animationFrame = 0;
    let lastFrame = 0;
    let frameCounter = 0;
      const mapMode = 'hidden';
      const WATER_LEVEL = 13;
    // Scale background chunk work down when the previous frame was expensive.
    let chunkWorkScale = 1;
    let fps = 0;
    let fpsFrames = 0;
    let fpsTime = 0;
    let selectedSlot = 0;
    let offhandSlot = { id: 0, count: 0 };
    let itemDrops = [];
    let dropSequence = 0;
    let breakTarget = null;
    let breakProgress = 0;
    let breakHeld = false;
    let currentBreakDuration = 0.75;
    let footstepTimer = 0;
    let miningHitTimer = 0;
    let eatTickTimer = 0;
    let wasOnGround = false;
    let wasInWater = false;
    let lastFallSpeed = 0;
    let audioContext = null;
    let audioMaster = null;
    let audioSfxBus = null;
    let audioAmbienceBus = null;
    let audioMusicBus = null;
    let audioCompressor = null;
    let audioReverbWet = null;
    let audioReverbSend = null;
    let audioBuffers = null;
    let audioAmbienceNodes = null;
    const soundCooldowns = new Map();
    const normVol = (v, fallback) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return fallback;
      return clamp(n > 1 ? n / 100 : n, 0, 1);
    };
    let soundEnabled = options.soundEnabled !== false;
    let masterVolume = normVol(options.masterVolume, 0.90);
    let sfxVolume = normVol(options.sfxVolume, 1.0);
    let ambienceVolume = normVol(options.ambienceVolume, 0.80);
    let musicVolume = normVol(options.musicVolume, 0.55);
    let audioEnvScanTimer = 0;
    let audioNearWater = 0;
    let audioNearFire = 0;
    let audioRoofed = 0;
    let caveDripTimer = 4.0;
    let natureChirpTimer = 3.2;
    let mobAmbientSoundTimer = 3.5;
    let musicStepTimer = 2.4;
    let musicPhraseIndex = 0;
    let musicNoteIndex = 0;
    let musicRestTimer = 1.5;
    let inventoryPanel = null;
    let recipeElement = null;
    let inventoryGrid = null;
    const animals = [];
    const projectiles = [];
    const HOSTILE_MOBS = new Set(['zombie', 'skeleton', 'spider', 'slime', 'creeper']);
    const villagerVillageKeys = new Set();
    const JOURNEY_TRACK_DEFS = {
      wood:    { label:'Woodcutter', task:'Gather logs', unit:'logs', base:10, step:5, reward:9, rewardBase:12, rewardStep:4 },
      stone:   { label:'Stoneworker', task:'Mine stone', unit:'blocks', base:20, step:10, reward:35, rewardBase:1, rewardStep:1 },
      ore:     { label:'Prospector', task:'Mine ore', unit:'ores', base:3, step:2, reward:69, rewardBase:1, rewardStep:1 },
      explore: { label:'Naturalist', task:'Discover biomes', unit:'biomes', base:3, step:2, reward:12, rewardBase:4, rewardStep:2 },
      cave:    { label:'Cave delver', task:'Mine underground', unit:'blocks', base:8, step:4, reward:145, rewardBase:1, rewardStep:1 },
      village: { label:'Neighbour', task:'Trade with villagers', unit:'trades', base:2, step:1, reward:36, rewardBase:1, rewardStep:1 }
    };
    const journey = {
      tracks: Object.fromEntries(Object.keys(JOURNEY_TRACK_DEFS).map(key => [key, { tier:0, progress:0 }])),
      visitedBiomes: []
    };
    let journeyBiomeScanTimer = 0;
    let animalClock = 0;
    let lastAnimalAttack = 0;
    let lastPlayerAttack = 0;
    let playerAttackStartedAt = 0;
    let placeHeld = false;
    let placeQueued = false;
    let placeRequestHit = null;
    let placeDelayRemaining = 0;
    let placeRepeatTimer = 0;
    let chunkPrepareTimer = 0;
    // Remember the last real travel direction so terrain ahead of the player is prepared first.
    let chunkTravelX = 0;
    let chunkTravelZ = -1;
    const PLACE_DELAY = 0;
    const PLACE_REPEAT_DELAY = 0.14;
    let pointerLocked = false;
    const activeActionPointers = new Map();
    const activeActionCounts = new Map();
    const deviceHasTouch = () => ('ontouchstart' in global) || Number(navigator.maxTouchPoints || 0) > 0;
    let inputMode = ['auto', 'pc', 'touchscreen'].includes(options.inputMode) ? options.inputMode : 'auto';
    let touchMode = inputMode === 'touchscreen' || (inputMode === 'auto' && deviceHasTouch());
    let sprintMode = ['hold', 'toggle'].includes(options.sprintMode) ? options.sprintMode : 'toggle';
    let sprintToggled = false;
    const HUD_POSITIONS = ['top-left', 'top-center', 'top-right', 'center-left', 'center-right', 'bottom-left', 'bottom-center', 'bottom-right'];
    let hudPosition = HUD_POSITIONS.includes(options.hudPosition) ? options.hudPosition : 'top-right';
    const HUD_DRAG_STORAGE_KEY = 'picocraft_hud_drag_position_v1';
    let hudDragPosition = null;
    let hudDragPointer = null;
    const AUTO_JUMP_STORAGE_KEY = 'picocraft_auto_jump_v1';
    let autoJumpEnabled = true;
    try {
      const savedAutoJump = global.localStorage && global.localStorage.getItem(AUTO_JUMP_STORAGE_KEY);
      if (savedAutoJump === '0' || savedAutoJump === 'false') autoJumpEnabled = false;
    } catch (_) {}
    function toggleAutoJump() {
      autoJumpEnabled = !autoJumpEnabled;
      try { if (global.localStorage) global.localStorage.setItem(AUTO_JUMP_STORAGE_KEY, autoJumpEnabled ? '1' : '0'); } catch (_) {}
      showMessage('Auto-jump: ' + (autoJumpEnabled ? 'ON' : 'OFF') + ' (J)');
      return autoJumpEnabled;
    }
    try {
      const savedHudPosition = global.localStorage && global.localStorage.getItem(HUD_DRAG_STORAGE_KEY);
      const parsedHudPosition = savedHudPosition ? JSON.parse(savedHudPosition) : null;
      if (parsedHudPosition && Number.isFinite(Number(parsedHudPosition.x)) && Number.isFinite(Number(parsedHudPosition.y))) {
        hudDragPosition = {
          x: clamp(Number(parsedHudPosition.x), 0, 1),
          y: clamp(Number(parsedHudPosition.y), 0, 1)
        };
      }
    } catch (_) {}

    function isSprinting() {
      return sprintMode === 'toggle' ? sprintToggled : keys.has('q');
    }

    function updateSprintButton() {
      if (!touchControls) return;
      const button = touchControls.querySelector('[data-action="sprint"]');
      if (!button) return;
      const active = isSprinting();
      button.textContent = sprintMode === 'toggle' ? (active ? 'Sprint ON' : 'Sprint') : 'Run';
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('pc-sprinting', active);
    }

    function pressSprint() {
      if (sprintMode === 'toggle') sprintToggled = !sprintToggled;
      else keys.add('q');
      updateSprintButton();
    }

    function releaseSprint() {
      if (sprintMode === 'hold') keys.delete('q');
      updateSprintButton();
    }
    let worldDirty = false;
    let saveTimer = 0;
    const remotePlayers = new Map();
    let applyingRemoteBlock = false;
    const onBlockChange = typeof options.onBlockChange === 'function' ? options.onBlockChange : null;
    const nameTagLayer = document.createElement('div');
    const heldItemOverlay = document.createElement('canvas');
    heldItemOverlay.width = 220; heldItemOverlay.height = 180;
    heldItemOverlay.style.cssText = 'display:none;position:absolute;right:2%;bottom:3%;width:min(25vw,220px);height:auto;aspect-ratio:11/9;pointer-events:none;z-index:7;';
    const heldItemCtx = heldItemOverlay.getContext('2d');
    nameTagLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:8;';
    const canvasParent = canvas.parentElement || document.body;
    if (getComputedStyle(canvasParent).position === 'static') canvasParent.style.position = 'relative';
    canvasParent.appendChild(nameTagLayer);
    canvasParent.appendChild(heldItemOverlay);
    const chunks = new Map();
    const chunkGenerationQueue = [];
    const edits = new Map();
    // Client-side light index is bucketed by chunk so only nearby sources are
    // considered each frame. It never creates extra world entities or Pico work.
    const lightSourcesByChunk = new Map();
    const MAX_LOCAL_LIGHTS = 8;
    let localLightCache = [];
    let localLightCacheDirty = true;
    let localLightCacheFrame = -100;
    let lastLightScanX = NaN;
    let lastLightScanZ = NaN;
    function isLocalLightBlock(id) {
      return id === 12 || id === 93 || id === 102 || id === 114 || id === 124 || id === 144 || id === 151 || id === 154 || id === 159;
    }
    function trackLocalLight(x, y, z, id) {
      x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
      const chunkKey = key2(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
      const cellKey = key3(x, y, z);
      let bucket = lightSourcesByChunk.get(chunkKey);
      if (isLocalLightBlock(id)) {
        if (!bucket) {
          bucket = new Map();
          lightSourcesByChunk.set(chunkKey, bucket);
        }
        bucket.set(cellKey, { x, y, z, id });
        localLightCacheDirty = true;
      } else if (bucket) {
        bucket.delete(cellKey);
        localLightCacheDirty = true;
        if (!bucket.size) lightSourcesByChunk.delete(chunkKey);
      }
    }
    const keys = new Set();
    const waterFrontier = new Set();
    let waterTickTimer = 0;
    const MAX_WATER_FRONTIER = 1600;
    // Per-tick limits keep simulation work predictable without permanently
    // disabling water after a fixed number of blocks have flowed.
    const MAX_WATER_CHECKS_PER_TICK = 140;
    const MAX_WATER_CHANGES_PER_TICK = 28;
    const WATER_ACTIVE_DISTANCE = 36;
    const SEA_LEVEL = 13;
    const WATER_BIOME_LEVELS = Object.freeze({ ocean: SEA_LEVEL, river: SEA_LEVEL, lake: SEA_LEVEL, mangrove_swamp: SEA_LEVEL });
    const WATER_SEED_COLUMNS_PER_TICK = 32;
    let waterSeedChunks = [];
    let waterSeedChunkIndex = 0;
    let waterSeedColumnIndex = 0;
    let waterSeedLastX = NaN;
    let waterSeedLastZ = NaN;

    function waterQueueDistance(key) {
      const p = key.split(',').map(Number);
      return Math.max(Math.abs(p[0] - player.x), Math.abs(p[2] - player.z));
    }

    function queueWaterCell(x, y, z) {
      x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
      if (y < WORLD_MIN_Y || y > WORLD_MAX_Y ||
          Math.abs(x - player.x) > WATER_ACTIVE_DISTANCE ||
          Math.abs(z - player.z) > WATER_ACTIVE_DISTANCE) return false;
      const key = key3(x, y, z);
      if (waterFrontier.has(key)) return true;
      if (waterFrontier.size >= MAX_WATER_FRONTIER) {
        let farthestKey = null;
        let farthestDistance = Math.max(Math.abs(x - player.x), Math.abs(z - player.z));
        for (const queuedKey of waterFrontier) {
          const distance = waterQueueDistance(queuedKey);
          if (distance > farthestDistance) {
            farthestDistance = distance;
            farthestKey = queuedKey;
          }
        }
        if (!farthestKey) return false;
        waterFrontier.delete(farthestKey);
      }
      waterFrontier.add(key);
      return true;
    }

    function refreshNearbyWaterSeedScan() {
      const moved = !Number.isFinite(waterSeedLastX) ||
        Math.hypot(player.x - waterSeedLastX, player.z - waterSeedLastZ) >= 8;
      if (!moved) return;
      waterSeedLastX = player.x;
      waterSeedLastZ = player.z;
      waterSeedChunks = [];
      const maxChunkX = floorDiv(Math.floor(player.x), CHUNK_SIZE);
      const maxChunkZ = floorDiv(Math.floor(player.z), CHUNK_SIZE);
      // Saved/player-placed water is stored in edits. World-generation water is
      // deliberately excluded so oceans and lakes do not slowly flood nearby land.
      for (const [key, id] of edits) {
        if (!isWaterBlock(id)) continue;
        const p = key.split(',').map(Number);
        if (Math.abs(floorDiv(p[0], CHUNK_SIZE) - maxChunkX) > 3 ||
            Math.abs(floorDiv(p[2], CHUNK_SIZE) - maxChunkZ) > 3) continue;
        waterSeedChunks.push({ x: p[0], y: p[1], z: p[2] });
      }
      waterSeedChunkIndex = 0;
      waterSeedColumnIndex = 0;
    }

    function updateNearbyWaterSeedScan(budget = WATER_SEED_COLUMNS_PER_TICK) {
      refreshNearbyWaterSeedScan();
      while (budget > 0 && waterSeedChunkIndex < waterSeedChunks.length) {
        const water = waterSeedChunks[waterSeedChunkIndex++];
        queueWaterCell(water.x, water.y, water.z);
        budget--;
      }
      if (waterSeedChunkIndex >= waterSeedChunks.length) {
        waterSeedChunks = [];
        waterSeedChunkIndex = 0;
        waterSeedColumnIndex = 0;
      }
    }
    const inventory = Array.from({ length: 36 }, () => ({ id: 0, count: 0 }));
    const craftingGrid = Array.from({ length: 9 }, () => ({ id: 0, count: 0 }));
    let selectedCraftSlot = 0;
    let activeCraftMatch = null;
    const itemSlots = Object.keys(BLOCKS).map(Number).filter(id => id > 0 && !BLOCKS[id].liquid && !BLOCKS[id].internal && (!BLOCKS[id].modId || activeModIds.has(BLOCKS[id].modId)));
    // Both modes start with an empty inventory and hotbar.
    // Creative items are deliberately added from the Creative Items catalogue.
    const ARMOR_SLOT_FOR_ITEM = { 41: 'head', 42: 'chest', 43: 'legs', 44: 'feet' };
    const equippedArmor = {
      head: { id: 0, count: 0 }, chest: { id: 0, count: 0 },
      legs: { id: 0, count: 0 }, feet: { id: 0, count: 0 }
    };

    function clearInventory() {
      for (let i = 0; i < inventory.length; i++) inventory[i] = { id: 0, count: 0 };
      for (let i = 0; i < craftingGrid.length; i++) craftingGrid[i] = { id: 0, count: 0 };
      for (const key of Object.keys(equippedArmor)) equippedArmor[key] = { id: 0, count: 0 };
      updateUI();
      scheduleSave();
      return true;
    }
    const ITEM_CATEGORIES = {
      blocks: new Set([1,2,3,4,5,6,7,9,10,11,17,28,29,30,31,32,33,34,45,46,47,48,49,50,51,52,53,54,55,56,57,65,66,67,68,70,71,72,73,144,154,155,156,157,158,159,163,164,171,172,181,182,196,197,198,199]),
      nature: new Set([1,4,5,6,28,30,31,33,45,46,47,48,49,50,51,52,53,54,55,56,57,64,65,66,67,68,70,71,72,73,151,171,172,173,174,175,176,177,178,179,180,186,187,189,196,197,198,199]),
      ores: new Set([8,13,14,15,16,35,36,37,69,79,80,81,82,83,84,85,86,145,151,152,156,157,158]),
      tools: new Set([18,19,20,21,25,26,27,58,59,60,61,62,63,134,135,146,147,148,149,153,160,161,183,184,185,190,192,194]),
      food: new Set([22,23,24,38,39,40,162,188,189]),
      gear: new Set([41,42,43,44,160,192])
    };
    function isUnstackable(id) {
      return (id >= 19 && id <= 21) || (id >= 25 && id <= 27) || (id >= 41 && id <= 44) || (id >= 58 && id <= 63) || (id >= 146 && id <= 149) || (id >= 183 && id <= 185) || id === 153 || id === 160 || id === 161 || id === 190 || id === 192;
    }
    function armorPoints() {
      return (equippedArmor.head.id ? 1 : 0) + (equippedArmor.chest.id ? 3 : 0) +
        (equippedArmor.legs.id ? 2 : 0) + (equippedArmor.feet.id ? 1 : 0);
    }
    function armorSlotForItem(id) { return ARMOR_SLOT_FOR_ITEM[id] || null; }

    function clearPlayerInventory() {
      for (let i = 0; i < inventory.length; i++) inventory[i] = { id: 0, count: 0 };
      for (let i = 0; i < craftingGrid.length; i++) craftingGrid[i] = { id: 0, count: 0 };
      offhandSlot = { id: 0, count: 0 };
    }
    clearPlayerInventory();

    const chestStates = new Map();
    let activeChestCoord = null;
    let chestOpen = false;
    let chestGrid = null;
    let chestPanel = null;

    let bowDrawn = false;
    let bowDrawTime = 0;
    let shieldGuarding = false;
    let drownTimer = 0;
    let xp = 0;
    let level = 0;
    let homeBeacon = null;
    let spyglassActive = false;
    let minimapOpen = true;
    let activeFov = fieldOfView;
    const tntEntities = [];
    let glidingActive = false;
    let gliderAudioCooldown = 0;
    let fireflyTimer = 0;

    const weatherState = {
      type: 'clear',
      timer: 160 + Math.random() * 200,
      intensity: 0.0,
      targetIntensity: 0.0,
      lightningTimer: 0,
      lightningFlash: 0
    };

    let health = 20;
    let hunger = 20;
    let air = 10;
    let worldTime = 0.25;
    let lastHungerTick = 0;
    let cactusDamageTimer = 0;
    let jumpVelocity = 0;
    let onGround = false;
    let fly = mode === 'creative';
    let verticalVelocity = 0;
    let yaw = 0;
    let pitch = -0.12;
    let moveSpeed = mode === 'creative' ? 7.5 : 5.0;
    let playerStepAccumulator = 0;
    // Terrain fields are pure functions of world coordinates and seed.
    // A small bounded LRU avoids recalculating multi-octave noise for columns
    // queried repeatedly by neighbouring chunks, coast checks and structures.
    const TERRAIN_CACHE_LIMIT = 4096;
    const rawHeightCache = new Map();
    const waterLevelCache = new Map();
    const shorelineCache = new Map();
    const biomeCache = new Map();
    const rawTerrainPlanCache = new Map();
    const terrainPlanCache = new Map();

    const PLAYER_HITBOX = Object.freeze({ radius:0.30, height:1.75, eyeHeight:1.62 });
    const player = {
      x:0.5, y:voidWorld ? 24 : heightAt(0,0)+2, z:0.5,
      radius:PLAYER_HITBOX.radius, height:PLAYER_HITBOX.height
    };
    const camera = { x: player.x, y: player.y + 1.62, z: player.z };
    const renderCamera = { x: camera.x, y: camera.y, z: camera.z };
    let activeRenderCamera = renderCamera;
    let cameraViewMode = 0; // 0 first-person, 1 third-person rear, 2 third-person front

    modRegistryLocked = true;
    // Allocate the same canvas targets as the procedural atlas builder.
    // The prebuilt lossless WebP atlases avoid doing the full pixel/noise build
    // on every client. The old procedural generator remains the safe fallback.
    function makeAtlasCanvas(width, height) {
      const target = document.createElement('canvas');
      target.width = width;
      target.height = height;
      return target;
    }
    const blockAtlasCanvas = makeAtlasCanvas(256, 1152);
    const blockNormalAtlasCanvas = makeAtlasCanvas(256, 1152);
    const blockPbrAtlasCanvas = makeAtlasCanvas(256, 1152);
    const animalAtlasCanvas = makeAtlasCanvas(384, 64);

    async function initializeTextureAtlases() {
      const targets = [
        { key: 'albedo', canvas: blockAtlasCanvas, file: 'boxcraft_albedo_atlas.webp', width: 256, height: 1152 },
        { key: 'normal', canvas: blockNormalAtlasCanvas, file: 'boxcraft_normal_atlas.webp', width: 256, height: 1152 },
        { key: 'pbr', canvas: blockPbrAtlasCanvas, file: 'boxcraft_pbr_atlas.webp', width: 256, height: 1152 },
        { key: 'animals', canvas: animalAtlasCanvas, file: 'boxcraft_animals_atlas.webp', width: 384, height: 64 }
      ];
      let optimizedLoaded = false;
      try {
        // Mods that register extra blocks use the generator so their colours
        // and custom block definitions are retained.
        const hasCustomModBlocks = activeModRecords.some(mod => Array.isArray(mod.blocks) && mod.blocks.length > 0);
        if (hasCustomModBlocks) throw new Error('Custom mod blocks require the procedural atlas path.');
        if (typeof createImageBitmap !== 'function' || typeof fetch !== 'function') {
          throw new Error('WebP atlas decoding is unavailable in this browser.');
        }
        const baseUrl = new URL('./assets/boxcraft/v1/textures/webp/', ENGINE_SCRIPT_URL);
        const loaded = [];
        try {
          for (const target of targets) {
            const response = await fetch(new URL(target.file, baseUrl), { cache: 'force-cache' });
            if (!response.ok) throw new Error('HTTP ' + response.status + ' loading ' + target.file);
            const bitmap = await createImageBitmap(await response.blob());
            if (bitmap.width !== target.width || bitmap.height !== target.height) {
              bitmap.close?.();
              throw new Error('Unexpected dimensions for ' + target.file);
            }
            loaded.push({ target, bitmap });
          }
          for (const item of loaded) {
            const context = item.target.canvas.getContext('2d', { alpha: true, willReadFrequently: true });
            if (!context) throw new Error('Could not create ' + item.target.key + ' atlas canvas context.');
            context.clearRect(0, 0, item.target.canvas.width, item.target.canvas.height);
            context.imageSmoothingEnabled = false;
            context.drawImage(item.bitmap, 0, 0);
          }
          optimizedLoaded = true;
        } finally {
          for (const item of loaded) item.bitmap.close?.();
        }
      } catch (error) {
        console.warn('[BoxCraft] Optimized WebP atlases unavailable; using procedural texture generation.', error);
        const generated = createBlockAtlas();
        const copy = (source, target) => {
          const context = target.getContext('2d', { alpha: true, willReadFrequently: true });
          context.clearRect(0, 0, target.width, target.height);
          context.imageSmoothingEnabled = false;
          context.drawImage(source, 0, 0);
        };
        copy(generated.canvas, blockAtlasCanvas);
        copy(generated.normalCanvas, blockNormalAtlasCanvas);
        copy(generated.pbrCanvas, blockPbrAtlasCanvas);
        copy(createAnimalAtlas(), animalAtlasCanvas);
      }
      applyBuiltinTexturePreset(blockAtlasCanvas, texturePackPreset);
      return optimizedLoaded;
    }
    let threeRenderer = null;
    async function applyResourcePack(files) {
      await ready;
      if (!files || !files.length) throw new Error('Choose a resource-pack folder first.');
      const fileList = Array.from(files);
      const manifestFile = fileList.find(file => /(^|\/)manifest\.json$/i.test(file.webkitRelativePath || file.name));
      if (!manifestFile) throw new Error('Resource pack needs a manifest.json file.');
      if (manifestFile.size > 256 * 1024) throw new Error('Resource-pack manifest is too large.');
      const manifest = JSON.parse(await manifestFile.text());
      if (!['boxcraft-resource-pack', 'picocraft-resource-pack'].includes(manifest.format) || Number(manifest.version) !== 1) {
        throw new Error('Unsupported resource-pack format. Expected BoxCraft pack version 1.');
      }
      const textureMap = manifest.textures && typeof manifest.textures === 'object' ? manifest.textures : {};
      const entries = Object.entries(textureMap);
      if (!entries.length || entries.length > 255) throw new Error('Resource pack must define between 1 and 255 block textures.');
      const byPath = new Map();
      for (const file of fileList) {
        const path = String(file.webkitRelativePath || file.name).replace(/\\/g, '/');
        byPath.set(path, file);
        const pathParts = path.split('/');
        if (pathParts.length > 1) byPath.set(pathParts.slice(1).join('/'), file);
        byPath.set(pathParts.pop(), file);
      }
      const ctx = blockAtlasCanvas.getContext('2d', { willReadFrequently: true });
      const normalCtx = blockNormalAtlasCanvas.getContext('2d', { willReadFrequently: true });
      const pbrCtx = blockPbrAtlasCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Could not access the block texture atlas.');
      ctx.imageSmoothingEnabled = false;
      let loaded = 0;
      for (const [rawId, relativePath] of entries) {
        const id = Number(rawId);
        if (!Number.isInteger(id) || id < 1 || id > 255 || typeof relativePath !== 'string') continue;
        const path = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
        const file = byPath.get(path) || byPath.get(path.split('/').pop());
        const encodedPNG = /\.png\.b64$/i.test(file && file.name || '');
        if (!file || file.size > 2 * 1024 * 1024 || (!encodedPNG && !/^image\/(png|webp|svg\+xml)$/i.test(file.type) && !/\.(png|webp|svg)$/i.test(file.name))) continue;
        let bitmap;
        if (encodedPNG) {
          const binary = atob((await file.text()).trim());
          const bytes = new Uint8Array(binary.length);
          for (let n=0;n<binary.length;n++) bytes[n]=binary.charCodeAt(n);
          bitmap = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
        } else bitmap = await createImageBitmap(file);
        const tileCanvas = document.createElement('canvas');
        tileCanvas.width = 16; tileCanvas.height = 16;
        const tileContext = tileCanvas.getContext('2d', { willReadFrequently: true });
        tileContext.imageSmoothingEnabled = false;
        tileContext.drawImage(bitmap, 0, 0, 16, 16);
        if (bitmap.close) bitmap.close();
        const pixels = tileContext.getImageData(0, 0, 16, 16).data;
        const padded = ctx.createImageData(32, 32);
        const lumAt = (x, y) => {
          const cx = clamp(x, 0, 15), cy = clamp(y, 0, 15);
          const idx = (cy * 16 + cx) * 4;
          return (pixels[idx] * 0.299 + pixels[idx + 1] * 0.587 + pixels[idx + 2] * 0.114) / 255;
        };
        const paddedNorm = normalCtx ? normalCtx.createImageData(32, 32) : null;
        const paddedPbr = pbrCtx ? pbrCtx.createImageData(32, 32) : null;
        for (let py = 0; py < 32; py++) {
          const sy = clamp(py - 8, 0, 15);
          for (let px = 0; px < 32; px++) {
            const sx = clamp(px - 8, 0, 15);
            const si = (sy * 16 + sx) * 4;
            const di = (py * 32 + px) * 4;
            padded.data[di] = pixels[si];
            padded.data[di + 1] = pixels[si + 1];
            padded.data[di + 2] = pixels[si + 2];
            padded.data[di + 3] = pixels[si + 3];
            if (paddedNorm) {
              const dx = (lumAt(sx - 1, sy) - lumAt(sx + 1, sy)) * 2.2;
              const dy = (lumAt(sx, sy - 1) - lumAt(sx, sy + 1)) * 2.2;
              const inv = 1 / Math.hypot(dx, dy, 1);
              paddedNorm.data[di] = Math.round(((dx * inv) * 0.5 + 0.5) * 255);
              paddedNorm.data[di + 1] = Math.round(((dy * inv) * 0.5 + 0.5) * 255);
              paddedNorm.data[di + 2] = Math.round((inv * 0.5 + 0.5) * 255);
              paddedNorm.data[di + 3] = 255;
            }
            if (paddedPbr) {
              paddedPbr.data[di] = 206;
              paddedPbr.data[di + 1] = 0;
              paddedPbr.data[di + 2] = 0;
              paddedPbr.data[di + 3] = 255;
            }
          }
        }
        const col = (id - 1) % 8, row = Math.floor((id - 1) / 8);
        ctx.putImageData(padded, col * 32, row * 32);
        if (normalCtx && paddedNorm) normalCtx.putImageData(paddedNorm, col * 32, row * 32);
        if (pbrCtx && paddedPbr) pbrCtx.putImageData(paddedPbr, col * 32, row * 32);
        loaded++;
      }
      if (!loaded) throw new Error('No valid 16x16 PNG or WebP block textures were found.');
      if (threeRenderer) threeRenderer.refreshAtlas();
      itemIconCache.clear();
      showMessage('Resource pack applied: ' + String(manifest.name || 'Custom pack') + ' - ' + loaded + ' textures');
      return { name: String(manifest.name || 'Custom pack'), textures: loaded };
    }

    let threeRendererActive = false;
    let threeRendererDisposed = false;
    let shaderModRuntime = null;
    const rendererReady = initializeTextureAtlases().then(() => import(WEBGPU_RENDERER_URL)).then(module =>
      module.createPicoCraftWebGPURenderer({
        canvas,
        atlasCanvas: blockAtlasCanvas,
        normalAtlasCanvas: blockNormalAtlasCanvas,
        pbrAtlasCanvas: blockPbrAtlasCanvas,
        animalAtlasCanvas,
        textureFilter,
        ...shaderEffectsState,
        onDeviceLost: error => {
          threeRendererActive = false;
          reportEngineError('webgpu-device-lost', error);
          showMessage('WebGPU device lost. Reload BoxCraft to continue.');
        }
      })
    ).then(async renderer => {
      if (threeRendererDisposed) {
        renderer.dispose();
        return false;
      }
      threeRenderer = renderer;
      threeRendererActive = true;
      threeRenderer.setTextureFilter(textureFilter);
      try {
        const shaderRuntimeModule = await import(new URL('./shader-mod-runtime.js', ENGINE_SCRIPT_URL).href);
        shaderModRuntime = shaderRuntimeModule.createShaderModRuntime(threeRenderer);
      } catch (shaderError) {
        reportEngineError('shader-mod-runtime-init', shaderError);
        shaderModRuntime = null;
      }
      for (const chunk of chunks.values()) {
        chunk.meshBuild = null;
        chunk.needsMesh = true;
        chunk.threeSynced = false;
      }
      prepareVisibleChunks();
      return true;
    }).catch(error => {
      threeRendererActive = false;
      try { console.error('[BoxCraft] Strict WebGPU initialization failed:', error); } catch (_) {}
      throw error;
    });

    function applyBlockTextureFilter(nextFilter) {
      if (threeRenderer) threeRenderer.setTextureFilter(nextFilter);
    }
    const itemIconCache = new Map();
    function itemIconURL(id) {
      if (!id || !BLOCKS[id]) return '';
      if (itemIconCache.has(id)) return itemIconCache.get(id);
      const tile = id - 1;
      const col = tile % 8, row = Math.floor(tile / 8);
      const iconCanvas = document.createElement('canvas');
      iconCanvas.width = 32; iconCanvas.height = 32;
      const iconContext = iconCanvas.getContext('2d');
      iconContext.imageSmoothingEnabled = false;
      iconContext.drawImage(blockAtlasCanvas, col * 32 + 8, row * 32 + 8, 16, 16, 0, 0, 32, 32);
      const url = iconCanvas.toDataURL('image/png');
      itemIconCache.set(id, url);
      return url;
    }
    function itemIconMarkup(id, sizeClass) {
      if (!id || !BLOCKS[id]) return '';
      const name = escapeHTML(BLOCKS[id].name);
      return `<span class="pc-item-icon ${sizeClass || ''}" title="${name}" aria-label="${name}" style="background-image:url('${itemIconURL(id)}')"></span>`;
    }
    let uiRoot = null;
    let debugOverlayElement = null;
    let journeyPanelElement = null;
    let diagnosticsVisible = false;
    let lastDebugRefresh = 0;
    let engineErrorCount = 0;
    let lastEngineError = null;
    let lastErrorLogAt = 0;
    let lastFrameMs = 0;
    let hotbarElement = null;
    let inventoryElement = null;
    let statusElement = null;
    let biomeElement = null;
    let messageElement = null;
    let deadOverlayElement = null;
    let crosshairElement = null;
    let touchControls = null;
    let joystick = null;
    let joystickPointer = null;
    let joystickVector = { x: 0, y: 0 };
    let currentMVP = mat4Identity();
    const eventHandlers = [];

    function listen(target, type, handler, opts) {
      target.addEventListener(type, handler, opts);
      eventHandlers.push(() => target.removeEventListener(type, handler, opts));
    }

    // Position the status panel within the visible game viewport, respecting
    // device cutouts and the narrow widths of mobile browser windows.
    function saveHudDragPosition() {
      try {
        if (hudDragPosition) global.localStorage.setItem(HUD_DRAG_STORAGE_KEY, JSON.stringify(hudDragPosition));
        else global.localStorage.removeItem(HUD_DRAG_STORAGE_KEY);
      } catch (_) {}
    }

    // Presets establish a starting point. The panel can then be dragged to
    // any safe point in the game viewport and that exact placement is saved.
    function applyHudPosition(nextPosition, resetCustom = false) {
      const presetChanged = HUD_POSITIONS.includes(nextPosition) && nextPosition !== hudPosition;
      if (HUD_POSITIONS.includes(nextPosition)) hudPosition = nextPosition;
      if (resetCustom || presetChanged) {
        hudDragPosition = null;
        try { global.localStorage.removeItem(HUD_DRAG_STORAGE_KEY); } catch (_) {}
      }
      if (!statusElement) return false;

      if (hudDragPosition && uiRoot) {
        const bounds = uiRoot.getBoundingClientRect();
        const panelWidth = statusElement.offsetWidth || 0;
        const panelHeight = statusElement.offsetHeight || 0;
        const maxLeft = Math.max(8, bounds.width - panelWidth - 8);
        const maxTop = Math.max(8, bounds.height - panelHeight - 92);
        const left = 8 + (maxLeft - 8) * clamp(hudDragPosition.x, 0, 1);
        const top = 8 + (maxTop - 8) * clamp(hudDragPosition.y, 0, 1);
        statusElement.style.setProperty('top', top + 'px', 'important');
        statusElement.style.setProperty('left', left + 'px', 'important');
        statusElement.style.setProperty('right', 'auto', 'important');
        statusElement.style.setProperty('bottom', 'auto', 'important');
        statusElement.style.setProperty('transform', 'none', 'important');
      } else {
        const safeTop = 'max(12px, env(safe-area-inset-top))';
        const safeLeft = 'max(12px, env(safe-area-inset-left))';
        const safeRight = 'max(12px, env(safe-area-inset-right))';
        const safeBottom = 'max(12px, env(safe-area-inset-bottom))';
        const anchors = {
          'top-left': { top:safeTop, right:'auto', bottom:'auto', left:safeLeft, transform:'none' },
          'top-center': { top:safeTop, right:'auto', bottom:'auto', left:'50%', transform:'translateX(-50%)' },
          'top-right': { top:safeTop, right:safeRight, bottom:'auto', left:'auto', transform:'none' },
          'center-left': { top:'50%', right:'auto', bottom:'auto', left:safeLeft, transform:'translateY(-50%)' },
          'center-right': { top:'50%', right:safeRight, bottom:'auto', left:'auto', transform:'translateY(-50%)' },
          'bottom-left': { top:'auto', right:'auto', bottom:safeBottom, left:safeLeft, transform:'none' },
          'bottom-center': { top:'auto', right:'auto', bottom:'78px', left:'50%', transform:'translateX(-50%)' },
          'bottom-right': { top:'auto', right:safeRight, bottom:safeBottom, left:'auto', transform:'none' }
        };
        const anchor = anchors[hudPosition] || anchors['top-right'];
        for (const [property, value] of Object.entries(anchor)) {
          statusElement.style.setProperty(property, value, 'important');
        }
      }
      statusElement.dataset.position = hudPosition;
      if (journeyPanelElement) {
        if (!hudDragPosition && hudPosition === 'top-left') {
          journeyPanelElement.style.setProperty('top', 'max(72px, calc(env(safe-area-inset-top) + 60px))', 'important');
        } else {
          journeyPanelElement.style.removeProperty('top');
        }
      }
      return true;
    }
    // Broad ocean basins are generated from a low-frequency field. The
    // separate archipelago field raises coherent groups of islands inside those
    // basins; it never creates one-block "islands" from height noise.
    function oceanFieldAt(x, z) {
      return valueNoise(x * 0.0032, z * 0.0032, seed ^ 0x6a91);
    }

    function islandStrengthAt(x, z) {
      const basin = oceanFieldAt(x, z);
      // Broad low-frequency masses form connected island groups. A lighter
      // secondary field roughens the coasts without breaking each island apart.
      const archipelago = valueNoise(x * 0.0058, z * 0.0058, seed ^ 0x6a94);
      const islandDetail = valueNoise(x * 0.012, z * 0.012, seed ^ 0x6a95);
      const islandField = archipelago * 0.90 + islandDetail * 0.10;
      const offshoreZone = smooth(clamp((0.395 - basin) / 0.18, 0, 1));
      // A wide ramp prevents small noise peaks becoming narrow, tower-like islands.
      return smooth(clamp((islandField - 0.57) / 0.30, 0, 1)) * offshoreZone;
    }

    function oceanPotentialAt(x, z) {
      // Radial fade is supplied by the coordinator, not a binary spawn-radius cut.
      return oceanFieldAt(x, z) < 0.41 && islandStrengthAt(x, z) < 0.95;
    }

    // Deep ocean starts as a broad shelf, then gradually rises toward islands.
    // The blend is continuous in both the basin and island fields, so no single
    // boolean ocean-column test can create a sheer underwater wall.
    function oceanShelfBlendAt(x, z, knownIslandStrength) {
      const basinBlend = smooth(clamp((0.41 - oceanFieldAt(x, z)) / 0.18, 0, 1));
      const islandStrength = Number.isFinite(knownIslandStrength)
        ? knownIslandStrength
        : islandStrengthAt(x, z);
      const islandShoreFade = 1 - smooth(clamp((islandStrength - 0.03) / 0.98, 0, 1));
      return clamp(basinBlend * islandShoreFade, 0, 1);
    }

    // Reject isolated low columns. A true ocean cell belongs to a broad,
    // connected basin and has several ocean neighbours around its sides.
    function oceanSupportAt(x, z) {
      if (!oceanPotentialAt(x, z)) return false;
      let supportingNeighbors = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          if (oceanPotentialAt(x + dx, z + dz)) supportingNeighbors++;
        }
      }
      return supportingNeighbors >= 3;
    }

    function riverStrengthAt(x, z) {
      // A low-frequency contour makes broad, meandering channels. Width noise
      // changes the banks gradually instead of making narrow vertical cuts.
      const riverField = valueNoise(x * 0.0082, z * 0.0082, seed ^ 0x4ab1);
      const widthNoise = valueNoise(x * 0.018, z * 0.018, seed ^ 0x4ab2);
      const width = 0.062 + widthNoise * 0.032;
      return clamp((width - Math.abs(riverField - 0.5)) / width, 0, 1);
    }

    function lakeStrengthAt(x, z) {
      const basin = valueNoise(x * 0.0052, z * 0.0052, seed ^ 0x6a92);
      const edge = valueNoise(x * 0.021, z * 0.021, seed ^ 0x6a93);
      return clamp((0.245 - basin) / 0.065, 0, 1) * (0.72 + edge * 0.28);
    }

    function rememberTerrainValue(cache, key, value) {
      if (cache.size >= TERRAIN_CACHE_LIMIT) {
        const oldestKey = cache.keys().next().value;
        cache.delete(oldestKey);
      }
      cache.set(key, value);
      return value;
    }

    // Terrain participants submit deterministic proposals for each world column.
    // The coordinator combines overlapping proposals before chunks are written.
    // Land supplies the baseline; islands and ridges shape it; rivers, lakes,
    // mangroves and oceans negotiate how much space they need at a shared sea
    // level so overlapping water bodies never create stepped water walls.
    function rawTerrainPlanAt(x, z) {
      const key = key2(x, z);
      if (rawTerrainPlanCache.has(key)) return rawTerrainPlanCache.get(key);

      const distanceFromSpawn = Math.hypot(x, z);
      const islandStrength = islandStrengthAt(x, z);
      const offshoreFade = smooth(clamp((distanceFromSpawn - 34) / 30, 0, 1));
      const oceanBlend = oceanShelfBlendAt(x, z, islandStrength) * offshoreFade;
      // Smoothly dampen inland relief near ocean shores so high-frequency hills
      // and detail noise do not slice coastal fringes into tiny ocean puddles.
      const shoreDamp = 1 - smooth(clamp((oceanBlend - 0.06) / 0.22, 0, 1));
      const coastalDamp = 1 - (1 - shoreDamp) * (1 - smooth(clamp((islandStrength - 0.15) / 0.45, 0, 1)));

      // LAND PARTICIPANT: continents, hills, local detail and mountain ridges.
      const continent = (valueNoise(x * 0.0085, z * 0.0085, seed) - 0.5) * 15 * (0.25 + 0.75 * coastalDamp);
      const hills = (valueNoise(x * 0.026, z * 0.026, seed ^ 0x51f2) - 0.5) * 13 * coastalDamp;
      const detail = (valueNoise(x * 0.092, z * 0.092, seed ^ 0x61a7) - 0.5) * 3.2 * shoreDamp;
      const ridgeNoise = valueNoise(x * 0.014, z * 0.014, seed ^ 0x33b1);
      const ridge = 1 - Math.abs(ridgeNoise * 2 - 1);
      const mountainLift = smooth(clamp((ridge - 0.58) / 0.36, 0, 1)) * 10 * coastalDamp;
      const baseSurface = Math.floor(15 + continent + hills + detail + mountainLift);

      // ISLAND PARTICIPANT: raises coherent island groups in the land baseline.
      const islandVariation = valueNoise(x * 0.016, z * 0.016, seed ^ 0x6a96);
      const islandLift = Math.round(smooth(islandStrength) * (12 + islandVariation * 7));
      const provisionalSurface = baseSurface + islandLift;
      const temperature = temperatureAt(x, z, provisionalSurface);
      const moisture = valueNoise((x + 173) * 0.0040, (z - 91) * 0.0040, seed ^ 0x7ab3);
      const localClimate = valueNoise(x * 0.012, z * 0.012, seed ^ 0x79c4);

      const hotDry = smooth(clamp((temperature - 0.60) / 0.16, 0, 1)) *
        (1 - smooth(clamp((moisture - 0.24) / 0.16, 0, 1)));
      const duneField = valueNoise(x * 0.011, z * 0.011, seed ^ 0x71d2);
      const duneRidge = 1 - Math.abs(duneField * 2 - 1);
      const dunes = hotDry * (duneRidge - 0.30) * 8.0 * coastalDamp;
      const mesaField = valueNoise(x * 0.0055, z * 0.0055, seed ^ 0x71d3);
      const mesas = hotDry * smooth(clamp((moisture - 0.24) / 0.12, 0, 1)) *
        Math.round((mesaField - 0.5) * 3) * 2.5 * coastalDamp;
      const geothermalRift = valueNoise((x - 412) * 0.0046, (z + 289) * 0.0046, seed ^ 0x8f4e);
      const volcanicMask = smooth(clamp((geothermalRift - 0.62) / 0.14, 0, 1)) *
        smooth(clamp((temperature - 0.40) / 0.14, 0, 1)) * coastalDamp;
      const volcanicRidgeField = valueNoise(x * 0.019, z * 0.019, seed ^ 0x8f51);
      const volcanicRidge = 1 - Math.abs(volcanicRidgeField * 2 - 1);
      const volcanicRelief = volcanicMask * (4.5 + Math.max(0, volcanicRidge - 0.25) * 12);
      const alpineMask = smooth(clamp((provisionalSurface - 22) / 13, 0, 1)) *
        (1 - smooth(clamp((temperature - 0.48) / 0.20, 0, 1)));
      const alpineField = valueNoise(x * 0.021, z * 0.021, seed ^ 0x71d4);
      const alpineRidge = 1 - Math.abs(alpineField * 2 - 1);
      const alpineRelief = alpineMask * Math.max(0, alpineRidge - 0.30) * 8 * coastalDamp;
      const tropicalMask = smooth(clamp((temperature - 0.58) / 0.18, 0, 1)) *
        smooth(clamp((moisture - 0.62) / 0.20, 0, 1));
      const tropicalHills = tropicalMask *
        (valueNoise(x * 0.012, z * 0.012, seed ^ 0x71d5) - 0.5) * 7 * coastalDamp;
      const wetlandMask = smooth(clamp((moisture - 0.74) / 0.18, 0, 1)) *
        (1 - smooth(clamp((temperature - 0.74) / 0.16, 0, 1)));
      const wetlandRelief = -wetlandMask * Math.max(0, provisionalSurface - 17) * 0.24;
      const matchingModBiomes = activeModBiomes.filter(biome =>
        temperature >= biome.temperatureRange[0] && temperature <= biome.temperatureRange[1] &&
        moisture >= biome.moistureRange[0] && moisture <= biome.moistureRange[1] &&
        provisionalSurface >= biome.minY && provisionalSurface <= biome.maxY
      );
      matchingModBiomes.sort((a,b)=>b.priority-a.priority || a.id.localeCompare(b.id));
      const customBiome = distanceFromSpawn > 28 ? (matchingModBiomes[0] || null) : null;
      const profileOffset = (profile,scale,strength,salt) => {
        if(strength<=0)return 0;
        const n=valueNoise(x*scale,z*scale,seed^salt);
        const ridge=1-Math.abs(n*2-1);
        if(profile==='dunes')return (ridge-0.34)*strength*1.65;
        if(profile==='ridges')return Math.max(0,ridge-0.30)*strength*1.8;
        if(profile==='mesa')return Math.round((n-0.5)*strength/3)*3;
        if(profile==='flat')return (0.5-n)*strength*0.55;
        return (n-0.5)*strength*2;
      };
      const customBiomeRelief = customBiome
        ? profileOffset(customBiome.terrainProfile,customBiome.terrainScale,customBiome.terrainStrength,customBiome.seedSalt)
        : 0;
      let modTerrainRelief=0;
      for(const modifier of activeModTerrainModifiers) {
        if(temperature<modifier.minTemperature||temperature>modifier.maxTemperature||
           moisture<modifier.minMoisture||moisture>modifier.maxMoisture||
           provisionalSurface<modifier.minY||provisionalSurface>modifier.maxY)continue;
        modTerrainRelief+=profileOffset(modifier.profile,modifier.scale,modifier.strength,modifier.seedSalt);
      }
      const landSurface = provisionalSurface + Math.round(
        dunes + mesas + volcanicRelief + alpineRelief + tropicalHills + wetlandRelief +
        customBiomeRelief + clamp(modTerrainRelief,-12,12)
      );
      const drySurface = Math.max(SEA_LEVEL + 1, landSurface);
      const proposals = [];

      function propose(participant, biome, targetHeight, influence, waterLevel, priority) {
        const strength = clamp(influence, 0, 1);
        if (strength > 0.005) proposals.push({
          participant, biome, targetHeight, influence:strength, waterLevel, priority
        });
      }

      // OCEAN: connected ocean shelves grade smoothly down from coastal land
      // without raising dry coastal rims that block river mouths or lakes.
      const oceanWaterBlend = smooth(clamp((oceanBlend - 0.34) / 0.66, 0, 1));
      if (oceanWaterBlend > 0.005) {
        const depthNoise = valueNoise(x * 0.012, z * 0.012, seed ^ 0x6a97);
        const deepBed = Math.max(WORLD_MIN_Y + 10, -18 - Math.floor(depthNoise * 18));
        const shelfBlend = smooth(clamp((oceanBlend - 0.34) / 0.34, 0, 1));
        const oceanBed = 8 + (deepBed - 8) * shelfBlend;
        propose('ocean', 'ocean', oceanBed, clamp(oceanWaterBlend * 1.6, 0, 1), WATER_BIOME_LEVELS.ocean, 4);
      }

      // Suppress freshwater proposals only once inside deeper ocean cores so
      // rivers and coastal lakes meet the ocean seamlessly without dry dams.
      const oceanCoreSuppression = 1 - smooth(clamp((oceanWaterBlend - 0.28) / 0.30, 0, 1));

      // RIVER: proposes a meandering channel synced to the shared sea level.
      const riverStrength = riverStrengthAt(x, z);
      const riverDistanceFade = smooth(clamp((distanceFromSpawn - 30) / 20, 0, 1));
      const riverAridFade = 1 - smooth(clamp((temperature - 0.62) / 0.10, 0, 1)) * (1 - smooth(clamp((moisture - 0.24) / 0.12, 0, 1)));
      const riverClimateFade =
        (1 - smooth(clamp((temperature - 0.74) / 0.12, 0, 1))) *
        smooth(clamp((moisture - 0.16) / 0.14, 0, 1)) *
        riverAridFade * (1 - volcanicMask);
      const riverBlend = smooth(clamp((riverStrength - 0.10) / 0.72, 0, 1)) *
        riverDistanceFade * riverClimateFade * oceanCoreSuppression;
      if (riverBlend > 0.005) {
        const riverBed = 8 + Math.floor(valueNoise(x * 0.031, z * 0.031, seed ^ 0x4ab3) * 3);
        propose('river', 'river', riverBed, riverBlend, WATER_BIOME_LEVELS.river, 3);
      }

      // LAKES: inland basins synced to the shared water surface level.
      // Allowed to negotiate directly with overlapping rivers so mouths merge smoothly.
      const lakeStrength = lakeStrengthAt(x, z);
      const lakeDistanceFade = smooth(clamp((distanceFromSpawn - 27) / 18, 0, 1));
      const lakeClimateFade =
        (1 - smooth(clamp((temperature - 0.74) / 0.12, 0, 1))) *
        smooth(clamp((moisture - 0.24) / 0.14, 0, 1)) *
        riverAridFade * (1 - volcanicMask) *
        (1 - smooth(clamp((landSurface - 24) / 8, 0, 1)));
      const lakeBlend = smooth(clamp((lakeStrength - 0.12) / 0.72, 0, 1)) *
        lakeDistanceFade * lakeClimateFade * oceanCoreSuppression;
      if (lakeBlend > 0.005) {
        const lakeBed = 7 + Math.floor(valueNoise(x * 0.026, z * 0.026, seed ^ 0x6a98) * 3);
        propose('lake', 'lake', lakeBed, lakeBlend, WATER_BIOME_LEVELS.lake, 2);
      }

      // MANGROVE: shallow warm wetlands synced to the shared water surface level.
      const mangroveDistanceFade = smooth(clamp((distanceFromSpawn - 28) / 18, 0, 1));
      const mangroveBlend =
        smooth(clamp((temperature - 0.64) / 0.12, 0, 1)) *
        smooth(clamp((moisture - 0.46) / 0.12, 0, 1)) *
        (1 - smooth(clamp((landSurface - 20) / 8, 0, 1))) *
        mangroveDistanceFade * oceanCoreSuppression;
      if (mangroveBlend > 0.005) {
        const mangroveBed = 9 + Math.floor(valueNoise(x * 0.024, z * 0.024, seed ^ 0x6a99) * 3);
        propose('mangrove_swamp', 'mangrove_swamp', mangroveBed, mangroveBlend,
          WATER_BIOME_LEVELS.mangrove_swamp, 1);
      }

      // NEGOTIATION: overlapping features share influence. No one feature
      // overwrites a whole column; combined targets create gentler transitions.
      let totalInfluence = 0;
      let weightedTarget = 0;
      for (const proposal of proposals) {
        totalInfluence += proposal.influence;
        weightedTarget += proposal.targetHeight * proposal.influence;
      }
      const agreedInfluence = clamp(totalInfluence, 0, 1);
      const negotiatedTarget = totalInfluence > 0 ? weightedTarget / totalInfluence : drySurface;
      const height = totalInfluence > 0
        ? Math.floor(drySurface + (negotiatedTarget - drySurface) * agreedInfluence)
        : drySurface;

      // Water exists only where a real water participant won a lowland column,
      // and all overlapping water participants sync to the unified water level.
      const waterCandidates = proposals.filter(
        proposal => proposal.biome && proposal.waterLevel !== null && height < proposal.waterLevel - 1
      );
      waterCandidates.sort((a, b) => {
        const aShallowOcean = a.biome === 'ocean' && oceanWaterBlend < 0.26 ? 1 : 0;
        const bShallowOcean = b.biome === 'ocean' && oceanWaterBlend < 0.26 ? 1 : 0;
        if (aShallowOcean !== bShallowOcean) return aShallowOcean - bShallowOcean;
        return b.influence - a.influence || b.priority - a.priority;
      });
      const waterAgreement = waterCandidates[0] || null;
      const syncedWaterLevel = waterCandidates.length
        ? waterCandidates.reduce((maxLevel, c) => Math.max(maxLevel, c.waterLevel), waterAgreement.waterLevel)
        : null;
      const secondaryWater = waterCandidates[1]
        ? { waterLevel: syncedWaterLevel, waterBiome: waterCandidates[1].biome }
        : null;
      const rawPlan = {
        height,
        landSurface,
        islandStrength,
        oceanWaterBlend,
        dominantFeature: proposals.slice().sort((a, b) =>
          b.influence - a.influence || b.priority - a.priority
        )[0]?.participant || 'land',
        waterLevel: syncedWaterLevel,
        waterBiome: waterAgreement ? waterAgreement.biome : null,
        secondaryWater,
        customBiome: customBiome ? customBiome.id : null
      };
      return rememberTerrainValue(rawTerrainPlanCache, key, rawPlan);
    }

    function terrainPlanAt(x, z) {
      const key = key2(x, z);
      if (terrainPlanCache.has(key)) return terrainPlanCache.get(key);

      const rawPlan = rawTerrainPlanAt(x, z);
      let plan = rawPlan;

      // Reject tiny disconnected ocean fringes/pockets along biome borders or
      // diagonal coastal corners so oceans never phase through other biomes.
      if (rawPlan.waterBiome === 'ocean' && rawPlan.oceanWaterBlend < 0.38) {
        let cardinalSupport = 0;
        let ring3Support = 0;
        let windowSupport = 0;
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (dx === 0 && dz === 0) continue;
            if (rawTerrainPlanAt(x + dx, z + dz).waterBiome === 'ocean') {
              windowSupport++;
              if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
                ring3Support++;
                if (dx === 0 || dz === 0) cardinalSupport++;
              }
            }
          }
        }
        if (cardinalSupport <= 1 || ring3Support < 5 || windowSupport < 12) {
          let adjacentFresh = rawPlan.secondaryWater ? rawPlan.secondaryWater.waterBiome : null;
          if (!adjacentFresh) {
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const neighbor = rawTerrainPlanAt(x + dx, z + dz);
              if (neighbor.waterBiome && neighbor.waterBiome !== 'ocean') {
                adjacentFresh = neighbor.waterBiome;
                break;
              }
            }
          }
          plan = adjacentFresh
            ? {
                ...rawPlan,
                waterLevel: SEA_LEVEL,
                waterBiome: adjacentFresh
              }
            : {
                ...rawPlan,
                height: Math.max(SEA_LEVEL, rawPlan.height),
                waterLevel: null,
                waterBiome: null
              };
        }
      }

      return rememberTerrainValue(terrainPlanCache, key, plan);
    }

    function rawHeightAtUncached(x, z) {
      return terrainPlanAt(x, z).height;
    }

    // Temperature is a world climate field, cooled by elevation. These three
    // bands are shared by biome selection and shoreline rules.
    function temperatureAt(x, z, knownElevation) {
      const elevation = Number.isFinite(knownElevation) ? knownElevation : heightAt(x, z);
      const base = valueNoise(x * 0.0040, z * 0.0040, seed ^ 0x2f11);
      const altitudeCooling = clamp(Math.max(0, elevation - 22) * 0.0045, 0, 0.18);
      return clamp(base - altitudeCooling, 0, 1);
    }

    function temperatureBandAt(x, z, knownElevation) {
      const temperature = temperatureAt(x, z, knownElevation);
      return temperature < 0.42 ? 'cold' : temperature > 0.68 ? 'hot' : 'warm';
    }

    // Return the actual water level produced by natural terrain generation.
    // Kept independent of biomeAt() so coast detection cannot recurse.
    function rawHeightAt(x, z) {
      const key = key2(x, z);
      if (rawHeightCache.has(key)) return rawHeightCache.get(key);
      return rememberTerrainValue(rawHeightCache, key, rawHeightAtUncached(x, z));
    }

    function naturalWaterLevelAtUncached(x, z) {
      // Water comes from the same agreement that set this column's elevation.
      return terrainPlanAt(x, z).waterLevel;
    }

    // Beaches only exist beside generated water. The shoreline is flattened to
    // that water's surface level, rather than appearing as a sunken sand strip.
    function naturalWaterLevelAt(x, z) {
      const key = key2(x, z);
      if (waterLevelCache.has(key)) return waterLevelCache.get(key);
      return rememberTerrainValue(waterLevelCache, key, naturalWaterLevelAtUncached(x, z));
    }

    function shorelineWaterLevelAtUncached(x, z, knownElevation) {
      const elevation = rawHeightAt(x, z);
      const ownWaterLevel = naturalWaterLevelAt(x, z);
      if (ownWaterLevel !== null && elevation < ownWaterLevel) return null;

      // A two-block coast band lets an island have an actual sandy shoreline
      // instead of a single pixel-thin ring. Use the nearest water cells so
      // different water levels do not get averaged into a strange shoreline.
      const nearbyWater = [];
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dz === 0) continue;
          const distanceSquared = dx * dx + dz * dz;
          if (distanceSquared > 5) continue;
          const nx = x + dx, nz = z + dz;
          const level = naturalWaterLevelAt(nx, nz);
          if (level === null || rawHeightAt(nx, nz) >= level) continue;
          nearbyWater.push({ level, distanceSquared });
        }
      }
      if (!nearbyWater.length) return null;

      nearbyWater.sort((a, b) => a.distanceSquared - b.distanceSquared || a.level - b.level);
      const nearestDistance = nearbyWater[0].distanceSquared;
      const nearestLevels = nearbyWater
        .filter(entry => entry.distanceSquared === nearestDistance)
        .map(entry => entry.level)
        .sort((a, b) => a - b);
      const shorelineLevel = nearestLevels[Math.floor(nearestLevels.length / 2)];
      if (elevation < shorelineLevel - 3 || elevation > shorelineLevel + 5) return null;
      return shorelineLevel;
    }

    function shorelineWaterLevelAt(x, z, knownElevation) {
      const key = key2(x, z);
      if (shorelineCache.has(key)) return shorelineCache.get(key);
      return rememberTerrainValue(shorelineCache, key, shorelineWaterLevelAtUncached(x, z, knownElevation));
    }

    // Shared surface-height query. Gradual water-edge slopes are already part
    // of raw terrain; the shoreline scan only selects sand/beach materials.
    function heightAt(x, z) {
      return rawHeightAt(x, z);
    }

    // Broad climate fields use deterministic cold, warm and hot temperature bands
    // plus a geothermal rift field so deserts, taigas and volcanic highlands spawn
    // strictly where their climate and elevation requirements align.
    function biomeAtUncached(x, z, knownElevation) {
      const terrainPlan = terrainPlanAt(x, z);
      const elevation = Number.isFinite(knownElevation) ? knownElevation : terrainPlan.height;
      const distanceFromSpawn = Math.hypot(x, z);
      if (distanceFromSpawn < 28) return 'plains';

      const temperature = temperatureAt(x, z, elevation);
      const temperatureBand = temperature < 0.42 ? 'cold' : temperature > 0.64 ? 'hot' : 'warm';
      const moisture = valueNoise((x + 173) * 0.0040, (z - 91) * 0.0040, seed ^ 0x7ab3);
      const climateDetail = valueNoise(x * 0.012, z * 0.012, seed ^ 0x79c4);
      const localMoisture = clamp(moisture + (climateDetail - 0.5) * 0.10, 0, 1);
      const geothermalRift = valueNoise((x - 412) * 0.0046, (z + 289) * 0.0046, seed ^ 0x8f4e);

      // The water biome follows the accepted terrain proposal, so a climate
      // biome cannot independently erase a river or lake channel.
      if (terrainPlan.waterBiome) return terrainPlan.waterBiome;
      if (geothermalRift <= 0.66 && temperatureBand !== 'cold' && shorelineWaterLevelAt(x, z, elevation) !== null) return 'beach';
      if (terrainPlan.customBiome) return terrainPlan.customBiome;

      // Volcanic Highlands: active geothermal rift highlands or scorching dry volcanic ridges.
      if ((geothermalRift > 0.66 && elevation >= 19 && elevation <= 50 && temperature >= 0.44) ||
          (temperature >= 0.72 && moisture < 0.23 && elevation >= 22 && elevation <= 50 && geothermalRift > 0.50)) {
        return 'volcanic';
      }

      if (elevation >= 38) return 'mountains';
      if (elevation > 18 && elevation < 36 && temperature > 0.34 && temperature < 0.66 &&
          localMoisture > 0.76 && climateDetail > 0.58) return 'redwood_forest';
      if (elevation >= 30 && temperature < 0.40 && localMoisture >= 0.42) return 'grove';
      if (temperature < 0.24) return 'snowy';

      // Taiga: strictly cold climate band with moderate-to-high conifer moisture.
      if (temperature >= 0.24 && temperature < 0.42 && localMoisture >= 0.54 && climateDetail > 0.58) return 'old_growth_taiga';
      if (temperature >= 0.24 && temperature < 0.42 && localMoisture >= 0.38) return 'taiga';
      if (temperature < 0.42) return localMoisture < 0.28 ? 'plains' : 'meadow';

      if (temperatureBand === 'warm' && temperature > 0.44 && temperature < 0.64 && localMoisture > 0.73 && climateDetail > 0.55) return 'dark_forest';
      if (elevation > 22 && elevation < 36 && temperature > 0.40 && temperature < 0.68 && localMoisture > 0.37 && localMoisture < 0.67) return 'meadow';
      if (temperatureBand !== 'cold' && temperature > 0.43 && temperature < 0.64 && localMoisture > 0.48 && climateDetail > 0.76) return 'flower_forest';

      // Hot climate spectrum: strictly arid Deserts separated from humid biomes by Savanna/Badlands.
      if (temperatureBand === 'hot' && localMoisture > 0.78) return 'mangrove_swamp';
      if (temperatureBand === 'hot' && moisture > 0.69) return 'jungle';
      if (temperature >= 0.66 && moisture <= 0.28 && localMoisture <= 0.31) return 'desert';
      if (temperatureBand === 'hot' && moisture <= 0.38) return 'badlands';
      if (temperatureBand === 'hot' && moisture <= 0.54) return 'savanna';

      if (localMoisture > 0.76 && temperatureBand === 'warm') return 'swamp';
      if (temperatureBand === 'warm' && temperature > 0.55 && moisture > 0.57) return 'cherry';
      if (temperatureBand === 'warm' && temperature > 0.42 && temperature < 0.61 && moisture > 0.39 && moisture < 0.66) return 'autumn';
      if (temperatureBand === 'warm' && temperature > 0.42 && temperature < 0.61 && moisture > 0.58) return 'birch';
      if (localMoisture > 0.57) return 'forest';
      return 'plains';
    }

    function biomeAt(x, z, knownElevation) {
      const key = key2(x, z);
      if (biomeCache.has(key)) return biomeCache.get(key);
      return rememberTerrainValue(biomeCache, key, biomeAtUncached(x, z, knownElevation));
    }

    function caveBiomeAt(x, z, y = -24) {
      const crystalField = valueNoise((x - 311) * 0.0082, (z + 127) * 0.0082, seed ^ 0x9ca7);
      const magmaField = valueNoise((x + 419) * 0.0075, (z - 251) * 0.0075, seed ^ 0x9cb9);
      if (y < -34 && magmaField > 0.64) return 'magma_caves';
      if (crystalField > 0.64) return 'crystal_caves';
      const moisture = valueNoise((x + 173) * 0.0062, (z - 91) * 0.0062, seed ^ 0x7ab3);
      return moisture > 0.525 ? 'lush_caves' : 'dripstone_caves';
    }

    // The HUD previously displayed the surface biome even inside a cave.
    function biomeAtPlayer(x, y, z) {
      const bx = Math.floor(x), bz = Math.floor(z);
      const surfaceTop = heightAt(bx, bz);
      const feetY = Math.floor(y + 0.08);
      if (feetY < surfaceTop - 5 &&
          getLoadedBlock(bx, feetY, bz) === 0 &&
          getLoadedBlock(bx, feetY + 1, bz) === 0 &&
          isCaveVoxel(bx, feetY, bz, surfaceTop)) {
        return caveBiomeAt(bx, bz, feetY);
      }
      return biomeAt(bx, bz, surfaceTop);
    }

    function isWaterBiome(biome) {
      return biome === 'ocean' || biome === 'river' || biome === 'lake' || biome === 'mangrove_swamp';
    }

    function biomeLabel(biome) {
      return ({
        plains: 'Plains', forest: 'Forest', birch: 'Birch Forest', snowy: 'Snowy Taiga', desert: 'Desert',
        mountains: 'Mountains', taiga: 'Taiga', jungle: 'Jungle', swamp: 'Swamp',
        savanna: 'Savanna', badlands: 'Badlands', ocean: 'Deep Ocean', river: 'River',
        lake: 'Lake', beach: 'Beach', cherry: 'Cherry Grove', autumn: 'Autumn Forest',
        meadow: 'Meadow', flower_forest: 'Flower Forest', dark_forest: 'Dark Forest',
        old_growth_taiga: 'Old Growth Taiga', grove: 'Grove', mangrove_swamp: 'Mangrove Swamp',
        redwood_forest: 'Redwood Forest', volcanic: 'Volcanic Highlands',
        lush_caves: 'Lush Caves', dripstone_caves: 'Dripstone Caves',
        crystal_caves: 'Crystal Caverns', magma_caves: 'Magma Caverns'
      })[biome] || activeModBiomes.find(item=>item.id===biome)?.name || (voidWorld ? 'Void Arena' : 'Plains');
    }

    // Deterministic coarse-grid pool candidates keep lava basins aligned
    // across chunk boundaries without storing a separate world feature map.
    function findNaturalPool(x, z, grid, salt, chance, radiusMin, radiusMax, minY = null, maxY = null) {
      const cellX = floorDiv(x, grid), cellZ = floorDiv(z, grid);
      let best = null, bestDistance = Infinity;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const gx = cellX + dx, gz = cellZ + dz;
          if (hash2(gx, gz, seed ^ salt) >= chance) continue;
          const centerX = gx * grid + 5 + Math.floor(hash2(gx, gz, seed ^ (salt + 0x101)) * (grid - 10));
          const centerZ = gz * grid + 5 + Math.floor(hash2(gz, gx, seed ^ (salt + 0x203)) * (grid - 10));
          const radius = radiusMin + hash2(gx, gz, seed ^ (salt + 0x307)) * (radiusMax - radiusMin);
          const ddx = x - centerX, ddz = z - centerZ;
          const distanceSq = ddx * ddx + ddz * ddz;
          if (distanceSq > radius * radius || distanceSq >= bestDistance) continue;
          const poolY = Number.isFinite(minY) && Number.isFinite(maxY)
            ? Math.floor(minY + hash2(gx, gz, seed ^ (salt + 0x409)) * (maxY - minY + 1))
            : heightAt(centerX, centerZ) - 1;
          best = { x: centerX, z: centerZ, y: poolY, radius, distanceSq };
          bestDistance = distanceSq;
        }
      }
      return best;
    }

    function isCaveVoxel(x, y, z, surfaceTop) {
      if (y < WORLD_MIN_Y + 4 || y > surfaceTop - 5) return false;
      if (x * x + z * z < 12 * 12 && y > surfaceTop - 10) return false;

      // 1. Domain-warped spaghetti tunnels: two intersecting zero-centered ridges
      // tuned to valueNoise3's ~0.065 std so winding tunnels snake cleanly.
      const warp = (valueNoise3(x * 0.036, y * 0.042, z * 0.036, seed ^ 0x51c2) - 0.5) * 6.5;
      const ridgeA = Math.abs(valueNoise3((x + warp) * 0.032, (y - warp * 0.35) * 0.044, (z - warp) * 0.032, seed ^ 0x73a9) - 0.5);
      const ridgeB = Math.abs(valueNoise3((x - warp * 0.7) * 0.034, (y + warp * 0.45) * 0.046, (z + warp * 0.8) * 0.034, seed ^ 0x91e3) - 0.5);
      if (ridgeA < 0.020 && ridgeB < 0.021) return true;

      // 2. Vaulted cheese caverns below y <= 10 with preserved rock support pillars.
      if (y <= 10) {
        const chamberField = valueNoise3(x * 0.022, y * 0.029, z * 0.022, seed ^ 0x2a71);
        const pillarField = valueNoise3(x * 0.075, y * 0.018, z * 0.075, seed ^ 0x6b2f);
        if (chamberField > 0.605 && pillarField < 0.578) return true;
      }

      // 3. Steep vertical ravine/fissure veins linking upper and lower cave strata.
      if (y >= -52 && y <= surfaceTop - 7) {
        const fissureBand = valueNoise((x + warp) * 0.011, (z - warp) * 0.011, seed ^ 0x3e4d);
        if (fissureBand > 0.57) {
          const fissureLine = Math.abs(valueNoise3(x * 0.028, y * 0.008, z * 0.028, seed ^ 0x8d41) - 0.5);
          if (fissureLine < 0.011) return true;
        }
      }
      return false;
    }

    function isCaveEntrance(x, y, z, surfaceTop) {
      if (x * x + z * z < 16 * 16) return false;
      const cellX = floorDiv(x, 32);
      const cellZ = floorDiv(z, 32);
      const roll = hash2(cellX, cellZ, seed ^ 0x4c31);
      if (roll < 0.76) return false;

      const centerX = cellX * 32 + 6 + Math.floor(hash2(cellX, cellZ, seed ^ 0x1337) * 20);
      const centerZ = cellZ * 32 + 6 + Math.floor(hash2(cellZ, cellX, seed ^ 0x1b73) * 20);
      const depth = surfaceTop - y;
      if (depth < 0 || depth > 26) return false;
      if (terrainPlanAt(centerX, centerZ).waterLevel !== null) return false;

      // Spiraling walkable cave mouth linking surface hillsides to underground tunnels.
      const bendX = Math.sin(depth * 0.24) * 2.2;
      const bendZ = Math.cos(depth * 0.21) * 2.0;
      const dx = x - (centerX + bendX);
      const dz = z - (centerZ + bendZ);
      const radiusSquared = depth < 3 ? 5.2 : depth < 10 ? 3.8 : 2.7;
      return dx * dx + dz * dz <= radiusSquared;
    }

    // O(1) cross-chunk seamless 3D lattice mineral vein generator.
    // Two staggered 6x6x6 cells pack connected 3-8 block mineral seams per deposit.
    function pickOreAt(x, y, z, surfaceTop, biome, caveStyle) {
      const depth = surfaceTop - y;
      const deep = y < -8;
      if (depth <= 3) return deep ? 74 : 3;

      for (let layer = 0; layer < 2; layer++) {
        const ox = layer === 0 ? x : x + 3;
        const oy = layer === 0 ? y : y + 3;
        const oz = layer === 0 ? z : z + 3;
        const gx = floorDiv(ox, 6), gy = floorDiv(oy, 6), gz = floorDiv(oz, 6);
        const layerSalt = layer === 0 ? 0x119a : 0x52c7;
        const spawnRoll = hash3(gx, gy, gz, seed ^ layerSalt);
        if (spawnRoll < 0.56) continue;

        const cx = gx * 6 + 1.6 + hash3(gx, gy, gz, seed ^ (layerSalt + 17)) * 2.8;
        const cy = gy * 6 + 1.6 + hash3(gy, gz, gx, seed ^ (layerSalt + 31)) * 2.8;
        const cz = gz * 6 + 1.6 + hash3(gz, gx, gy, seed ^ (layerSalt + 53)) * 2.8;

        // Weighted mineral selection by cell elevation, surface biome & cave biome.
        const mountainBoost = (biome === 'mountains' || biome === 'volcanic') ? 1.4 : 1.0;
        const goldSurfaceBoost = (biome === 'badlands' || biome === 'volcanic') && cy <= 34;

        const wVoid = (cy <= -66) ? (caveStyle === 'magma_caves' || caveStyle === 'crystal_caves' ? 5 : 2) : 0;
        const wCrystal = (cy <= -18) ? (caveStyle === 'crystal_caves' ? 12 : 3) : 0;
        const wMythril = (cy <= -36) ? (biome === 'mountains' ? 7 : 4) : 0;
        const wDiamond = (cy <= -24) ? (cy < -54 ? 9 : 4) : 0;
        const wGold = (cy <= 14 || goldSurfaceBoost) ? (caveStyle === 'magma_caves' || goldSurfaceBoost ? 14 : 7) : 0;
        const wCopper = (cy >= -32 && cy <= 44) ? (caveStyle === 'dripstone_caves' ? 24 : 12) : 0;
        const wIron = (cy >= -72 && cy <= 48) ? Math.round(18 * mountainBoost) : 0;
        const wCoal = (cy >= -26 && cy <= 58 && depth > 4) ? 20 : 0;
        const totalW = wVoid + wCrystal + wMythril + wDiamond + wGold + wCopper + wIron + wCoal;
        if (totalW <= 0) continue;

        let pick = hash3(gx, gy, gz, seed ^ (layerSalt + 97)) * totalW;
        let oreId = 0;
        let maxR = 1.38;
        if ((pick -= wVoid) < 0) { oreId = 86; maxR = 1.15; }
        else if ((pick -= wCrystal) < 0) { oreId = 85; maxR = 1.28; }
        else if ((pick -= wMythril) < 0) { oreId = 84; maxR = 1.25; }
        else if ((pick -= wDiamond) < 0) { oreId = deep ? 82 : 15; maxR = 1.25; }
        else if ((pick -= wGold) < 0) { oreId = deep ? 81 : 14; maxR = 1.32; }
        else if ((pick -= wCopper) < 0) { oreId = deep ? 83 : 16; maxR = 1.48; }
        else if ((pick -= wIron) < 0) { oreId = deep ? 80 : 13; maxR = 1.45; }
        else { oreId = deep ? 79 : 8; maxR = 1.58; }

        // Tilt vein into an organic diagonal streak around cell center.
        const ax = hash3(gx, gy, gz, seed ^ (layerSalt + 131)) - 0.5;
        const ay = hash3(gy, gz, gx, seed ^ (layerSalt + 149)) - 0.5;
        const az = hash3(gz, gx, gy, seed ^ (layerSalt + 173)) - 0.5;
        const len = Math.hypot(ax, ay, az) || 1;
        const dx = ox - cx, dy = oy - cy, dz = oz - cz;
        const proj = (dx * ax + dy * ay + dz * az) / len;
        const perpSq = (dx * dx + dy * dy + dz * dz) - proj * proj;
        const distMetric = perpSq / (0.82 * 0.82) + (proj * proj) / (maxR * maxR);
        const jitter = (hash3(x, y, z, seed ^ (layerSalt + 211)) - 0.5) * 0.24;
        if (distMetric + jitter <= 1.0) return oreId;
      }
      return deep ? 74 : 3;
    }

    function chunkIndex(x, y, z) {
      // Chunk storage is zero-based internally; world coordinates remain -100..60.
      return ((y - WORLD_MIN_Y) * CHUNK_SIZE + z) * CHUNK_SIZE + x;
    }

    function makeChunk(cx, cz) {
      const chunk = {
        cx, cz,
        blocks: new Uint8Array(CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE),
        buffer: null,
        vertexCount: 0,
        waterBuffer: null,
        waterVertexCount: 0,
        waterSimulationSeeded: false,
        waterColorOffset: 0,
        waterUvOffset: 0,
        needsMesh: true,
        meshBuild: null,
        generationComplete: !!voidWorld,
        generationFailed: false,
        lastUsed: frameCounter
      };
      if (voidWorld) {
        for (const [editKey, id] of edits) {
          const p = editKey.split(',').map(Number);
          if (floorDiv(p[0], CHUNK_SIZE) === cx && floorDiv(p[2], CHUNK_SIZE) === cz && p[1] >= WORLD_MIN_Y && p[1] <= WORLD_MAX_Y) {
            chunk.blocks[chunkIndex(mod(p[0], CHUNK_SIZE), p[1], mod(p[2], CHUNK_SIZE))] = id;
          }
        }
      }
      return chunk;
    }

    // Chunk terrain is generated in resumable column/row slices. This keeps
    // expensive noise, caves and structure placement from blocking a render frame.
    function* generateChunkContent(chunk) {
      const cx = chunk.cx;
      const cz = chunk.cz;
      const baseX = cx * CHUNK_SIZE;
      const baseZ = cz * CHUNK_SIZE;

      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const x = baseX + lx;
          const z = baseZ + lz;
          const terrainPlan = terrainPlanAt(x, z);
          const naturalTop = terrainPlan.height;
          const biome = biomeAt(x, z, naturalTop);
          const customBiomeDef = terrainPlan.customBiome
            ? activeModBiomes.find(item=>item.id===terrainPlan.customBiome) || null
            : null;
          const top = naturalTop;
          const riverStrength = riverStrengthAt(x, z);
          const beach = biome === 'beach';
          const waterSurfaceY = Number.isFinite(terrainPlan.waterLevel) ? terrainPlan.waterLevel : null;
          const isShore = biome === 'beach';
          for (let y = WORLD_MIN_Y; y <= top; y++) {
            let id;
            if (y === WORLD_MIN_Y || (y < WORLD_MIN_Y + 3 && hash3(x, y, z, seed ^ 0x7bed) > 0.48)) id = 7;
            else if (y >= top - 26 && waterSurfaceY === null && isCaveEntrance(x, y, z, top)) continue;
            else if (y === top) {
              if (customBiomeDef) id = customBiomeDef.topBlock;
              else if (biome === 'volcanic') {
                const vPatch = valueNoise(x * 0.14, z * 0.14, seed ^ 0x8f62);
                const vHot = hash2(x, z, seed ^ 0x8f63);
                id = (vPatch > 0.67 || top >= 32) ? 196 : (vPatch < 0.24 && vHot > 0.74) ? 198 : (vPatch < 0.32 ? 74 : 197);
              }
              else if (biome === 'snowy' || biome === 'grove' || (biome === 'mountains' && top > 38) || ((biome === 'taiga' || biome === 'old_growth_taiga') && top > 36)) id = 28;
              else if (biome === 'old_growth_taiga') {
                const tPatch = valueNoise(x * 0.16, z * 0.16, seed ^ 0x4d12);
                id = tPatch > 0.68 ? 2 : tPatch < 0.20 ? 32 : 1;
              }
              else if (biome === 'taiga') {
                const tPatch = valueNoise(x * 0.18, z * 0.18, seed ^ 0x4d13);
                id = tPatch > 0.76 ? 2 : 1;
              }
              else if (biome === 'mountains') id = 3;
              else if (biome === 'badlands') id = 29;
              else if (biome === 'swamp' && hash2(x, z, seed ^ 0x77a1) > 0.62) id = 67;
              else if (isWaterBiome(biome) || isShore || biome === 'desert') id = 6;
              else id = 1;
            } else if (y >= top - 4) {
              if (customBiomeDef) id = customBiomeDef.fillerBlock;
              else if (biome === 'volcanic') {
                const vSub = hash3(x, y, z, seed ^ 0x8f64);
                id = y >= top - 1 ? (vSub > 0.55 ? 197 : 196) : (vSub > 0.50 ? 196 : 74);
              }
              else if (biome === 'badlands') id = 29;
              else if (isWaterBiome(biome) || isShore || biome === 'desert') id = 6;
              else if (biome === 'swamp') id = 67;
              else if (riverStrength > 0.45 && y === top - 1) id = 68;
              else id = 2;
            } else {
              if (isCaveVoxel(x, y, z, top)) continue;
              if ((biome === 'desert' || biome === 'badlands') && y >= top - 9) id = 29;
              else if (biome === 'volcanic' && y >= top - 11) id = hash3(x, y, z, seed ^ 0x8f65) > 0.42 ? 196 : 74;
              else id = pickOreAt(x, y, z, top, biome, caveBiomeAt(x, z, y));
            }
            chunk.blocks[chunkIndex(lx, y, lz)] = id;
          }

          // Cave biomes decorate contiguous real cave floor and ceiling surfaces.
          const minCaveY = WORLD_MIN_Y + 4;
          const maxCaveY = Math.min(top - 4, WORLD_MAX_Y - 2);
          for (let sampleY = minCaveY; sampleY <= maxCaveY; sampleY++) {
            const sampleIndex = chunkIndex(lx, sampleY, lz);
            if (chunk.blocks[sampleIndex] !== 0) continue;
            const aboveId = chunk.blocks[chunkIndex(lx, sampleY + 1, lz)];
            const belowId = chunk.blocks[chunkIndex(lx, sampleY - 1, lz)];
            const ceilingSolid = !!(BLOCKS[aboveId] && BLOCKS[aboveId].solid);
            const floorSolid = !!(BLOCKS[belowId] && BLOCKS[belowId].solid);
            if (!ceilingSolid && !floorSolid) continue;
            if (!isCaveVoxel(x, sampleY, z, top)) continue;

            const caveStyle = caveBiomeAt(x, z, sampleY);
            const roll = hash3(x, sampleY, z, seed ^ 0xcca2);

            if (caveStyle === 'lush_caves') {
              if (floorSolid) {
                if (roll < 0.14) chunk.blocks[chunkIndex(lx, sampleY - 1, lz)] = 67;
                else if (roll < 0.78) {
                  chunk.blocks[chunkIndex(lx, sampleY - 1, lz)] = 123;
                  if (!ceilingSolid && roll > 0.62) chunk.blocks[sampleIndex] = 136;
                  else if (!ceilingSolid && roll > 0.50) chunk.blocks[sampleIndex] = 137;
                }
              }
              if (ceilingSolid) {
                if (roll > 0.48) chunk.blocks[chunkIndex(lx, sampleY + 1, lz)] = 123;
                if (!floorSolid && roll > 0.86) {
                  const vineLen = 1 + Math.floor(hash3(x, sampleY, z, seed ^ 0xcca3) * 3);
                  for (let n = 0; n < vineLen; n++) {
                    const vy = sampleY - n;
                    if (vy <= WORLD_MIN_Y + 2) break;
                    const vi = chunkIndex(lx, vy, lz);
                    if (chunk.blocks[vi] !== 0) break;
                    chunk.blocks[vi] = 124;
                    trackLocalLight(x, vy, z, 124);
                  }
                }
              }
            } else if (caveStyle === 'dripstone_caves') {
              if (floorSolid && roll > 0.40) chunk.blocks[chunkIndex(lx, sampleY - 1, lz)] = 125;
              if (ceilingSolid && roll > 0.40) chunk.blocks[chunkIndex(lx, sampleY + 1, lz)] = 125;
              if (ceilingSolid && roll > 0.85) {
                const length = 1 + Math.floor(hash3(x, sampleY, z, seed ^ 0xcca6) * 4);
                for (let n = 0; n < length; n++) {
                  const py = sampleY - n;
                  if (py <= WORLD_MIN_Y + 2) break;
                  const pi = chunkIndex(lx, py, lz);
                  if (chunk.blocks[pi] !== 0 || !isCaveVoxel(x, py, z, top)) break;
                  chunk.blocks[pi] = 126;
                }
              } else if (floorSolid && roll < 0.13) {
                const length = 1 + Math.floor(hash3(x, sampleY, z, seed ^ 0xcca7) * 3);
                for (let n = 0; n < length; n++) {
                  const py = sampleY + n;
                  if (py >= top - 3) break;
                  const pi = chunkIndex(lx, py, lz);
                  if (chunk.blocks[pi] !== 0 || !isCaveVoxel(x, py, z, top)) break;
                  chunk.blocks[pi] = 126;
                }
              }
            } else if (caveStyle === 'crystal_caves') {
              if (floorSolid) {
                chunk.blocks[chunkIndex(lx, sampleY - 1, lz)] = roll > 0.72 ? 76 : 74;
                if (roll > 0.968) chunk.blocks[sampleIndex] = roll > 0.99 ? 86 : 85;
              }
              if (ceilingSolid && roll > 0.35) {
                chunk.blocks[chunkIndex(lx, sampleY + 1, lz)] = roll > 0.82 ? 76 : 74;
              }
            } else if (caveStyle === 'magma_caves') {
              if (floorSolid) {
                chunk.blocks[chunkIndex(lx, sampleY - 1, lz)] = 74;
                if (roll > 0.89 && sampleY < -28) {
                  chunk.blocks[chunkIndex(lx, sampleY - 1, lz)] = 144;
                  trackLocalLight(x, sampleY - 1, z, 144);
                } else if (roll < 0.04) {
                  chunk.blocks[chunkIndex(lx, sampleY - 1, lz)] = 81;
                }
              }
            }
          }

          // Underground lava pools form shallow, irregular basins on actual cave
          // floors. Their centres are seed-stable and never cross the deepslate band.
          const undergroundLava = findNaturalPool(x, z, 40, 0x5a71, 0.055, 2.2, 4.1, -70, -18);
          if (undergroundLava && top - undergroundLava.y > 8) {
            for (let lavaY = undergroundLava.y + 4; lavaY >= undergroundLava.y - 4; lavaY--) {
              if (lavaY <= WORLD_MIN_Y + 2 || lavaY >= top - 4) continue;
              const lavaIndex = chunkIndex(lx, lavaY, lz);
              const floorId = chunk.blocks[chunkIndex(lx, lavaY - 1, lz)];
              if (chunk.blocks[lavaIndex] !== 0 || !isCaveVoxel(x, lavaY, z, top) ||
                  !BLOCKS[floorId] || !BLOCKS[floorId].solid) continue;
              chunk.blocks[lavaIndex] = 144;
              trackLocalLight(x, lavaY, z, 144);
              break;
            }
          }

          // Large water sub-biomes have their own water levels and consistently
          // cover connected columns; beaches remain a dry transition zone.
          const inWaterway = isWaterBiome(biome) && terrainPlan.waterBiome === biome &&
            waterSurfaceY !== null && (biome !== 'ocean' || x * x + z * z > 28 * 28);
          if (inWaterway && top < waterSurfaceY - 1) {
            for (let waterY = top + 1; waterY < waterSurfaceY; waterY++) {
              chunk.blocks[chunkIndex(lx, waterY, lz)] = 64;
            }
            const inOcean = biome === 'ocean';
            if (inOcean && top <= 9) {
              const reef = hash2(x, z, seed ^ 0x0cea);
              if (reef > 0.91) {
                chunk.blocks[chunkIndex(lx, top + 1, lz)] = 88 + Math.floor(hash2(x, z, seed ^ 0x0ceb) * 4);
              } else if (reef > 0.77) {
                const waterDepth = waterSurfaceY - top - 1;
                if (reef > 0.85 && waterDepth >= 3) {
                  // Kelp grows upward from the seabed as connected underwater segments.
                  const kelpHeight = Math.min(2 + Math.floor(hash2(x, z, seed ^ 0x0cec) * 4), Math.max(1, waterDepth - 1));
                  for (let segment = 0; segment < kelpHeight; segment++) {
                    const kelpY = top + 1 + segment;
                    const kelpIndex = chunkIndex(lx, kelpY, lz);
                    if (isWaterBlock(chunk.blocks[kelpIndex])) chunk.blocks[kelpIndex] = 95;
                  }
                } else {
                  chunk.blocks[chunkIndex(lx, top + 1, lz)] = 94;
                }
              }
              if (reef > 0.985 && top + 1 <= WORLD_MAX_Y) chunk.blocks[chunkIndex(lx, top + 1, lz)] = 92;
            }
          }

          // Volcanic calderas & lava springs carve molten basins into volcanic
          // highlands (with magma/obsidian rims) and rare springs in rocky zones.
          const volcanicCaldera = biome === 'volcanic' ? findNaturalPool(x, z, 28, 0x9e11, 0.34, 2.3, 4.5) : null;
          const surfaceLava = volcanicCaldera || findNaturalPool(x, z, 64, 0x5b82, 0.035, 2.4, 3.8);
          const volcanicSurfaceBiome = biome === 'volcanic' || biome === 'badlands' || biome === 'mountains' || biome === 'desert';
          if (surfaceLava && volcanicSurfaceBiome && top > 12 && !inWaterway &&
              !isWaterBiome(biome) && top >= surfaceLava.y && top - surfaceLava.y <= 4) {
            const distSq = (x - surfaceLava.x) ** 2 + (z - surfaceLava.z) ** 2;
            if (biome === 'volcanic' && distSq > (surfaceLava.radius - 0.85) ** 2) {
              chunk.blocks[chunkIndex(lx, top, lz)] = hash2(x, z, seed ^ 0x9e13) > 0.42 ? 198 : 199;
            } else {
              for (let clearY = surfaceLava.y; clearY <= top; clearY++) {
                chunk.blocks[chunkIndex(lx, clearY, lz)] = 0;
              }
              if (surfaceLava.y - 1 > WORLD_MIN_Y + 2) {
                chunk.blocks[chunkIndex(lx, surfaceLava.y - 1, lz)] = biome === 'volcanic' ? 198 : 74;
              }
              chunk.blocks[chunkIndex(lx, surfaceLava.y, lz)] = 144;
              trackLocalLight(x, surfaceLava.y, z, 144);
            }
          }
          yield;
        }
      }

      // Clouds are rendered as smooth, high-altitude 3D cumulus forms by
      // renderer-webgpu.js. Do not store block-shaped cloud voxels in chunks.


      // Biome-aware trees use stable world-coordinate rolls and species-specific
      // silhouettes. The wider halo keeps crowns and branches seamless at chunks.
      for (let z = baseZ - 5; z < baseZ + CHUNK_SIZE + 5; z++) {
        for (let x = baseX - 5; x < baseX + CHUNK_SIZE + 5; x++) {
          const top = heightAt(x,z), biome = biomeAt(x,z,top);
          if (biome === 'desert' || biome === 'badlands' || biome === 'mountains' ||
              biome === 'meadow' || isWaterBiome(biome) || biome === 'beach' ||
              (x*x+z*z < 11*11)) continue;
          const treeChance = biome === 'redwood_forest' ? .92 : biome === 'jungle' ? .958 : biome === 'dark_forest' ? .945 :
            biome === 'old_growth_taiga' ? .965 : biome === 'flower_forest' ? .974 :
            biome === 'grove' ? .984 : biome === 'cherry' ? .968 :
            biome === 'autumn' ? .972 : biome === 'forest' ? .978 :
            biome === 'birch' ? .980 : (biome === 'snowy' || biome === 'taiga') ? .984 :
            biome === 'swamp' ? .986 : biome === 'savanna' ? .991 : .996;
          if (hash2(x,z,seed ^ 0x7f31) < treeChance || top <= 10 || top > 27) continue;

          const variant = Math.floor(hash2(x,z,seed ^ 0x5ca7)*3);
          const conifer = biome === 'snowy' || biome === 'taiga' ||
            biome === 'old_growth_taiga' || biome === 'grove';
          const trunkId = biome === 'cherry' ? 127 : biome === 'birch' ? 65 : 4;
          const leafId = biome === 'redwood_forest' ? 33 : biome === 'savanna' ? 150 : biome === 'cherry' ? 128 : biome === 'autumn' ? 130 :
            conifer ? 33 : biome === 'birch' ? 66 : 5;
          const h = hash2(x,z,seed ^ 0x23a1);
          const trunkHeight = biome === 'redwood_forest' ? 12+Math.floor(h*7) : biome === 'jungle' ? 8+Math.floor(h*4) :
            conifer ? 7+Math.floor(h*4) : biome === 'cherry' ? 5+Math.floor(h*3) :
            biome === 'birch' ? 6+Math.floor(h*3) : biome === 'savanna' ? 4+Math.floor(h*3) :
            4+Math.floor(h*3);
          for (let y=top+1;y<=top+trunkHeight;y++) putLocalGenerated(chunk,x,y,z,trunkId);
          if(biome==='redwood_forest') {
            for(const [rx,rz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
              putLocalGenerated(chunk,x+rx,top+1,z+rz,trunkId);
              putLocalGenerated(chunk,x+rx*2,top+1,z+rz*2,trunkId);
            }
          }
          const crownY=top+trunkHeight;
          const leafLayer=(cx,cy,cz,rx,rz,sparse=.16)=>{
            for(let dz=-rz;dz<=rz;dz++) for(let dx=-rx;dx<=rx;dx++){
              const edge=(dx*dx)/(rx*rx+.25)+(dz*dz)/(rz*rz+.25);
              if(edge>1.18 || (edge>.72 && hash2(cx+dx,cz+dz,seed ^ (0x4c19+cy*17))<sparse)) continue;
              putLocalGenerated(chunk,cx+dx,cy,cz+dz,leafId);
            }
          };
          const branch=(dx,dz,branchY,length)=>{
            for(let n=1;n<=length;n++){
              putLocalGenerated(chunk,x+Math.sign(dx)*n,branchY+(n>1?1:0),z+Math.sign(dz)*n,trunkId);
            }
          };

          if(biome==='redwood_forest'){
            leafLayer(x,crownY+2,z,2,2,.07);
            leafLayer(x,crownY+1,z,3,3,.08);
            leafLayer(x,crownY,z,4,4,.10);
            leafLayer(x,crownY-1,z,4,4,.12);
            leafLayer(x,crownY-2,z,3,3,.16);
          }else if(conifer){
            const profile=variant===1
              ? [[2,0],[1,1],[0,1],[-1,2],[-2,2],[-3,2],[-4,3],[-5,2],[-6,1]]
              : [[2,0],[1,1],[0,1],[-1,2],[-2,2],[-3,3],[-4,2],[-5,1]];
            for(const [dy,r] of profile) leafLayer(x,crownY+dy,z,r,r,.12);
          }else if(biome==='cherry'){
            for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
              if(hash2(x+dx,z+dz,seed ^ 0x5ca8)>.38) branch(dx,dz,crownY-2,variant===1?3:2);
            }
            leafLayer(x,crownY+1,z,variant===1?2:1,variant===1?2:1,.10);
            leafLayer(x,crownY,z,3,variant===0?2:3,.12);
            leafLayer(x,crownY-1,z,3,variant===0?2:3,.16);
            leafLayer(x,crownY-2,z,2,2,.22);
            for(const [dx,dz] of [[2,0],[-2,0],[0,2],[0,-2]]){
              if(hash2(x+dx,z+dz,seed ^ 0x5ca9)>.45) leafLayer(x+dx,crownY-1,z+dz,2,2,.18);
            }
          }else if(biome==='jungle'){
            for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) branch(dx,dz,crownY-2,2);
            leafLayer(x,crownY+1,z,2,2,.10); leafLayer(x,crownY,z,3,3,.12);
            leafLayer(x,crownY-1,z,3,3,.16); leafLayer(x,crownY-2,z,2,2,.22);
          }else if(biome==='birch'){
            leafLayer(x,crownY+2,z,1,1,.08); leafLayer(x,crownY+1,z,2,2,.12);
            leafLayer(x,crownY,z,2,2,.16); leafLayer(x,crownY-1,z,1,2,.22);
          }else if(biome==='savanna'){
            const dx=variant===0?1:variant===1?-1:0, dz=variant===2?1:0;
            branch(dx||1,dz,crownY-2,3);
            leafLayer(x+dx*2,crownY+1,z+dz*2,2,2,.10);
            leafLayer(x+dx*2,crownY,z+dz*2,3,2,.14);
            leafLayer(x+dx*2,crownY-1,z+dz*2,3,2,.18);
          }else if(variant===0){
            leafLayer(x,crownY+1,z,1,1,.08); leafLayer(x,crownY,z,2,2,.16);
            leafLayer(x,crownY-1,z,2,2,.18); leafLayer(x,crownY-2,z,1,2,.24);
          }else if(variant===1){
            leafLayer(x,crownY+1,z,2,2,.10); leafLayer(x,crownY,z,3,3,.12);
            leafLayer(x,crownY-1,z,3,3,.16); leafLayer(x,crownY-2,z,3,2,.20);
            branch(1,0,crownY-2,1); branch(-1,0,crownY-2,1);
          }else{
            for(const [dx,dz] of [[0,0],[2,0],[-2,0],[0,2],[0,-2]]){
              leafLayer(x+dx,crownY+(dx===0&&dz===0?0:1),z+dz,dx===0&&dz===0?2:1,dx===0&&dz===0?2:1,.12);
            }
            leafLayer(x,crownY-1,z,2,2,.20); branch(1,0,crownY-2,2);
          }
        }
        yield;
      }

      // Sparse cacti give deserts a distinct silhouette. Their positions and heights
      // are deterministic, and the small loop only touches columns near this chunk.
      for (let z = baseZ - 2; z < baseZ + CHUNK_SIZE + 2; z++) {
        for (let x = baseX - 2; x < baseX + CHUNK_SIZE + 2; x++) {
          const cactusBiome = biomeAt(x, z);
          if ((cactusBiome !== 'desert' && cactusBiome !== 'badlands') || hash2(x, z, seed ^ 0x6c41) < 0.994) continue;
          const top = heightAt(x, z);
          if (top <= 11 || top > 25) continue;
          const height = 1 + Math.floor(hash2(x, z, seed ^ 0x6c42) * 3);
          for (let y = top + 1; y <= top + height; y++) putLocalGenerated(chunk, x, y, z, 30);
        }
        yield;
      }

      // Deterministic boulder groups, Taiga mossy boulders, Volcanic basalt columns & obsidian spires.
      for (let z = baseZ - 2; z < baseZ + CHUNK_SIZE + 2; z++) {
        for (let x = baseX - 2; x < baseX + CHUNK_SIZE + 2; x++) {
          const ground = heightAt(x, z);
          const rockBiome = biomeAt(x, z, ground);
          if (rockBiome !== 'mountains' && rockBiome !== 'taiga' && rockBiome !== 'old_growth_taiga' &&
              rockBiome !== 'volcanic' && rockBiome !== 'badlands') continue;
          const featureThreshold = rockBiome === 'volcanic' ? 0.978 : rockBiome === 'old_growth_taiga' ? 0.989 :
            rockBiome === 'taiga' ? 0.992 : rockBiome === 'badlands' ? 0.996 : 0.994;
          if (hash2(x, z, seed ^ 0x6d21) < featureThreshold) continue;
          if (ground < 14 || ground >= 46) continue;
          const volcanic = rockBiome === 'volcanic';
          const badlands = rockBiome === 'badlands';
          const taigaRock = rockBiome === 'taiga' || rockBiome === 'old_growth_taiga';
          if (volcanic) {
            const isObsidianSpire = hash2(x, z, seed ^ 0x6d29) > 0.78;
            if (isObsidianSpire) {
              const spireHeight = 4 + Math.floor(hash2(x, z, seed ^ 0x6d24) * 5);
              for (let sy = 1; sy <= spireHeight; sy++) {
                putLocalGenerated(chunk, x, ground + sy, z, 199);
              }
              for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
                if (hash2(x + dx, z + dz, seed ^ 0x6d2a) > 0.35) {
                  const shoulder = 1 + Math.floor(hash2(x + dx, z + dz, seed ^ 0x6d2b) * 3);
                  for (let sy = 1; sy <= shoulder; sy++) putLocalGenerated(chunk, x + dx, ground + sy, z + dz, sy === 1 ? 198 : 199);
                }
              }
            } else {
              // Columnar Basalt hexagonal-stepped cluster
              const colH = 2 + Math.floor(hash2(x, z, seed ^ 0x6d24) * 5);
              for (let sy = 1; sy <= colH; sy++) putLocalGenerated(chunk, x, ground + sy, z, 196);
              if (hash2(x, z, seed ^ 0x6d25) > 0.96) putLocalGenerated(chunk, x, ground + colH + 1, z, 144);
              for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1]]) {
                const subRoll = hash2(x + dx, z + dz, seed ^ 0x6d2c);
                if (subRoll > 0.42) {
                  const subH = Math.max(1, colH - 1 - Math.floor(subRoll * 2));
                  for (let sy = 1; sy <= subH; sy++) putLocalGenerated(chunk, x + dx, ground + sy, z + dz, 196);
                }
              }
            }
          } else if (badlands) {
            putLocalGenerated(chunk, x, ground + 1, z, 29);
            const hoodooHeight = 3 + Math.floor(hash2(x, z, seed ^ 0x6d26) * 5);
            for (let sy = 2; sy <= hoodooHeight; sy++) {
              putLocalGenerated(chunk, x, ground + sy, z, sy === hoodooHeight ? 10 : 29);
            }
            for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
              if (hash2(x + dx, z + dz, seed ^ 0x6d27) > 0.42) putLocalGenerated(chunk, x + dx, ground + hoodooHeight - 1, z + dz, 29);
            }
          } else if (taigaRock) {
            putLocalGenerated(chunk, x, ground + 1, z, 32);
            if (hash2(x, z, seed ^ 0x6d22) > 0.35) putLocalGenerated(chunk, x + 1, ground + 1, z, 32);
            if (hash2(x, z, seed ^ 0x6d23) > 0.45) putLocalGenerated(chunk, x, ground + 1, z + 1, 32);
            if (hash2(x, z, seed ^ 0x6d2d) > 0.62) putLocalGenerated(chunk, x, ground + 2, z, 32);
          } else {
            putLocalGenerated(chunk, x, ground + 1, z, 10);
            if (hash2(x, z, seed ^ 0x6d22) > 0.48) putLocalGenerated(chunk, x + 1, ground + 1, z, 3);
            if (hash2(x, z, seed ^ 0x6d23) > 0.65) putLocalGenerated(chunk, x, ground + 1, z + 1, 10);
          }
        }
        yield;
      }

      // Buried, irregular stone fragments add old-world texture without making
      // obvious circles, pillars or perfectly repeated ground patterns.
      const ruinGrid = 96;
      const minRuinX = floorDiv(baseX - 5, ruinGrid);
      const maxRuinX = floorDiv(baseX + CHUNK_SIZE - 1 + 5, ruinGrid);
      const minRuinZ = floorDiv(baseZ - 5, ruinGrid);
      const maxRuinZ = floorDiv(baseZ + CHUNK_SIZE - 1 + 5, ruinGrid);
      for (let rz = minRuinZ; rz <= maxRuinZ; rz++) {
        for (let rx = minRuinX; rx <= maxRuinX; rx++) {
          if (hash2(rx, rz, seed ^ 0x51a7) < 0.90) continue;
          const ruinX = rx * ruinGrid + 12 + Math.floor(hash2(rx, rz, seed ^ 0x51a8) * 72);
          const ruinZ = rz * ruinGrid + 12 + Math.floor(hash2(rz, rx, seed ^ 0x51a9) * 72);
          if (Math.abs(ruinX - (baseX + 8)) > 13 || Math.abs(ruinZ - (baseZ + 8)) > 13) continue;
          const ruinBiome = biomeAt(ruinX, ruinZ);
          const anchorGround = heightAt(ruinX, ruinZ);
          if (ruinBiome === 'snowy' || ruinBiome === 'taiga' || isWaterBiome(ruinBiome) ||
              ruinBiome === 'beach' || anchorGround <= 12) continue;
          const material = (ruinBiome === 'desert' || ruinBiome === 'badlands') ? 29 : 32;
          let fragments = 0;
          for (let dz = -4; dz <= 4 && fragments < 8; dz++) {
            for (let dx = -4; dx <= 4 && fragments < 8; dx++) {
              const wx = ruinX + dx, wz = ruinZ + dz;
              const groundY = heightAt(wx, wz);
              if (Math.abs(groundY - anchorGround) > 2) continue;
              const roll = hash2(wx, wz, seed ^ 0x51aa);
              if (roll < 0.92) continue;
              // Replacing the surface block buries most of each fragment; only
              // a very rare piece has one extra block above the ground.
              putLocalGenerated(chunk, wx, groundY, wz, material);
              if (roll > 0.997) putLocalGenerated(chunk, wx, groundY + 1, wz, material);
              fragments++;
            }
          }
        }
      }

      // Sparse deterministic villages: two small huts, a gravel lane and a villager.
      // Structures are generated per world-coordinate grid cell so chunk borders align.
      const villageGrid = 112;
      const minVillageX = floorDiv(baseX - 27, villageGrid);
      const maxVillageX = floorDiv(baseX + CHUNK_SIZE + 27, villageGrid);
      const minVillageZ = floorDiv(baseZ - 27, villageGrid);
      const maxVillageZ = floorDiv(baseZ + CHUNK_SIZE + 27, villageGrid);
      for (let vzCell = minVillageZ; vzCell <= maxVillageZ; vzCell++) {
        for (let vxCell = minVillageX; vxCell <= maxVillageX; vxCell++) {
          const villageRoll = hash2(vxCell, vzCell, seed ^ 0x4b771);
          if (villageRoll < 0.885) continue;
          const villageX = vxCell * villageGrid + 18 + Math.floor(hash2(vxCell, vzCell, seed ^ 0x4b772) * 76);
          const villageZ = vzCell * villageGrid + 18 + Math.floor(hash2(vzCell, vxCell, seed ^ 0x4b773) * 76);
          if (Math.abs(villageX - (baseX + 8)) > 27 || Math.abs(villageZ - (baseZ + 8)) > 27) continue;
          const villageBiome = biomeAt(villageX, villageZ);
          if (!['plains','forest','birch','savanna'].includes(villageBiome)) continue;
          const villageGround = heightAt(villageX, villageZ);
          if (villageGround < 13 || villageGround > 25) continue;
          const houses = [[villageX-8,villageZ-8],[villageX+8,villageZ-8],[villageX-8,villageZ+8],[villageX+8,villageZ+8]];
          for (let hi = 0; hi < houses.length; hi++) {
            const hx = houses[hi][0], hz = houses[hi][1], floorY = heightAt(hx,hz)+1;
            const frontDz = hz < villageZ ? 3 : -3;
            const towardCenterZ = hz < villageZ ? 1 : -1;
            for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
              const edge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
              putLocalGenerated(chunk,hx+dx,floorY,hz+dz,10);
              if (edge) {
                for (let wy = 1; wy <= 3; wy++) {
                  const doorGap = dx === 0 && dz === frontDz && wy <= 2;
                  const windowGap = (Math.abs(dx) === 3 && dz === 0 && wy === 2);
                  if (doorGap) continue;
                  putLocalGenerated(chunk,hx+dx,floorY+wy,hz+dz,windowGap ? 11 : ((Math.abs(dx)===3 && Math.abs(dz)===3) ? 4 : 9));
                }
              }
            }
            for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
              if (Math.abs(dx) + Math.abs(dz) <= 6) putLocalGenerated(chunk,hx+dx,floorY+4,hz+dz, hi===0 ? 9 : 10);
            }
            putLocalGenerated(chunk,hx,floorY+1,hz-2,17);
            // Every hut gets a real two-block door, warm interior light and a
            // small porch step. The upper cell is a state marker, not a second item.
            putLocalGenerated(chunk,hx,floorY+1,hz+frontDz,110);
            putLocalGenerated(chunk,hx,floorY+2,hz+frontDz,131);
            putLocalGenerated(chunk,hx-2,floorY+1,hz-2,102);
            putLocalGenerated(chunk,hx,floorY,hz+frontDz+towardCenterZ,68);
            // Gravel paths run from each front step into the central crossroad.
            for (let pathStep=0; pathStep<=5; pathStep++) {
              const pathZ=hz+frontDz+pathStep*towardCenterZ;
              putLocalGenerated(chunk,hx,heightAt(hx,pathZ)+1,pathZ,68);
            }
          }
          // A wider cross-shaped village lane links all four homes to a central plaza.
          for (let step = -13; step <= 13; step++) {
            putLocalGenerated(chunk,villageX+step,heightAt(villageX+step,villageZ)+1,villageZ,68);
            putLocalGenerated(chunk,villageX,heightAt(villageX,villageZ+step)+1,villageZ+step,68);
          }
          putLocalGenerated(chunk,villageX,villageGround+1,villageZ,101);
          putLocalGenerated(chunk,villageX+1,villageGround+1,villageZ,10);
          putLocalGenerated(chunk,villageX-1,villageGround+1,villageZ,10);
          if (floorDiv(villageX,CHUNK_SIZE) === cx && floorDiv(villageZ,CHUNK_SIZE) === cz && !villagerVillageKeys.has(vxCell+','+vzCell)) {
            villagerVillageKeys.add(vxCell+','+vzCell);
            if (animals.length < 20) {
              const jobs = ['farmer', 'librarian', 'toolsmith', 'builder'];
              const villagers = [
                { x: villageX, z: villageZ, job: Math.floor(hash2(vxCell,vzCell,seed^0x4b774)*jobs.length) },
                { x: villageX+2, z: villageZ+2, job: 1 },
                { x: villageX-2, z: villageZ-2, job: 0 }
              ];
              for (let vi=0; vi<villagers.length && animals.length<20; vi++) {
                const spec=villagers[vi];
                const villager=createAnimal('villager',spec.x+0.5,spec.z+0.5,heightAt(spec.x,spec.z)+1);
                villager.profession=jobs[spec.job];
                villager.tradeCooldown=0;
                animals.push(villager);
                const worksite={farmer:100,librarian:98,toolsmith:34,builder:99}[villager.profession];
                putLocalGenerated(chunk,spec.x+1,heightAt(spec.x,spec.z)+1,spec.z+1,worksite);
              }
              if (villagers[0].job === 0) {
                for (let fx = -2; fx <= 2; fx++) {
                  putLocalGenerated(chunk, villageX + fx, villageGround, villageZ + 15, 67);
                  if (Math.abs(fx) < 2) putLocalGenerated(chunk, villageX + fx, villageGround + 1, villageZ + 15, 94);
                }
              }
            }
          }
        }
        yield;
      }

      // Mangrove water has floating lily pads on shallow, calm surface cells.
      for (let lz=0;lz<CHUNK_SIZE;lz++) {
        for (let lx=0;lx<CHUNK_SIZE;lx++) {
          const wx=baseX+lx,wz=baseZ+lz,biome=biomeAt(wx,wz,heightAt(wx,wz));
          if(biome!=='mangrove_swamp')continue;
          const surfaceY=WATER_BIOME_LEVELS.mangrove_swamp;
          const waterY=surfaceY-1;
          const waterId=chunk.blocks[chunkIndex(lx,waterY,lz)];
          const aboveId=chunk.blocks[chunkIndex(lx,surfaceY,lz)];
          if(isWaterBlock(waterId) && aboveId===0 && hash2(wx,wz,seed^0x1420)>0.93) {
            putLocalGenerated(chunk,wx,surfaceY,wz,142);
          }
        }
        yield;
      }

      // Biome-specific grass, flowers and ferns add surface detail without changing collision.
      for (let lz=0;lz<CHUNK_SIZE;lz++) {
        for (let lx=0;lx<CHUNK_SIZE;lx++) {
        const wx=baseX+lx,wz=baseZ+lz,top=heightAt(wx,wz),biome=biomeAt(wx,wz,top);
        const groundId=chunk.blocks[chunkIndex(lx,top,lz)];
        if (!groundId || isWaterBiome(biome) || biome==='beach' || biome==='mountains') continue;
        const roll=hash2(wx,wz,seed^0x44f10);
        let plant=0;
        if (biome==='desert' || biome==='badlands') { if (roll>0.991) plant=141; }
        else if (biome==='redwood_forest') { if (roll>0.90) plant=137; }
        else if (biome==='volcanic') { if (groundId===197 && roll>0.994) plant=141; }
        else if (biome==='swamp' || biome==='mangrove_swamp') { if (roll>0.978) plant=140; }
        else if (biome==='flower_forest') { if (roll>0.84) plant=roll>0.94?139:roll>0.89?138:143; }
        else if (biome==='meadow') { if (roll>0.79) plant=roll>0.93?139:roll>0.87?138:143; }
        else if (biome==='cherry') { if (roll>0.86) plant=roll>0.975?143:129; }
        else if (biome==='taiga' || biome==='old_growth_taiga') {
          if (groundId===1 || groundId===2) {
            if (roll>0.978) plant=138;
            else if (roll>0.87) plant=137;
            else if (roll>0.82) plant=136;
          }
        }
        else if (biome==='forest' || biome==='dark_forest' || biome==='birch' || biome==='grove') {
          if (roll>0.91) plant=137; else if (roll>0.84) plant=136;
        } else if (roll>0.94) plant=136;
        if (plant) putLocalGenerated(chunk,wx,top+1,wz,plant);
        }
        yield;
      }

      // Crystal-cavern spires grow from cave floors. Anchors are region-seeded
      // and each chunk writes only its own slice, so formations stay seamless.
      const crystalGrid = 32;
      const minCrystalX = floorDiv(baseX - 3, crystalGrid), maxCrystalX = floorDiv(baseX + CHUNK_SIZE - 1 + 3, crystalGrid);
      const minCrystalZ = floorDiv(baseZ - 3, crystalGrid), maxCrystalZ = floorDiv(baseZ + CHUNK_SIZE - 1 + 3, crystalGrid);
      for (let cz = minCrystalZ; cz <= maxCrystalZ; cz++) {
        for (let cx = minCrystalX; cx <= maxCrystalX; cx++) {
          const roll = hash2(cx, cz, seed ^ 0x9ca8);
          if (roll < 0.45) continue;
          const anchorX = cx * crystalGrid + 6 + Math.floor(hash2(cx, cz, seed ^ 0x9ca9) * 20);
          const anchorZ = cz * crystalGrid + 6 + Math.floor(hash2(cz, cx, seed ^ 0x9caa) * 20);
          const surfaceTop = heightAt(anchorX, anchorZ);
          if (caveBiomeAt(anchorX, anchorZ, -24) !== 'crystal_caves' || surfaceTop < WORLD_MIN_Y + 24) continue;
          const depthRange = Math.max(1, surfaceTop - (WORLD_MIN_Y + 20));
          let sampleY = null;
          for (let sample = 0; sample < 24; sample++) {
            const candidateY = WORLD_MIN_Y + 10 + Math.floor(depthRange * (sample + 0.5) / 24);
            if (isCaveVoxel(anchorX, candidateY, anchorZ, surfaceTop)) { sampleY = candidateY; break; }
          }
          if (sampleY === null) continue;
          const crystalId = roll > 0.92 ? 86 : roll > 0.78 ? 85 : 84;
          for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
            if (dx * dx + dz * dz > 5 || hash2(anchorX + dx, anchorZ + dz, seed ^ 0x9cac) < 0.42) continue;
            const wx = anchorX + dx, wz = anchorZ + dz, lx = wx - baseX, lz = wz - baseZ;
            if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) continue;
            const columnTop = heightAt(wx, wz);
            let floorY = null;
            for (let candidateY = sampleY - 4; candidateY <= sampleY + 4; candidateY++) {
              if (candidateY <= WORLD_MIN_Y + 1 || candidateY >= columnTop - 6 || !isCaveVoxel(wx,candidateY,wz,columnTop)) continue;
              const current = chunk.blocks[chunkIndex(lx,candidateY,lz)];
              const below = chunk.blocks[chunkIndex(lx,candidateY-1,lz)];
              if (current === 0 && below !== 0 && BLOCKS[below] && BLOCKS[below].solid) { floorY = candidateY; break; }
            }
            if (floorY === null) continue;
            const height = 1 + Math.floor(hash2(wx,wz,seed ^ 0x9cad) * (dx === 0 && dz === 0 ? 4 : 2));
            for (let h=0;h<height;h++) putLocalGenerated(chunk,wx,floorY+h,wz,crystalId);
          }
        }
        yield;
      }

      // Mod world features use world-space seeded rolls, so chunk borders stay deterministic.
      for (const mod of registeredMods.values()) {
        if (!activeModIds.has(mod.id)) continue;
        for (const feature of mod.worldFeatures) {
          for (let lz=0;lz<CHUNK_SIZE;lz++) for (let lx=0;lx<CHUNK_SIZE;lx++) {
            const wx=baseX+lx,wz=baseZ+lz,top=heightAt(wx,wz),biome=biomeAt(wx,wz,top);
            const featureBiome=feature.type==='cave'?caveBiomeAt(wx,wz):biome;
            if (feature.biomes.length && !feature.biomes.includes(featureBiome)) continue;
            if (feature.type==='surface') {
              if (top<feature.minY || top>feature.maxY || isWaterBiome(biome)) continue;
              if (hash2(wx,wz,seed^feature.blockId*131^0x71a1) > feature.chance) continue;
              const below=chunk.blocks[chunkIndex(lx,top,lz)];
              if (below && BLOCKS[below] && BLOCKS[below].solid) putLocalGenerated(chunk,wx,top+1,wz,feature.blockId);
            } else {
              const y0=Math.max(feature.minY,WORLD_MIN_Y+2,top-18);
              const y1=Math.min(feature.maxY,top-3);
              for(let wy=y0;wy<=y1;wy++) {
                const index=chunkIndex(lx,wy,lz);
                const below=chunk.blocks[chunkIndex(lx,wy-1,lz)];
                if(chunk.blocks[index]!==0 || !below || !BLOCKS[below] || !BLOCKS[below].solid) continue;
                if(!isCaveVoxel(wx,wy,wz,top)) continue;
                if(hash3(wx,wy,wz,seed^feature.blockId*193^0x71a2)>feature.chance) continue;
                putLocalGenerated(chunk,wx,wy,wz,feature.blockId);
                break;
              }
            }
          }
        }
      }

      // Third-party structures use deterministic region anchors. Adjacent chunks
      // calculate the same anchor and only place their own block slice, avoiding
      // seams when a structure crosses a 16x16 chunk boundary.
      for (const structure of activeModStructures) {
        const grid=structure.gridSize, radius=structure.radius;
        const minCellX=floorDiv(baseX-radius,grid), maxCellX=floorDiv(baseX+CHUNK_SIZE-1+radius,grid);
        const minCellZ=floorDiv(baseZ-radius,grid), maxCellZ=floorDiv(baseZ+CHUNK_SIZE-1+radius,grid);
        for(let cellZ=minCellZ;cellZ<=maxCellZ;cellZ++) for(let cellX=minCellX;cellX<=maxCellX;cellX++) {
          const anchorX=cellX*grid+Math.floor(hash2(cellX,cellZ,seed^structure.seedSalt^0x51a7)*grid);
          const anchorZ=cellZ*grid+Math.floor(hash2(cellZ,cellX,seed^structure.seedSalt^0x51a8)*grid);
          const anchorTop=heightAt(anchorX,anchorZ);
          const biome=biomeAt(anchorX,anchorZ,anchorTop);
          if(structure.biomes.length&&!structure.biomes.includes(biome)) continue;
          if(isWaterBiome(biome)||hash2(anchorX,anchorZ,seed^structure.seedSalt^0x51a9)>structure.chance) continue;
          const anchorY=anchorTop+1;
          for(const block of structure.blocks) {
            putLocalGenerated(chunk,anchorX+block.x,anchorY+block.y,anchorZ+block.z,block.blockId);
          }
        }
      }

      // Ocean ruins and small shipwreck fragments are deterministic world structures.
      // Each chunk evaluates nearby grid anchors, keeping structures seamless at chunk edges.
      const oceanGrid = 96;
      const minOceanX = floorDiv(baseX - 10, oceanGrid), maxOceanX = floorDiv(baseX + CHUNK_SIZE + 10, oceanGrid);
      const minOceanZ = floorDiv(baseZ - 10, oceanGrid), maxOceanZ = floorDiv(baseZ + CHUNK_SIZE + 10, oceanGrid);
      for (let ozCell = minOceanZ; ozCell <= maxOceanZ; ozCell++) for (let oxCell = minOceanX; oxCell <= maxOceanX; oxCell++) {
        const roll = hash2(oxCell, ozCell, seed ^ 0x0cea7);
        if (roll < 0.72) continue;
        const sx = oxCell * oceanGrid + 12 + Math.floor(hash2(oxCell, ozCell, seed ^ 0x0cea8) * 72);
        const sz = ozCell * oceanGrid + 12 + Math.floor(hash2(ozCell, oxCell, seed ^ 0x0cea9) * 72);
        if (Math.abs(sx - (baseX + 8)) > 11 || Math.abs(sz - (baseZ + 8)) > 11) continue;
        if (biomeAt(sx, sz, heightAt(sx, sz)) !== 'ocean') continue;
        const floorY = heightAt(sx, sz) + 1;
        if (roll > 0.88) {
          // Small broken prismarine ruin on the seabed.
          for (let dz=-3; dz<=3; dz++) for (let dx=-3; dx<=3; dx++) {
            if (Math.abs(dx) !== 3 && Math.abs(dz) !== 3 && hash2(sx+dx,sz+dz,seed^0x0ceaA)<0.55) continue;
            putLocalGenerated(chunk,sx+dx,floorY,sz+dz,92);
            if ((Math.abs(dx)===3 && Math.abs(dz)===3) && hash2(dx,dz,seed^0x0ceaB)>0.45) putLocalGenerated(chunk,sx+dx,floorY+1,sz+dz,93);
          }
        } else {
          // Broken timber hull remains partly buried in the seabed.
          for (let dx=-4; dx<=4; dx++) {
            const taper = Math.abs(dx) > 2 ? 1 : 2;
            for (let dz=-taper; dz<=taper; dz++) {
              if (Math.abs(dx)===4 && Math.abs(dz)>0) continue;
              putLocalGenerated(chunk,sx+dx,floorY,sz+dz,9);
              if (Math.abs(dz)===taper && hash2(dx,dz,seed^0x0ceac)>0.3) putLocalGenerated(chunk,sx+dx,floorY+1,sz+dz,4);
            }
          }
          putLocalGenerated(chunk,sx,floorY+1,sz,17);
          putLocalGenerated(chunk,sx+1,floorY+1,sz,10);
        }
      }

      // Underground Amethyst Geodes: basalt shell -> obsidian lining -> hollow crystal vault.
      const geoGrid = 56;
      const minGeoX = floorDiv(baseX - 8, geoGrid), maxGeoX = floorDiv(baseX + CHUNK_SIZE + 8, geoGrid);
      const minGeoZ = floorDiv(baseZ - 8, geoGrid), maxGeoZ = floorDiv(baseZ + CHUNK_SIZE + 8, geoGrid);
      for (let gzCell = minGeoZ; gzCell <= maxGeoZ; gzCell++) for (let gxCell = minGeoX; gxCell <= maxGeoX; gxCell++) {
        if (hash2(gxCell, gzCell, seed ^ 0x6e0d1) < 0.56) continue;
        const gx = gxCell * geoGrid + 8 + Math.floor(hash2(gxCell, gzCell, seed ^ 0x6e0d2) * (geoGrid - 16));
        const gz = gzCell * geoGrid + 8 + Math.floor(hash2(gzCell, gxCell, seed ^ 0x6e0d3) * (geoGrid - 16));
        if (Math.abs(gx - (baseX + 8)) > 14 || Math.abs(gz - (baseZ + 8)) > 14) continue;
        const surfY = heightAt(gx, gz);
        if (surfY < WORLD_MIN_Y + 20) continue;
        const gy = Math.max(WORLD_MIN_Y + 8, Math.min(surfY - 12, WORLD_MIN_Y + 11 + Math.floor(hash2(gx, gz, seed ^ 0x6e0d4) * 20)));
        if (gy >= surfY - 8) continue;
        const r = 4 + (hash2(gx, gz, seed ^ 0x6e0d5) > 0.55 ? 1 : 0);
        for (let dy = -r; dy <= r; dy++) {
          const wy = gy + dy;
          if (wy <= WORLD_MIN_Y + 1 || wy > WORLD_MAX_Y) continue;
          for (let dz = -r; dz <= r; dz++) {
            const wz = gz + dz;
            if (wz < baseZ || wz >= baseZ + CHUNK_SIZE) continue;
            for (let dx = -r; dx <= r; dx++) {
              const wx = gx + dx;
              if (wx < baseX || wx >= baseX + CHUNK_SIZE) continue;
              const dist = Math.hypot(dx, dy, dz);
              if (dist > r + 0.35) continue;
              if (dist >= r - 0.9) {
                setGeneratedVoxel(chunk, wx, wy, wz, 196);
              } else if (dist >= r - 1.85) {
                setGeneratedVoxel(chunk, wx, wy, wz, 199);
              } else {
                setGeneratedVoxel(chunk, wx, wy, wz, AIR);
                if (dist >= r - 2.9 && hash3(wx, wy, wz, seed ^ 0x6e0d6) > 0.68) {
                  const crystalId = hash3(wx, wy, wz, seed ^ 0x6e0d7) > 0.87 ? 159 : 151;
                  setGeneratedVoxel(chunk, wx, wy, wz, crystalId);
                }
              }
            }
          }
        }
      }

      // Surface Ancient Ruined Wayshrines with stone plinths, lanterns/campfires, and treasure chests.
      const shrineGrid = 112;
      const minShrineX = floorDiv(baseX - 6, shrineGrid), maxShrineX = floorDiv(baseX + CHUNK_SIZE + 6, shrineGrid);
      const minShrineZ = floorDiv(baseZ - 6, shrineGrid), maxShrineZ = floorDiv(baseZ + CHUNK_SIZE + 6, shrineGrid);
      for (let szCell = minShrineZ; szCell <= maxShrineZ; szCell++) for (let sxCell = minShrineX; sxCell <= maxShrineX; sxCell++) {
        if (hash2(sxCell, szCell, seed ^ 0x54e11) < 0.62) continue;
        const ax = sxCell * shrineGrid + 14 + Math.floor(hash2(sxCell, szCell, seed ^ 0x54e12) * (shrineGrid - 28));
        const az = szCell * shrineGrid + 14 + Math.floor(hash2(szCell, sxCell, seed ^ 0x54e13) * (shrineGrid - 28));
        if (Math.abs(ax - (baseX + 8)) > 11 || Math.abs(az - (baseZ + 8)) > 11) continue;
        const anchorTop = heightAt(ax, az);
        const shrineBiome = biomeAt(ax, az, anchorTop);
        if (isWaterBiome(shrineBiome) || anchorTop < WATER_LEVEL + 2 || anchorTop > WORLD_MAX_Y - 8) continue;
        const volcanicShrine = shrineBiome === 'volcanic';
        const baseBlock = volcanicShrine ? 196 : 32;
        const mossyBlock = volcanicShrine ? 163 : 182;
        for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
          const wx = ax + dx, wz = az + dz;
          const plinthBlock = hash2(wx, wz, seed ^ 0x54e14) > 0.62 ? mossyBlock : baseBlock;
          setGeneratedVoxel(chunk, wx, anchorTop - 1, wz, baseBlock);
          setGeneratedVoxel(chunk, wx, anchorTop, wz, plinthBlock);
          for (let cy = 1; cy <= 4; cy++) setGeneratedVoxel(chunk, wx, anchorTop + cy, wz, AIR);
          if (Math.abs(dx) === 2 && Math.abs(dz) === 2) {
            const pHeight = (dx + dz === 0 || dx === dz) ? 2 : 1;
            for (let py = 1; py <= pHeight; py++) {
              setGeneratedVoxel(chunk, wx, anchorTop + py, wz, hash2(wx, wz + py, seed ^ 0x54e15) > 0.5 ? mossyBlock : baseBlock);
            }
            if (dx === dz) setGeneratedVoxel(chunk, wx, anchorTop + pHeight + 1, wz, 102);
          }
        }
        setGeneratedVoxel(chunk, ax, anchorTop + 1, az, volcanicShrine ? 159 : 154);
        setGeneratedVoxel(chunk, ax + 1, anchorTop + 1, az, 181);
      }

      for (const [editKey, id] of edits) {
        const p = editKey.split(',').map(Number);
        if (floorDiv(p[0], CHUNK_SIZE) === cx && floorDiv(p[2], CHUNK_SIZE) === cz && p[1] >= WORLD_MIN_Y && p[1] <= WORLD_MAX_Y) {
          chunk.blocks[chunkIndex(mod(p[0], CHUNK_SIZE), p[1], mod(p[2], CHUNK_SIZE))] = id;
          trackLocalLight(p[0], p[1], p[2], id);
        }
      }
      return true;
    }


    function putLocalGenerated(chunk, x, y, z, id) {
      if (y < WORLD_MIN_Y || y > WORLD_MAX_Y) return;
      const lx = x - chunk.cx * CHUNK_SIZE;
      const lz = z - chunk.cz * CHUNK_SIZE;
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) return;
      const index = chunkIndex(lx, y, lz);
      if (chunk.blocks[index] === 0 || id === 4 || id === 65 || chunk.blocks[index] === 64) {
        chunk.blocks[index] = id;
        trackLocalLight(x, y, z, id);
      }
    }
    function setGeneratedVoxel(chunk, x, y, z, id) {
      if (y <= WORLD_MIN_Y || y > WORLD_MAX_Y) return;
      const lx = x - chunk.cx * CHUNK_SIZE;
      const lz = z - chunk.cz * CHUNK_SIZE;
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) return;
      chunk.blocks[chunkIndex(lx, y, lz)] = id;
      trackLocalLight(x, y, z, id);
    }

    function markChunkMeshDirty(chunk, urgent = false) {
      if (!chunk) return;
      chunk.needsMesh = true;
      // Discard obsolete partial work; edits rebuild from current voxel data.
      if (chunk.meshBuild) chunk.meshBuild = null;
      if (urgent) chunk.meshUrgent = true;
    }

    function refreshChunkNeighbors(chunk) {
      for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const neighbor = chunks.get(key2(chunk.cx + dx, chunk.cz + dz));
        if (neighbor && neighbor.generationComplete) markChunkMeshDirty(neighbor);
      }
    }

    function finishChunkGeneration(chunk) {
      if (!chunk) return;
      chunk.generationComplete = true;
      chunk.generationFailed = false;
      chunk.needsMesh = true;
      refreshChunkNeighbors(chunk);
    }

    function getChunk(cx, cz) {
      const k = key2(cx, cz);
      let chunk = chunks.get(k);
      if (!chunk) {
        chunk = makeChunk(cx, cz);
        chunks.set(k, chunk);
        if (!chunk.generationComplete) {
          chunkGenerationQueue.push({ chunk, iterator: generateChunkContent(chunk) });
        } else {
          refreshChunkNeighbors(chunk);
        }
      }
      chunk.lastUsed = frameCounter;
      return chunk;
    }

    function processChunkGeneration() {
      if (!chunkGenerationQueue.length) return;
      const maxSteps = 48;
      const timeBudgetMs = 12.0;
      const clock = () => global.performance && typeof global.performance.now === 'function'
        ? global.performance.now()
        : Date.now();
      const started = clock();
      let steps = 0;

      // Candidate creation is nearest-first. Process the front job in bounded
      // slices so the spawn chunk completes before distant terrain is touched.
      while (chunkGenerationQueue.length && steps < maxSteps) {
        const job = chunkGenerationQueue[0];
        if (!job || chunks.get(key2(job.chunk.cx, job.chunk.cz)) !== job.chunk) {
          chunkGenerationQueue.shift();
          continue;
        }
        try {
          const result = job.iterator.next();
          steps++;
          if (result.done) {
            chunkGenerationQueue.shift();
            finishChunkGeneration(job.chunk);
          }
        } catch (error) {
          chunkGenerationQueue.shift();
          job.chunk.generationFailed = true;
          reportEngineError('chunk-generation', error);
        }
        if (clock() - started >= timeBudgetMs) break;
      }
    }

    function getBlock(x, y, z) {
      x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
      if (y < WORLD_MIN_Y) return 7;
      if (y > WORLD_MAX_Y) return 0;
      const chunk = getChunk(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE));
      if (!chunk.generationComplete) return 0;
      return chunk.blocks[chunkIndex(mod(x, CHUNK_SIZE), y, mod(z, CHUNK_SIZE))];
    }

    function getLoadedBlock(x, y, z) {
      x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
      if (y < WORLD_MIN_Y) return 7;
      if (y > WORLD_MAX_Y) return 0;
      const chunk = chunks.get(key2(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE)));
      if (!chunk || !chunk.generationComplete) return 0;
      return chunk.blocks[chunkIndex(mod(x, CHUNK_SIZE), y, mod(z, CHUNK_SIZE))];
    }

    function animalGroundY(x, z, referenceY) {
      const bx = Math.floor(x);
      const bz = Math.floor(z);
      const ref = Number.isFinite(referenceY) ? referenceY : heightAt(bx, bz) + 1;
      const start = clamp(Math.floor(ref + 3), WORLD_MIN_Y + 1, WORLD_MAX_Y);
      const bottom = clamp(Math.floor(ref - 5), WORLD_MIN_Y + 1, WORLD_MAX_Y);

      for (let y = start; y >= bottom; y--) {
        const id = getLoadedBlock(bx, y, bz);
        // Animals don't use leaf canopies as floors.
        if (id && id !== 5 && id !== 33 && BLOCKS[id] && BLOCKS[id].solid) {
          return y + 1;
        }
      }

      return heightAt(bx, bz) + 1;
    }

    function getAnimalHitbox(animal) {
      const type = animal && animal.type ? String(animal.type) : '';
      const scale = clamp(Number(animal && animal.scale) || 1, 0.35, 1.5);
      const defaults = {
        pig:{ radius:0.34, height:0.88 },
        cow:{ radius:0.46, height:1.12 },
        sheep:{ radius:0.39, height:0.98 },
        dog:{ radius:0.32, height:0.86 },
        cat:{ radius:0.26, height:0.70 },
        chicken:{ radius:0.24, height:0.68 },
        fox:{ radius:0.28, height:0.72 },
        zombie:{ radius:0.32, height:1.80 },
        skeleton:{ radius:0.30, height:1.80 },
        spider:{ radius:0.52, height:0.76 },
        slime:{ radius:0.38, height:0.74 },
        creeper:{ radius:0.30, height:1.58 },
        villager:{ radius:0.34, height:1.86 },
        mod_entity:{ radius:0.34, height:1.25 }
      };
      const fallback = defaults[type] || defaults.pig;
      const radius = Number.isFinite(Number(animal && animal.radius)) ? Number(animal.radius) : fallback.radius;
      const height = Number.isFinite(Number(animal && animal.height)) ? Number(animal.height) : fallback.height;
      return { radius:clamp(radius*scale,0.12,0.65), height:clamp(height*scale,0.45,2.15) };
    }

    function animalAabbOverlapsPlayer(x, z, feetY, hitbox) {
      const verticalOverlap = feetY < player.y + player.height && feetY + hitbox.height > player.y;
      return verticalOverlap &&
        Math.abs(x-player.x) < hitbox.radius + player.radius &&
        Math.abs(z-player.z) < hitbox.radius + player.radius;
    }

    function animalCanOccupy(x, z, feetY, dimensions = null) {
      const hitbox = dimensions && dimensions.type
        ? getAnimalHitbox(dimensions)
        : dimensions
          ? { radius:clamp(Number(dimensions.radius) || 0.23,0.12,0.65), height:clamp(Number(dimensions.height) || 0.88,0.45,2.15) }
          : { radius:0.23, height:0.88 };
      const radius = hitbox.radius, height = hitbox.height;
      if (animalAabbOverlapsPlayer(x,z,feetY,hitbox)) return false;
      for (const other of animals) {
        if (other === dimensions) continue;
        const otherHitbox = getAnimalHitbox(other);
        const verticalOverlap = feetY < other.y + otherHitbox.height && feetY + height > other.y;
        if (verticalOverlap &&
            Math.abs(x-other.x) < radius + otherHitbox.radius &&
            Math.abs(z-other.z) < radius + otherHitbox.radius) return false;
      }
      const samples = [
        [-radius, -radius], [radius, -radius],
        [-radius, radius], [radius, radius], [0, 0]
      ];

      for (const [ox, oz] of samples) {
        const bx = Math.floor(x + ox);
        const bz = Math.floor(z + oz);
        const minY = Math.floor(feetY + 0.06);
        const maxY = Math.floor(feetY + height - 0.04);

        for (let by = minY; by <= maxY; by++) {
          const id = getLoadedBlock(bx, by, bz);
          if (id && BLOCKS[id] && BLOCKS[id].solid) return false;
        }
      }

      return true;
    }

    function setBlock(x, y, z, id, immediateRender = false) {
      x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
      if (y < WORLD_MIN_Y || y > WORLD_MAX_Y || (y === WORLD_MIN_Y && mode !== 'creative')) return false;
      if (!Number.isInteger(id) || !BLOCKS[id]) return false;
      const cx = floorDiv(x, CHUNK_SIZE), cz = floorDiv(z, CHUNK_SIZE);
      const chunk = getChunk(cx, cz);
      const idx = chunkIndex(mod(x, CHUNK_SIZE), y, mod(z, CHUNK_SIZE));
      const old = chunk.blocks[idx];
      if (old === id) return false;
      chunk.blocks[idx] = id;
      edits.set(key3(x, y, z), id);
      trackLocalLight(x, y, z, id);
      if (isWaterBlock(id)) queueWaterCell(x, y, z);
      if (!isWaterBlock(id)) {
        for (const [dx,dy,dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) {
          const neighbourId = getLoadedBlock(x + dx, y + dy, z + dz);
          if (isWaterBlock(neighbourId)) queueWaterCell(x + dx, y + dy, z + dz);
        }
      }
      markChunkMeshDirty(chunk, true);
      // Player edits rebuild the touched chunk immediately. The old renderer
      // spread urgent work over 24 vertical layers per frame, leaving stale
      // blocks visible after the click had already succeeded.
      if (immediateRender && threeRendererActive && chunk.generationComplete) rebuildChunkMesh(chunk);
      // Rebuild loaded neighbours too when an edit touches a chunk boundary.
      const dirtyNeighbour = neighbour => {
        if (!neighbour) return;
        markChunkMeshDirty(neighbour, true);
        if (immediateRender && threeRendererActive) rebuildChunkMesh(neighbour);
      };
      if (mod(x, CHUNK_SIZE) === 0) dirtyNeighbour(chunks.get(key2(cx - 1, cz)));
      if (mod(x, CHUNK_SIZE) === CHUNK_SIZE - 1) dirtyNeighbour(chunks.get(key2(cx + 1, cz)));
      if (mod(z, CHUNK_SIZE) === 0) dirtyNeighbour(chunks.get(key2(cx, cz - 1)));
      if (mod(z, CHUNK_SIZE) === CHUNK_SIZE - 1) dirtyNeighbour(chunks.get(key2(cx, cz + 1)));
      worldDirty = true;
      scheduleSave();
      emitModEvent('block.changed', { x, y, z, previousBlock: old, block: id, remote: !!applyingRemoteBlock });
      if (old !== 0 && id === 0) emitModEvent('block.broken', { x, y, z, block: old, remote: !!applyingRemoteBlock });
      else if (old === 0 && id !== 0) emitModEvent('block.placed', { x, y, z, block: id, remote: !!applyingRemoteBlock });
      if (!applyingRemoteBlock && onBlockChange) {
        try { onBlockChange({ x, y, z, block: id }); } catch (error) { console.warn('[BoxCraft] Block sync callback failed.', error); }
      }
      return true;
    }

    function findWaterDropDistance(sx, sy, sz, dirX, dirZ, maxDepth = 4) {
      if (sy <= WORLD_MIN_Y) return 99;
      let dist = 99;
      const visited = new Set();
      const queue = [[sx + dirX, sz + dirZ, 1]];
      visited.add(key2(sx + dirX, sz + dirZ));
      for (let head = 0; head < queue.length; head++) {
        const [cx, cz, step] = queue[head];
        const cell = getLoadedBlock(cx, sy, cz);
        if (cell !== 0 && !isWaterBlock(cell)) continue;
        const below = getLoadedBlock(cx, sy - 1, cz);
        if (below === 0 || isWaterBlock(below)) return step;
        if (step >= maxDepth) continue;
        for (const [ox, oz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          const nx = cx + ox, nz = cz + oz;
          const k = key2(nx, nz);
          if (visited.has(k)) continue;
          visited.add(k);
          queue.push([nx, nz, step + 1]);
        }
      }
      return dist;
    }

    function getWaterFlowAt(x, y, z) {
      const bx = Math.floor(x);
      let by = Math.floor(y);
      const bz = Math.floor(z);
      let id = getLoadedBlock(bx, by, bz);
      if (!isWaterBlock(id)) {
        const belowId = getLoadedBlock(bx, by - 1, bz);
        if (!isWaterBlock(belowId)) return { fx: 0, fy: 0, fz: 0, inWater: false };
        by -= 1;
        id = belowId;
      }
      const above = getLoadedBlock(bx, by + 1, bz);
      const below = getLoadedBlock(bx, by - 1, bz);
      const selfWeight = isWaterBlock(above) ? 8 : (7 - waterLevelOf(id));
      let fx = 0, fz = 0;
      for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nb = getLoadedBlock(bx + dx, by, bz + dz);
        let nbWeight = null;
        if (isWaterBlock(nb)) {
          nbWeight = isWaterBlock(getLoadedBlock(bx + dx, by + 1, bz + dz)) ? 8 : (7 - waterLevelOf(nb));
        } else if (nb === 0 && (getLoadedBlock(bx + dx, by - 1, bz + dz) === 0 || isWaterBlock(getLoadedBlock(bx + dx, by - 1, bz + dz)))) {
          nbWeight = -2;
        }
        if (nbWeight !== null) {
          const diff = selfWeight - nbWeight;
          if (diff !== 0) {
            fx += dx * diff;
            fz += dz * diff;
          }
        }
      }
      const len = Math.hypot(fx, fz);
      if (len > 0.001) {
        const strength = Math.min(1, len / 3.2);
        fx = (fx / len) * strength;
        fz = (fz / len) * strength;
      }
      const fy = (isWaterBlock(above) || below === 0) ? -0.65 : 0;
      return { fx, fy, fz, inWater: true };
    }

    function simulateWater(dt) {
      if (voidWorld) return;
      waterTickTimer += dt;
      if (waterTickTimer < 0.09) return;
      waterTickTimer = 0;
      seedNearbyRenderedChunkWater();
      if (!waterFrontier.size) return;

      let changes = 0;
      const directions = [[1,0],[-1,0],[0,1],[0,-1]];
      const pending = Array.from(waterFrontier)
        .sort((a, b) => waterQueueDistance(a) - waterQueueDistance(b))
        .slice(0, MAX_WATER_CHECKS_PER_TICK);

      for (const key of pending) {
        waterFrontier.delete(key);
        const parts = key.split(',').map(Number);
        const x = parts[0], y = parts[1], z = parts[2];
        if (changes >= MAX_WATER_CHANGES_PER_TICK) {
          queueWaterCell(x, y, z);
          continue;
        }
        if (Math.abs(x - player.x) > WATER_ACTIVE_DISTANCE ||
            Math.abs(z - player.z) > WATER_ACTIVE_DISTANCE) continue;

        const id = getLoadedBlock(x, y, z);
        if (!isWaterBlock(id)) continue;
        const level = waterLevelOf(id);
        const above = getLoadedBlock(x, y + 1, z);
        const below = getLoadedBlock(x, y - 1, z);
        const belowIsSolid = !!(BLOCKS[below] && BLOCKS[below].solid);
        const coveredByWater = isWaterBlock(above);

        // Infinite spring formation: 2+ horizontal source blocks over solid/source ground
        if (level > 0 && (belowIsSolid || below === 64)) {
          let sourceCount = 0;
          for (const [dx, dz] of directions) {
            if (getLoadedBlock(x + dx, y, z + dz) === 64) sourceCount++;
          }
          if (sourceCount >= 2 && setBlock(x, y, z, 64)) {
            changes++;
            for (const [dx, dz] of directions) queueWaterCell(x + dx, y, z + dz);
            continue;
          }
        }

        // Upstream drain validation for non-source flowing water
        if (level > 0) {
          let supportedLevel = 99;
          if (coveredByWater) {
            supportedLevel = 1;
          } else {
            let minNeighbor = 99;
            for (const [dx, dz] of directions) {
              const nb = getLoadedBlock(x + dx, y, z + dz);
              if (isWaterBlock(nb)) {
                const nl = waterLevelOf(nb);
                if (nl < minNeighbor) minNeighbor = nl;
              }
            }
            if (minNeighbor < 7) supportedLevel = minNeighbor + 1;
          }

          if (supportedLevel > level) {
            const nextDry = level + 1;
            const replacement = nextDry > 7 ? AIR : waterBlockForLevel(nextDry);
            if (setBlock(x, y, z, replacement)) {
              changes++;
              if (replacement !== AIR) queueWaterCell(x, y, z);
              if (isWaterBlock(below)) queueWaterCell(x, y - 1, z);
              for (const [dx, dz] of directions) {
                if (isWaterBlock(getLoadedBlock(x + dx, y, z + dz))) {
                  queueWaterCell(x + dx, y, z + dz);
                }
              }
            }
            continue;
          }
          if (supportedLevel < level) {
            if (setBlock(x, y, z, waterBlockForLevel(supportedLevel))) {
              changes++;
              queueWaterCell(x, y, z);
            }
            continue;
          }
        }

        // Quench adjacent lava into cobblestone / deepslate
        if (below === 144) {
          if (setBlock(x, y - 1, z, 74)) {
            changes++;
            if (Math.hypot(x - player.x, z - player.z) < 18) playSound('lava_quench', 144, { x, y: y - 1, z });
          }
        }
        for (const [dx, dz] of directions) {
          if (changes >= MAX_WATER_CHANGES_PER_TICK) break;
          if (getLoadedBlock(x + dx, y, z + dz) === 144) {
            if (setBlock(x + dx, y, z + dz, level === 0 ? 74 : 10)) {
              changes++;
              if (Math.hypot(x - player.x, z - player.z) < 18) playSound('lava_quench', 144, { x: x + dx, y, z: z + dz });
            }
          }
        }

        if (below === 0 && y > WORLD_MIN_Y) {
          // Falling water remains a continuous stream, and the source is
          // requeued so it can also spread sideways on landing.
          if (setBlock(x, y - 1, z, waterBlockForLevel(1))) {
            changes++;
            queueWaterCell(x, y - 1, z);
          }
          queueWaterCell(x, y, z);
          continue;
        }
        if (level >= 7) continue;
        if (coveredByWater && !belowIsSolid) continue;

        const nextLevel = Math.min(7, level + 1);
        const first = Math.floor(hash2(x, z, seed ^ 0x7f10) * 4);
        const orderedDirs = directions.map((_, idx) => {
          const d = directions[(first + idx) % 4];
          return { d, drop: findWaterDropDistance(x, y, z, d[0], d[1], 4), idx };
        });
        orderedDirs.sort((a, b) => (a.drop - b.drop) || (a.idx - b.idx));
        const minDrop = orderedDirs[0].drop;

        let spread = false;
        let waitingForChunk = false;
        for (let k = 0; k < orderedDirs.length && changes < MAX_WATER_CHANGES_PER_TICK; k++) {
          const entry = orderedDirs[k];
          if (minDrop < 99 && entry.drop > minDrop && level === 0) {
            // Source blocks still spread outward gently if flat, while flowing streams prefer drop-offs
          } else if (minDrop < 99 && entry.drop > minDrop) {
            continue;
          }
          const d = entry.d;
          const nx = x + d[0], nz = z + d[1];
          if (Math.abs(nx - player.x) > WATER_ACTIVE_DISTANCE ||
              Math.abs(nz - player.z) > WATER_ACTIVE_DISTANCE) continue;

          const targetChunk = chunks.get(key2(floorDiv(nx, CHUNK_SIZE), floorDiv(nz, CHUNK_SIZE)));
          if (!targetChunk) { waitingForChunk = true; continue; }

          const target = getLoadedBlock(nx, y, nz);
          if (target === 0) {
            const targetBelow = getLoadedBlock(nx, y - 1, nz);
            const targetBelowIsSolid = !!(BLOCKS[targetBelow] && BLOCKS[targetBelow].solid);
            if (targetBelow === 0 && y > WORLD_MIN_Y) {
              const fallId = waterBlockForLevel(1);
              if (setBlock(nx, y - 1, nz, fallId)) {
                spread = true;
                changes++;
                queueWaterCell(nx, y - 1, nz);
              }
              if (setBlock(nx, y, nz, waterBlockForLevel(nextLevel))) {
                spread = true;
                changes++;
              }
            } else if (targetBelowIsSolid || isWaterBlock(targetBelow)) {
              if (setBlock(nx, y, nz, waterBlockForLevel(nextLevel))) {
                spread = true;
                changes++;
              }
            }
          } else if (isWaterBlock(target) && waterLevelOf(target) > nextLevel) {
            if (setBlock(nx, y, nz, waterBlockForLevel(nextLevel))) {
              spread = true;
              changes++;
            }
          }
        }
        if ((spread || waitingForChunk) && nextLevel < 7) queueWaterCell(x, y, z);
      }
    }

    function isLeafBlock(id) { return id === 5 || id === 33 || id === 66 || id === 128 || id === 130 || id === 150; }

    function isOpaque(id) {
      if (!id || isWaterBlock(id) || isLeafBlock(id)) return false;
      const def = BLOCKS[id];
      // Lava is visually opaque for face culling, but remains non-solid for
      // player movement so it behaves like a liquid volume.
      return !!(def && ((def.solid && !def.transparent) || id === 144) && id !== 57 && id !== 154);
    }

    const BIOME_GRASS_PALETTES = {
      savanna:          { tint: [1.22, 0.98, 0.42], side: FACE_TILES.GRASS_SIDE_DRY },
      badlands:         { tint: [1.15, 0.84, 0.40], side: FACE_TILES.GRASS_SIDE_DRY },
      desert:           { tint: [1.26, 1.02, 0.46], side: FACE_TILES.GRASS_SIDE_DRY },
      autumn:           { tint: [1.14, 0.80, 0.38], side: FACE_TILES.GRASS_SIDE_DRY },
      beach:            { tint: [1.06, 1.06, 0.56], side: FACE_TILES.GRASS_SIDE_DRY },
      jungle:           { tint: [0.42, 1.24, 0.36], side: FACE_TILES.GRASS_SIDE_LUSH },
      flower_forest:    { tint: [0.78, 1.16, 0.56], side: FACE_TILES.GRASS_SIDE_LUSH },
      meadow:           { tint: [0.72, 1.14, 0.64], side: FACE_TILES.GRASS_SIDE_LUSH },
      cherry:           { tint: [0.74, 1.06, 0.66], side: FACE_TILES.GRASS_SIDE_LUSH },
      river:            { tint: [0.76, 1.08, 0.56], side: FACE_TILES.GRASS_SIDE_LUSH },
      lake:             { tint: [0.74, 1.06, 0.58], side: FACE_TILES.GRASS_SIDE_LUSH },
      ocean:            { tint: [0.78, 1.04, 0.60], side: FACE_TILES.GRASS_SIDE },
      swamp:            { tint: [0.54, 0.64, 0.36], side: FACE_TILES.GRASS_SIDE_SWAMP },
      dark_forest:      { tint: [0.44, 0.68, 0.38], side: FACE_TILES.GRASS_SIDE_SWAMP },
      mangrove_swamp:   { tint: [0.58, 0.72, 0.38], side: FACE_TILES.GRASS_SIDE_SWAMP },
      taiga:            { tint: [0.46, 0.82, 0.68], side: FACE_TILES.GRASS_SIDE_COLD },
      old_growth_taiga: { tint: [0.48, 0.76, 0.54], side: FACE_TILES.GRASS_SIDE_COLD },
      redwood_forest:   { tint: [0.50, 0.82, 0.52], side: FACE_TILES.GRASS_SIDE_COLD },
      grove:            { tint: [0.52, 0.84, 0.78], side: FACE_TILES.GRASS_SIDE_COLD },
      snowy:            { tint: [0.54, 0.86, 0.85], side: FACE_TILES.GRASS_SIDE_COLD },
      mountains:        { tint: [0.62, 0.86, 0.70], side: FACE_TILES.GRASS_SIDE_COLD },
      volcanic:         { tint: [0.45, 0.46, 0.43], side: FACE_TILES.GRASS_SIDE_SWAMP },
      birch:            { tint: [0.84, 1.08, 0.58], side: FACE_TILES.GRASS_SIDE },
      forest:           { tint: [0.66, 0.96, 0.44], side: FACE_TILES.GRASS_SIDE },
      plains:           { tint: [0.88, 1.12, 0.52], side: FACE_TILES.GRASS_SIDE }
    };

    const BIOME_FOLIAGE_WEIGHTS = {
      5: 0.60,   // Oak Leaves
      33: 0.38,  // Spruce Leaves
      66: 0.50,  // Birch Leaves
      123: 0.52, // Moss Block
      142: 0.55, // Lily Pad
      150: 0.58  // Acacia Leaves
    };

    function biomeGrassProfileAt(x, z, knownSurface) {
      const surface = Number.isFinite(knownSurface) ? knownSurface : heightAt(x, z);
      const centerBiome = biomeAt(x, z, surface);
      const center = BIOME_GRASS_PALETTES[centerBiome] || BIOME_GRASS_PALETTES.plains;
      // Smooth 4-tap biome transition so borders blend naturally across chunks.
      let tr = center.tint[0] * 2;
      let tg = center.tint[1] * 2;
      let tb = center.tint[2] * 2;
      for (const [ox, oz] of [[5, 0], [-5, 0], [0, 5], [0, -5]]) {
        const nb = BIOME_GRASS_PALETTES[biomeAt(x + ox, z + oz)] || BIOME_GRASS_PALETTES.plains;
        tr += nb.tint[0];
        tg += nb.tint[1];
        tb += nb.tint[2];
      }
      return {
        tint: [tr / 6, tg / 6, tb / 6],
        sideTile: center.side
      };
    }

    function faceColor(id, shade, x, y, z, faceIndex) {
      const variation = 0.94 + hash3(x * 3 + faceIndex, y, z, seed) * 0.06;
      const surface = heightAt(x, z);
      const caveShade = y < surface - 3 ? 0.96 : 1.0;
      // Mild baked face contrast and cave tint are combined with per-corner AO;
      // the native WebGPU Standard material supplies the actual sunlight.
      const directionalShade = 0.88 + clamp(shade, 0.45, 1.0) * 0.12;
      const finalShade = clamp(variation * caveShade * directionalShade, 0.70, 1.08);
      // Top of grass and biome foliage blocks adopt biome-specific tints smoothly across borders.
      if (id === 1 && faceIndex === 2) {
        const { tint } = biomeGrassProfileAt(x, z, surface);
        return [tint[0] * finalShade, tint[1] * finalShade, tint[2] * finalShade];
      }
      const foliageWeight = BIOME_FOLIAGE_WEIGHTS[id];
      if (foliageWeight) {
        const { tint } = biomeGrassProfileAt(x, z, surface);
        const baseWeight = 1 - foliageWeight;
        return [
          (baseWeight + foliageWeight * tint[0]) * finalShade,
          (baseWeight + foliageWeight * tint[1]) * finalShade,
          (baseWeight + foliageWeight * tint[2]) * finalShade
        ];
      }
      return [finalShade, finalShade, finalShade];
    }

    // Vertex AO follows the reference demo's three-sample corner method.
    // It is intentionally subtle so ambient occlusion does not muddy the blocks.
    function voxelCornerAO(wx, wy, wz, face, corner) {
      const [dx, dy, dz] = face.d;
      const cx = corner[0] === 0 ? -1 : 1;
      const cy = corner[1] === 0 ? -1 : 1;
      const cz = corner[2] === 0 ? -1 : 1;
      let occlusion = 0;
      if (dx !== 0) {
        const fx = wx + dx;
        if (isOpaque(getLoadedBlock(fx, wy + cy, wz))) occlusion++;
        if (isOpaque(getLoadedBlock(fx, wy, wz + cz))) occlusion++;
        if (isOpaque(getLoadedBlock(fx, wy + cy, wz + cz))) occlusion++;
      } else if (dy !== 0) {
        const fy = wy + dy;
        if (isOpaque(getLoadedBlock(wx + cx, fy, wz))) occlusion++;
        if (isOpaque(getLoadedBlock(wx, fy, wz + cz))) occlusion++;
        if (isOpaque(getLoadedBlock(wx + cx, fy, wz + cz))) occlusion++;
      } else {
        const fz = wz + dz;
        if (isOpaque(getLoadedBlock(wx + cx, wy, fz))) occlusion++;
        if (isOpaque(getLoadedBlock(wx, wy + cy, fz))) occlusion++;
        if (isOpaque(getLoadedBlock(wx + cx, wy + cy, fz))) occlusion++;
      }
      return Math.max(0.68, 1.0 - occlusion * 0.10);
    }

    function blockUV(id) {
      const textureId = (id >= 116 && id <= 122) ? 64 : id;
      const tile = Math.max(0, Math.min(286, textureId - 1));
      const col = tile % 8;
      const row = Math.floor(tile / 8);
      const atlasW = 256;
      const atlasH = 1152;
      const slotSize = 32;
      const gutter = 8;
      const tileSize = 16;
      const inset = 0.5;
      const u0 = (col * slotSize + gutter + inset) / atlasW;
      const u1 = (col * slotSize + gutter + tileSize - inset) / atlasW;
      const v0 = 1 - (row * slotSize + gutter + tileSize - inset) / atlasH;
      const v1 = 1 - (row * slotSize + gutter + inset) / atlasH;
      return [[u0,v0],[u1,v0],[u1,v1],[u0,v1]];
    }

    function blockFaceUV(id, faceIndex, snowTop = false, grassSideTile = FACE_TILES.GRASS_SIDE) {
      const isTop = faceIndex === 2;
      const isBottom = faceIndex === 3;
      const isFront = faceIndex === 4;
      let tileId = id;
      if (id === 1) tileId = isTop ? 1 : isBottom ? 2 : (snowTop ? FACE_TILES.GRASS_SNOW_SIDE : grassSideTile);
      else if (id === 4) tileId = (isTop || isBottom) ? FACE_TILES.OAK_LOG_TOP : 4;
      else if (id === 65) tileId = (isTop || isBottom) ? FACE_TILES.BIRCH_LOG_TOP : 65;
      else if (id === 127) tileId = (isTop || isBottom) ? FACE_TILES.CHERRY_LOG_TOP : 127;
      else if (id === 17) tileId = isTop ? FACE_TILES.CRAFTING_TOP : isBottom ? 9 : 17;
      else if (id === 34) tileId = (isTop || isBottom) ? FACE_TILES.FURNACE_TOP : (isFront ? 34 : FACE_TILES.FURNACE_SIDE);
      else if (id === 98) tileId = (isTop || isBottom) ? 9 : 98;
      else if (id === 30) tileId = (isTop || isBottom) ? FACE_TILES.CACTUS_TOP : 30;
      else if (id === 29) tileId = isTop ? FACE_TILES.SANDSTONE_TOP : isBottom ? FACE_TILES.SANDSTONE_BOTTOM : 29;
      else if (id === 99) tileId = isTop ? FACE_TILES.BARREL_TOP : isBottom ? 9 : 99;
      else if (id === 100) tileId = isTop ? FACE_TILES.COMPOSTER_TOP : isBottom ? 9 : 100;
      else if (id === 155) tileId = isTop ? FACE_TILES.TNT_TOP : isBottom ? FACE_TILES.TNT_BOTTOM : 155;
      const uv = blockUV(tileId);
      // Orient vertical side faces (+X/-X/+Z/-Z) upright to match FACE_DATA's [y=0, y=1, y=1, y=0] vertex order.
      if (faceIndex === 0 || faceIndex === 1 || faceIndex === 4 || faceIndex === 5) {
        return [uv[0], uv[3], uv[2], uv[1]];
      }
      return uv;
    }

    function appendMeshBox(wx, wy, wz, minX, minY, minZ, maxX, maxY, maxZ, textureId, positions, colors, uvs) {
      const order = [0, 1, 2, 0, 2, 3];
      const grassSideTile = textureId === 1 ? biomeGrassProfileAt(wx, wz).sideTile : FACE_TILES.GRASS_SIDE;
      for (let f = 0; f < FACE_DATA.length; f++) {
        const face = FACE_DATA[f];
        const shade = face.s;
        const color = faceColor(textureId, shade, wx, wy, wz, f);
        const tileUV = blockFaceUV(textureId, f, false, grassSideTile);
        for (let i = 0; i < 6; i++) {
          const corner = order[i];
          const v = face.v[corner];
          const uv = tileUV[corner];
          const ao = voxelCornerAO(wx, wy, wz, face, v);
          positions.push(wx + minX + (maxX - minX) * v[0], wy + minY + (maxY - minY) * v[1], wz + minZ + (maxZ - minZ) * v[2]);
          colors.push(color[0] * ao, color[1] * ao, color[2] * ao);
          uvs.push(uv[0], uv[1]);
        }
      }
    }

    function appendTorchBox(wx, wy, wz, bounds, textureId, positions, colors, uvs, tiltX = 0, tiltZ = 0, pivotX = 0.5, pivotY = 0.5, pivotZ = 0.5) {
      const localP = [], localC = [], localUV = [];
      appendMeshBox(wx, wy, wz, ...bounds, textureId, localP, localC, localUV);
      const cx = Math.cos(tiltX), sx = Math.sin(tiltX);
      const cz = Math.cos(tiltZ), sz = Math.sin(tiltZ);
      for (let i = 0; i < localP.length; i += 3) {
        const x = localP[i] - wx - pivotX, y = localP[i + 1] - wy - pivotY, z = localP[i + 2] - wz - pivotZ;
        const rx = x * cz - y * sz, ry0 = x * sz + y * cz;
        const ry = ry0 * cx - z * sx, rz = ry0 * sx + z * cx;
        positions.push(wx + pivotX + rx, wy + pivotY + ry, wz + pivotZ + rz);
      }
      colors.push(...localC);
      uvs.push(...localUV);
    }

    const MESH_Y_LAYERS_PER_FRAME = 24;

    function seedRenderedChunkWater(chunk) {
      if (!chunk || !chunk.threeSynced || chunk.waterSimulationSeeded || voidWorld) return;
      const baseX = chunk.cx * CHUNK_SIZE;
      const baseZ = chunk.cz * CHUNK_SIZE;
      // Generated oceans, rivers and lakes are static terrain, not simulation
      // sources. Scanning every natural-water column and queuing it caused
      // thousands of redundant checks and repeated mesh updates around shores.
      // Only player-placed water in edits is seeded by updateNearbyWaterSeedScan.
      if (Math.max(Math.abs(baseX - player.x), Math.abs(baseX + CHUNK_SIZE - 1 - player.x)) > WATER_ACTIVE_DISTANCE ||
          Math.max(Math.abs(baseZ - player.z), Math.abs(baseZ + CHUNK_SIZE - 1 - player.z)) > WATER_ACTIVE_DISTANCE) return;
      chunk.waterSimulationSeeded = true;
    }

    function seedNearbyRenderedChunkWater() {
      for (const chunk of chunks.values()) {
        if (chunk.threeSynced && !chunk.waterSimulationSeeded) seedRenderedChunkWater(chunk);
      }
    }

    function rebuildChunkMesh(chunk) {
      if (!threeRendererActive || !threeRenderer) return false;
      if (!chunk.meshBuild) {
        chunk.meshBuild = {
          positions: [], colors: [], uvs: [],
          glassPositions: [], glassColors: [], glassUVs: [],
          waterPositions: [], waterColors: [], waterUVs: [], waterFlowData: [],
          oreGlowPositions: [], oreGlowUVs: [],
          nextY: WORLD_MIN_Y,
          stale: false
        };
      }
      const build = chunk.meshBuild;
      const positions = build.positions;
      const colors = build.colors;
      const uvs = build.uvs;
      const glassPositions = build.glassPositions;
      const glassColors = build.glassColors;
      const glassUVs = build.glassUVs;
      const waterPositions = build.waterPositions;
      const waterColors = build.waterColors;
      const waterUVs = build.waterUVs;
      const waterFlowData = build.waterFlowData;
      const oreGlowPositions = build.oreGlowPositions;
      const oreGlowUVs = build.oreGlowUVs;
      const baseX = chunk.cx * CHUNK_SIZE;
      const baseZ = chunk.cz * CHUNK_SIZE;
      const order = [0, 1, 2, 0, 2, 3];
      const waterTileUV = blockUV(64);

      function appendQuad(targetP, targetC, targetUV, verts, tileUV, shade) {
        for (let i = 0; i < 6; i++) {
          const corner = order[i];
          const v = verts[corner];
          const uv = tileUV[corner];
          targetP.push(v[0], v[1], v[2]);
          targetC.push(shade[0], shade[1], shade[2]);
          targetUV.push(uv[0], uv[1]);
        }
      }

      function appendWaterQuad(verts, tileUV, shade, flowX, flowZ, shoreCorners, cascadeFlag) {
        for (let i = 0; i < 6; i++) {
          const corner = order[i];
          const v = verts[corner];
          const uv = tileUV[corner];
          const shore = shoreCorners[corner];
          waterPositions.push(v[0], v[1], v[2]);
          waterColors.push(
            clamp(shade[0] + shore * 0.08, 0, 1.08),
            clamp(shade[1] + shore * 0.06, 0, 1.08),
            clamp(shade[2] + shore * 0.04, 0, 1.08)
          );
          waterUVs.push(uv[0], uv[1]);
          waterFlowData.push(flowX, flowZ, shore, cascadeFlag);
        }
      }

      function isShoreObstacle(tid) {
        if (!tid || isWaterBlock(tid)) return 0;
        if (isLeafBlock(tid)) return 0.35;
        const def = BLOCKS[tid];
        if ((def && def.solid) || tid === 144 || tid === 11 || tid === 31) return 0.86;
        return 0;
      }

      const layerBudget = chunk.meshUrgent
        ? Math.max(MESH_Y_LAYERS_PER_FRAME, Math.floor(MESH_Y_LAYERS_PER_FRAME * 1.5))
        : (chunkWorkScale < 0.75 ? 8 : chunkWorkScale < 0.90 ? 16 : MESH_Y_LAYERS_PER_FRAME);
      const sliceEndY = Math.min(WORLD_MAX_Y, build.nextY + layerBudget - 1);
      for (let y = build.nextY; y <= sliceEndY; y++) {
        for (let z = 0; z < CHUNK_SIZE; z++) {
          for (let x = 0; x < CHUNK_SIZE; x++) {
            const id = chunk.blocks[chunkIndex(x, y, z)];
            if (!id || id === 87) continue;
            const wx = baseX + x;
            const wz = baseZ + z;

            if (isWaterBlock(id)) {
              const above = getLoadedBlock(wx, y + 1, wz);
              const below = getLoadedBlock(wx, y - 1, wz);
              const heightAtCell = (sx, sz) => {
                const waterId = getLoadedBlock(sx, y, sz);
                if (!isWaterBlock(waterId)) return null;
                // Any cell in a vertical water column is full height.
                return isWaterBlock(getLoadedBlock(sx, y + 1, sz)) ? 1.0 : waterSurfaceHeight(waterId);
              };
              const cornerHeight = (cx, cz, fallback) => {
                let total = 0, count = 0;
                for (const ox of [-1, 0]) for (const oz of [-1, 0]) {
                  const value = heightAtCell(cx + ox, cz + oz);
                  if (value !== null) { total += value; count++; }
                }
                return count ? total / count : fallback;
              };
              const cornerShore = (cx, cz) => {
                let best = 0;
                for (const ox of [-1, 0]) for (const oz of [-1, 0]) {
                  const tx = cx + ox, tz = cz + oz;
                  const baseHit = isShoreObstacle(getLoadedBlock(tx, y, tz));
                  if (baseHit > 0) {
                    const tallHit = isShoreObstacle(getLoadedBlock(tx, y + 1, tz)) > 0.5 ? 1.0 : baseHit;
                    if (tallHit > best) best = tallHit;
                  }
                }
                return best;
              };
              const selfWeight = isWaterBlock(above) ? 8 : (7 - waterLevelOf(id));
              let flowX = 0, flowZ = 0;
              for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
                const nb = getLoadedBlock(wx + dx, y, wz + dz);
                let nbWeight = null;
                if (isWaterBlock(nb)) {
                  nbWeight = isWaterBlock(getLoadedBlock(wx + dx, y + 1, wz + dz)) ? 8 : (7 - waterLevelOf(nb));
                } else if (nb === 0 && (getLoadedBlock(wx + dx, y - 1, wz + dz) === 0 || isWaterBlock(getLoadedBlock(wx + dx, y - 1, wz + dz)))) {
                  nbWeight = -2;
                }
                if (nbWeight !== null) {
                  const diff = selfWeight - nbWeight;
                  if (diff !== 0) { flowX += dx * diff; flowZ += dz * diff; }
                }
              }
              const flowLen = Math.hypot(flowX, flowZ);
              if (flowLen > 0.001) {
                const strength = Math.min(1, flowLen / 3.0);
                flowX = (flowX / flowLen) * strength;
                flowZ = (flowZ / flowLen) * strength;
              }
              const fallback = isWaterBlock(above) ? 1.0 : waterSurfaceHeight(id);
              const h00 = cornerHeight(wx, wz, fallback);
              const h10 = cornerHeight(wx + 1, wz, fallback);
              const h11 = cornerHeight(wx + 1, wz + 1, fallback);
              const h01 = cornerHeight(wx, wz + 1, fallback);
              const s00 = cornerShore(wx, wz);
              const s10 = cornerShore(wx + 1, wz);
              const s11 = cornerShore(wx + 1, wz + 1);
              const s01 = cornerShore(wx, wz + 1);
              if (!isWaterBlock(above) && !isOpaque(above)) {
                // Shared, averaged corner heights let shallow water transition
                // between neighbouring levels instead of forming a staircase.
                appendWaterQuad([
                  [wx, y + h01, wz + 1], [wx + 1, y + h11, wz + 1],
                  [wx + 1, y + h10, wz], [wx, y + h00, wz]
                ], waterTileUV, [0.96, 1.0, 1.0], flowX, flowZ, [s01, s11, s10, s00], 0.0);
              }
              const isCascadeSide = (isWaterBlock(above) || below === 0 || waterLevelOf(id) > 0) ? 1.0 : 0.45;
              const sides = [
                {neighbor:getLoadedBlock(wx+1,y,wz),verts:[[wx+1,y,wz],[wx+1,y+h10,wz],[wx+1,y+h11,wz+1],[wx+1,y,wz+1]]},
                {neighbor:getLoadedBlock(wx-1,y,wz),verts:[[wx,y,wz+1],[wx,y+h01,wz+1],[wx,y+h00,wz],[wx,y,wz]]},
                {neighbor:getLoadedBlock(wx,y,wz+1),verts:[[wx+1,y,wz+1],[wx+1,y+h11,wz+1],[wx,y+h01,wz+1],[wx,y,wz+1]]},
                {neighbor:getLoadedBlock(wx,y,wz-1),verts:[[wx,y,wz],[wx,y+h00,wz],[wx+1,y+h10,wz],[wx+1,y,wz]]}
              ];
              for (const side of sides) {
                if (isOpaque(side.neighbor) || isWaterBlock(side.neighbor)) continue;
                appendWaterQuad(side.verts, waterTileUV, [0.66, 0.84, 0.96], 0.0, 0.0, [0.72, 0.44, 0.44, 0.72], isCascadeSide);
              }
              continue;
            }

            if (id === 94) {
              // Seagrass is a cluster of short, tapered fronds rooted on the seabed.
              const tileUV = blockUV(id);
              const { tint } = biomeGrassProfileAt(wx, wz);
              const frontCol = [.91 * (0.55 + 0.45 * tint[0]), 1.0 * (0.55 + 0.45 * tint[1]), .88 * (0.55 + 0.45 * tint[2])];
              const backCol = [.72 * (0.55 + 0.45 * tint[0]), .88 * (0.55 + 0.45 * tint[1]), .72 * (0.55 + 0.45 * tint[2])];
              const baseY = y + 0.015;
              const fronds = [
                [[wx+.50,baseY,wz+.50],[wx+.54,y+.54,wz+.49],[wx+.36,y+.62,wz+.48],[wx+.34,baseY,wz+.49]],
                [[wx+.50,baseY,wz+.50],[wx+.60,y+.70,wz+.54],[wx+.49,y+.78,wz+.58],[wx+.48,baseY,wz+.51]],
                [[wx+.50,baseY,wz+.50],[wx+.42,y+.66,wz+.62],[wx+.30,y+.58,wz+.58],[wx+.48,baseY,wz+.51]],
                [[wx+.50,baseY,wz+.50],[wx+.69,y+.48,wz+.43],[wx+.58,y+.58,wz+.38],[wx+.49,baseY,wz+.49]]
              ];
              for (const frond of fronds) {
                appendQuad(positions,colors,uvs,frond,tileUV,frontCol);
                appendQuad(positions,colors,uvs,[frond[1],frond[0],frond[3],frond[2]],tileUV,backCol);
              }
              continue;
            }

            if (id === 95) {
              // Kelp is a slender, gently bending two-ribbon stalk. Stacked
              // segments join into a continuous column instead of cube faces.
              const tileUV = blockUV(id);
              const { tint } = biomeGrassProfileAt(wx, wz);
              const frontCol = [.78 * (0.58 + 0.42 * tint[0]), 1.0 * (0.58 + 0.42 * tint[1]), .78 * (0.58 + 0.42 * tint[2])];
              const backCol = [.58 * (0.58 + 0.42 * tint[0]), .82 * (0.58 + 0.42 * tint[1]), .62 * (0.58 + 0.42 * tint[2])];
              const baseY = y + .005;
              const topY = y + .995;
              const phase = hash2(wx,wz,seed ^ 0x95a1) * Math.PI * 2;
              const bendX = Math.sin(y * .58 + phase) * .045;
              const bendZ = Math.cos(y * .52 + phase) * .045;
              const width = .105;
              const ribbonA = [
                [wx+.5-width,baseY,wz+.5],
                [wx+.5+width,baseY,wz+.5],
                [wx+.5+width+bendX,topY,wz+.5+bendZ],
                [wx+.5-width+bendX,topY,wz+.5+bendZ]
              ];
              const ribbonB = [
                [wx+.5,baseY,wz+.5-width],
                [wx+.5,baseY,wz+.5+width],
                [wx+.5+bendX,topY,wz+.5+width+bendZ],
                [wx+.5+bendX,topY,wz+.5-width+bendZ]
              ];
              for (const ribbon of [ribbonA,ribbonB]) {
                appendQuad(positions,colors,uvs,ribbon,tileUV,frontCol);
                appendQuad(positions,colors,uvs,[ribbon[1],ribbon[0],ribbon[3],ribbon[2]],tileUV,backCol);
              }
              continue;
            }

            if (id === 142) {
              appendMeshBox(wx,y,wz,.04,.025,.04,.96,.075,.96,142,positions,colors,uvs);
              continue;
            }

            if (id === 171 || id === 172) {
              appendMeshBox(wx, y, wz, 0, 0, 0, 1, 0.9375, 1, id, positions, colors, uvs);
              continue;
            }

            if (id === 181) {
              appendMeshBox(wx, y, wz, 0.0625, 0, 0.0625, 0.9375, 0.875, 0.9375, 181, positions, colors, uvs);
              continue;
            }

            if (id === 129) {
              // Pink petals are a thin, alpha-cut scatter on top of grass,
              // rather than a full-height block buried in the terrain layer.
              const petalUV=blockUV(id),py=y+0.018;
              appendQuad(positions,colors,uvs,[
                [wx,py,wz+1],[wx+1,py,wz+1],[wx+1,py,wz],[wx,py,wz]
              ],petalUV,[1.0,0.96,1.0]);
              continue;
            }

            if (BLOCKS[id] && BLOCKS[id].model === 'plant') {
              const tileUV=blockUV(id),yBase=y+0.001;
              const yTop = (id === 173 || id === 177) ? y + 0.36
                : (id === 174 || id === 178) ? y + 0.56
                : (id === 175 || id === 179) ? y + 0.78
                : (id === 176 || id === 180) ? y + 0.94
                : y + 0.96;
              const grassTint = (id === 136 || id === 137) ? biomeGrassProfileAt(wx, wz).tint : null;
              const frontCol = grassTint ? [.96*grassTint[0], 1.0*grassTint[1], .92*grassTint[2]] : [.96,1.0,.92];
              const backCol = grassTint ? [.76*grassTint[0], .86*grassTint[1], .72*grassTint[2]] : [.76,.86,.72];
              const planes=[
                [[wx+.13,yBase,wz+.13],[wx+.87,yBase,wz+.87],[wx+.87,yTop,wz+.87],[wx+.13,yTop,wz+.13]],
                [[wx+.87,yBase,wz+.13],[wx+.13,yBase,wz+.87],[wx+.13,yTop,wz+.87],[wx+.87,yTop,wz+.13]]
              ];
              for(const plane of planes){
                appendQuad(positions,colors,uvs,plane,tileUV,frontCol);
                appendQuad(positions,colors,uvs,[plane[1],plane[0],plane[3],plane[2]],tileUV,backCol);
              }
              continue;
            }

            if (id === 110 || id === 132) {
              // Render the complete two-block door from its lower state cell.
              // The upper cell stores the paired state and is skipped below.
              if (id === 110) appendMeshBox(wx,y,wz,.06,0,.46,.94,2,.54,110,positions,colors,uvs);
              else appendMeshBox(wx,y,wz,.46,0,.46,.54,2,.54,132,positions,colors,uvs);
              continue;
            }
            if (id === 131 || id === 133) continue;

            if (id === 12) {
              // Multi-part carved torch: floor torches sit flush with an iron base collar;
              // wall torches mount into a forged iron wall sconce and angle cleanly outward.
              const solid = blockId => !!(BLOCKS[blockId] && BLOCKS[blockId].solid);
              let tiltX = 0, tiltZ = 0, wallSide = '';
              if (!solid(getLoadedBlock(wx, y - 1, wz))) {
                if (solid(getLoadedBlock(wx + 1, y, wz))) { tiltZ = 0.36; wallSide = '+x'; }
                else if (solid(getLoadedBlock(wx - 1, y, wz))) { tiltZ = -0.36; wallSide = '-x'; }
                else if (solid(getLoadedBlock(wx, y, wz + 1))) { tiltX = -0.36; wallSide = '+z'; }
                else if (solid(getLoadedBlock(wx, y, wz - 1))) { tiltX = 0.36; wallSide = '-z'; }
              }
              if (wallSide) {
                if (wallSide === '+x') {
                  appendMeshBox(wx, y, wz, [.93,.20,.41,1.00,.44,.59], 103, positions, colors, uvs);
                  appendMeshBox(wx, y, wz, [.80,.24,.455,.94,.32,.545], 103, positions, colors, uvs);
                  appendTorchBox(wx, y, wz, [.77,.24,.455,.855,.78,.545], FACE_TILES.TORCH_WOOD, positions, colors, uvs, tiltX, tiltZ, .812, .25, .50);
                  appendTorchBox(wx, y, wz, [.75,.64,.435,.875,.71,.565], 103, positions, colors, uvs, tiltX, tiltZ, .812, .25, .50);
                  appendTorchBox(wx, y, wz, [.745,.71,.43,.88,.825,.57], FACE_TILES.TORCH_EMBER, positions, colors, uvs, tiltX, tiltZ, .812, .25, .50);
                  appendTorchBox(wx, y, wz, [.765,.82,.45,.86,.865,.55], FACE_TILES.TORCH_FLAME, positions, colors, uvs, tiltX, tiltZ, .812, .25, .50);
                } else if (wallSide === '-x') {
                  appendMeshBox(wx, y, wz, [.00,.20,.41,.07,.44,.59], 103, positions, colors, uvs);
                  appendMeshBox(wx, y, wz, [.06,.24,.455,.20,.32,.545], 103, positions, colors, uvs);
                  appendTorchBox(wx, y, wz, [.145,.24,.455,.23,.78,.545], FACE_TILES.TORCH_WOOD, positions, colors, uvs, tiltX, tiltZ, .188, .25, .50);
                  appendTorchBox(wx, y, wz, [.125,.64,.435,.25,.71,.565], 103, positions, colors, uvs, tiltX, tiltZ, .188, .25, .50);
                  appendTorchBox(wx, y, wz, [.12,.71,.43,.255,.825,.57], FACE_TILES.TORCH_EMBER, positions, colors, uvs, tiltX, tiltZ, .188, .25, .50);
                  appendTorchBox(wx, y, wz, [.14,.82,.45,.235,.865,.55], FACE_TILES.TORCH_FLAME, positions, colors, uvs, tiltX, tiltZ, .188, .25, .50);
                } else if (wallSide === '+z') {
                  appendMeshBox(wx, y, wz, [.41,.20,.93,.59,.44,1.00], 103, positions, colors, uvs);
                  appendMeshBox(wx, y, wz, [.455,.24,.80,.545,.32,.94], 103, positions, colors, uvs);
                  appendTorchBox(wx, y, wz, [.455,.24,.77,.545,.78,.855], FACE_TILES.TORCH_WOOD, positions, colors, uvs, tiltX, tiltZ, .50, .25, .812);
                  appendTorchBox(wx, y, wz, [.435,.64,.75,.565,.71,.875], 103, positions, colors, uvs, tiltX, tiltZ, .50, .25, .812);
                  appendTorchBox(wx, y, wz, [.43,.71,.745,.57,.825,.88], FACE_TILES.TORCH_EMBER, positions, colors, uvs, tiltX, tiltZ, .50, .25, .812);
                  appendTorchBox(wx, y, wz, [.45,.82,.765,.55,.865,.86], FACE_TILES.TORCH_FLAME, positions, colors, uvs, tiltX, tiltZ, .50, .25, .812);
                } else {
                  appendMeshBox(wx, y, wz, [.41,.20,.00,.59,.44,.07], 103, positions, colors, uvs);
                  appendMeshBox(wx, y, wz, [.455,.24,.06,.545,.32,.20], 103, positions, colors, uvs);
                  appendTorchBox(wx, y, wz, [.455,.24,.145,.545,.78,.23], FACE_TILES.TORCH_WOOD, positions, colors, uvs, tiltX, tiltZ, .50, .25, .188);
                  appendTorchBox(wx, y, wz, [.435,.64,.125,.565,.71,.25], 103, positions, colors, uvs, tiltX, tiltZ, .50, .25, .188);
                  appendTorchBox(wx, y, wz, [.43,.71,.12,.57,.825,.255], FACE_TILES.TORCH_EMBER, positions, colors, uvs, tiltX, tiltZ, .50, .25, .188);
                  appendTorchBox(wx, y, wz, [.45,.82,.14,.55,.865,.235], FACE_TILES.TORCH_FLAME, positions, colors, uvs, tiltX, tiltZ, .50, .25, .188);
                }
              } else {
                appendMeshBox(wx, y, wz, [.435,.00,.435,.565,.06,.565], 103, positions, colors, uvs);
                appendMeshBox(wx, y, wz, [.456,.06,.456,.544,.58,.544], FACE_TILES.TORCH_WOOD, positions, colors, uvs);
                appendMeshBox(wx, y, wz, [.435,.56,.435,.565,.635,.565], 103, positions, colors, uvs);
                appendMeshBox(wx, y, wz, [.43,.635,.43,.57,.755,.57], FACE_TILES.TORCH_EMBER, positions, colors, uvs);
                appendMeshBox(wx, y, wz, [.452,.755,.452,.548,.80,.548], FACE_TILES.TORCH_FLAME, positions, colors, uvs);
              }
              continue;
            }

            if (id === 154) {
              // Campfire: cobblestone rim, glowing coal hearth, and crossed split logs
              appendMeshBox(wx, y, wz, .08, .00, .08, .92, .08, .92, 10, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .22, .05, .22, .78, .16, .78, FACE_TILES.CAMPFIRE_EMBER, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .08, .08, .16, .92, .27, .36, 154, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .08, .08, .64, .92, .27, .84, 154, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .16, .20, .08, .36, .40, .92, 154, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .64, .20, .08, .84, .40, .92, 154, positions, colors, uvs);
              continue;
            }

            if (id === 102) {
              // Hanging lantern: compact metal cage around a warm glass core.
              appendMeshBox(wx, y, wz, .46,.82,.46,.54,.91,.54, 103, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .31,.29,.31,.69,.72,.69, 102, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .25,.35,.25,.75,.66,.75, 114, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .38,.24,.38,.62,.31,.62, 103, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .38,.69,.38,.62,.76,.62, 103, positions, colors, uvs);
              continue;
            }

            if (id === 124) {
              // Hanging glow berries: thin vine, small leaves and bright berries.
              appendMeshBox(wx, y, wz, .47,.20,.47,.53,1.00,.53, 123, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .25,.60,.28,.46,.66,.42, 128, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .54,.35,.55,.72,.41,.69, 124, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .35,.12,.33,.48,.25,.46, 124, positions, colors, uvs);
              continue;
            }

            if (id === 126) {
              const aboveId = getLoadedBlock(wx, y + 1, wz);
              const belowId = getLoadedBlock(wx, y - 1, wz);
              const attachedToCeiling = !!(BLOCKS[aboveId] && BLOCKS[aboveId].solid);
              const attachedToFloor = !!(BLOCKS[belowId] && BLOCKS[belowId].solid);

              // Render only the segment touching the supporting stone. The
              // remaining contiguous ID-126 cells form the length of one spike.
              if (!attachedToCeiling && !attachedToFloor) continue;
              const hanging = attachedToCeiling && !attachedToFloor;
              const length = (() => {
                let count = 1;
                if (hanging) {
                  while (count < 4 && getLoadedBlock(wx, y - count, wz) === 126) count++;
                } else {
                  while (count < 4 && getLoadedBlock(wx, y + count, wz) === 126) count++;
                }
                return count;
              })();

              const dripUV = blockUV(126);
              const centerX = wx + 0.5, centerZ = wz + 0.5;
              const baseY = hanging ? y + 1 : y;
              const tipY = hanging ? y - length + 1 : y + length;
              const middleY = baseY + (tipY - baseY) * 0.56;
              const rings = [
                { y: baseY, r: 0.32 },
                { y: middleY, r: 0.135 },
                { y: tipY, r: 0.018 }
              ];
              const dripShade = [0.88, 0.88, 0.88];
              const sides = 6;
              for (let segment = 0; segment < 2; segment++) {
                const lower = rings[segment], upper = rings[segment + 1];
                for (let side = 0; side < sides; side++) {
                  const next = (side + 1) % sides;
                  const a0 = side / sides * Math.PI * 2;
                  const a1 = next / sides * Math.PI * 2;
                  const lowerA = [centerX + Math.cos(a0) * lower.r, lower.y, centerZ + Math.sin(a0) * lower.r];
                  const lowerB = [centerX + Math.cos(a1) * lower.r, lower.y, centerZ + Math.sin(a1) * lower.r];
                  const upperB = [centerX + Math.cos(a1) * upper.r, upper.y, centerZ + Math.sin(a1) * upper.r];
                  const upperA = [centerX + Math.cos(a0) * upper.r, upper.y, centerZ + Math.sin(a0) * upper.r];
                  // Reverse the ring order so computed normals face outwards.
                  appendQuad(positions, colors, uvs,
                    [lowerB, lowerA, upperA, upperB], dripUV, dripShade);
                }
              }
              continue;
            }


            if (id === 129) {
              // Small petals sit just above the ground and do not block movement.
              appendMeshBox(wx, y, wz, .15,.015,.22,.46,.075,.39, 129, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .42,.015,.30,.76,.075,.48, 129, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .30,.015,.55,.60,.075,.79, 129, positions, colors, uvs);
              continue;
            }

            if (id === 57) {
              // Beds are low-profile furniture rather than full cubes.
              appendMeshBox(wx, y, wz, .09,.09,.08,.91,.25,.92, 9, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .07,.25,.06,.93,.49,.94, 57, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .09,.48,.08,.91,.61,.31, 70, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .10,0,.10,.23,.12,.23, 9, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .77,0,.10,.90,.12,.23, 9, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .10,0,.77,.23,.12,.90, 9, positions, colors, uvs);
              appendMeshBox(wx, y, wz, .77,0,.77,.90,.12,.90, 9, positions, colors, uvs);
              continue;
            }

            if (id === 87) {
              // Single consistent cloud volume; hide faces shared with adjacent
              // cloud cells so connected banks have no overlapping inner shells.
              const cloudUV = blockUV(87);
              for (let f = 0; f < FACE_DATA.length; f++) {
                const face = FACE_DATA[f];
                const neighbor = getLoadedBlock(wx + face.d[0], y + face.d[1], wz + face.d[2]);
                if (neighbor === 87) continue;
                // Full connected cells across three possible heights make the
                // cloud bank volumetric; only its outer silhouette is rendered.
                const cloudTint = f === 2 ? [1.0, 1.0, 1.0] : [0.90, 0.95, 1.0];
                for (let i = 0; i < 6; i++) {
                  const corner = order[i];
                  const v = face.v[corner];
                  const uv = cloudUV[corner];
                  positions.push(wx + v[0], y + v[1], wz + v[2]);
                  colors.push(cloudTint[0], cloudTint[1], cloudTint[2]);
                  uvs.push(uv[0], uv[1]);
                }
              }
              continue;
            }

            const oreGlowStart = isOreBlock(id) ? positions.length : -1;
            const isGlass = id === 11;
            const targetPositions = isGlass ? glassPositions : positions;
            const targetColors = isGlass ? glassColors : colors;
            const targetUVs = isGlass ? glassUVs : uvs;
            const snowTop = id === 1 && getLoadedBlock(wx, y + 1, wz) === 28;
            const grassSideTile = (id === 1 && !snowTop) ? biomeGrassProfileAt(wx, wz).sideTile : FACE_TILES.GRASS_SIDE;
            for (let f = 0; f < FACE_DATA.length; f++) {
              const face = FACE_DATA[f];
              const neighbor = getLoadedBlock(wx + face.d[0], y + face.d[1], wz + face.d[2]);
              // Cut-out foliage must not hide an opaque neighbour: the alpha gaps
              // in a leaf tile would otherwise expose the missing face behind it.
              // Connected leaf clusters still cull their shared internal faces.
              if (isOpaque(neighbor) || neighbor === 87 ||
                  (isLeafBlock(id) && isLeafBlock(neighbor)) ||
                  (isGlass && neighbor === 11)) continue;
              const tileUV = blockFaceUV(id, f, snowTop, grassSideTile);
              const color = isGlass ? [0.92, 0.98, 1.0] : faceColor(id, face.s, wx, y, wz, f);
              for (let i = 0; i < 6; i++) {
                const corner = order[i];
                const v = face.v[corner];
                const uv = tileUV[corner];
                const ao = voxelCornerAO(wx, y, wz, face, v);
                targetPositions.push(wx + v[0], y + v[1], wz + v[2]);
                targetColors.push(color[0] * ao, color[1] * ao, color[2] * ao);
                targetUVs.push(uv[0], uv[1]);
              }
            }
            if (oreGlowStart >= 0) {
              for (let j = oreGlowStart; j < positions.length; j++) oreGlowPositions.push(positions[j]);
              const uvStart = (oreGlowStart / 3) * 2;
              for (let j = uvStart; j < uvs.length; j++) oreGlowUVs.push(uvs[j]);
            }
          }
        }
      }

      build.nextY = sliceEndY + 1;
      if (build.nextY <= WORLD_MAX_Y) return false;

      // Keep the previous GPU mesh visible if edits occurred during this build.
      // Discard the mixed snapshot and queue one clean rebuild.
      if (build.stale) {
        chunk.meshBuild = null;
        chunk.needsMesh = true;
        return false;
      }

      threeRenderer.syncChunkMesh(chunk, positions, colors, uvs, waterPositions, waterColors, waterUVs,
        glassPositions, glassColors, glassUVs, oreGlowPositions, oreGlowUVs, build.waterFlowData);
      chunk.threeSynced = true;
      chunk.vertexCount = positions.length / 3;
      chunk.waterVertexCount = waterPositions.length / 3;
      chunk.meshBuild = null;
      chunk.needsMesh = false;
      chunk.meshUrgent = false;
      seedRenderedChunkWater(chunk);
      return true;
    }

    // Candidate offsets are immutable for a given render radius. Building and
    // sorting ~900 objects every 75 ms starved entity updates and new chunks.
    let cachedChunkOffsetRadius = -1;
    let cachedChunkOffsets = [];
    function getChunkCandidateOffsets(radius) {
      if (cachedChunkOffsetRadius === radius) return cachedChunkOffsets;
      const offsets = [];
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const distanceSq = dx * dx + dz * dz;
          if (distanceSq <= radius * radius + 2) offsets.push({ dx, dz, distanceSq });
        }
      }
      offsets.sort((a, b) => a.distanceSq - b.distanceSq);
      cachedChunkOffsetRadius = radius;
      cachedChunkOffsets = offsets;
      return cachedChunkOffsets;
    }

    // Mesh work is sliced vertically, so advance one mesh slice every frame.
    // Previously this only ran with the 110 ms chunk-generation timer, stretching
    // a seven-slice mesh into nearly a second even when the GPU was idle.
    function prepareChunkMeshes() {
      if (!threeRendererActive || !threeRenderer || chunkWorkScale < 0.60) return;
      const pcx = floorDiv(Math.floor(player.x), CHUNK_SIZE);
      const pcz = floorDiv(Math.floor(player.z), CHUNK_SIZE);
      const maxDistanceSq = (renderDistance + 1) * (renderDistance + 1);
      let urgentChunk = null;
      let urgentDistanceSq = Infinity;
      let nearestChunk = null;
      let nearestDistanceSq = Infinity;

      for (const chunk of chunks.values()) {
        if (!chunk.needsMesh || !chunk.generationComplete) continue;
        const dx = chunk.cx - pcx, dz = chunk.cz - pcz;
        const distanceSq = dx * dx + dz * dz;
        if (distanceSq > maxDistanceSq + 2) continue;
        if (chunk.meshUrgent && distanceSq < urgentDistanceSq) {
          urgentChunk = chunk;
          urgentDistanceSq = distanceSq;
        }
        if (distanceSq < nearestDistanceSq) {
          nearestChunk = chunk;
          nearestDistanceSq = distanceSq;
        }
      }

      const target = urgentChunk || nearestChunk;
      if (target) rebuildChunkMesh(target);
    }

    function prepareVisibleChunks() {
      const pcx = floorDiv(Math.floor(player.x), CHUNK_SIZE);
      const pcz = floorDiv(Math.floor(player.z), CHUNK_SIZE);
      const preloadRadius = Math.min(17, renderDistance + 1);
      const candidates = getChunkCandidateOffsets(preloadRadius);

      // Chunk shells enter a small queue immediately; terrain content is filled
      // in frame-sized slices. Back-pressure keeps unfinished chunks from piling up.
      let generationBudget = 4;

      // Generate the player's current chunk first. It is the only terrain the
      // player must have immediately underfoot before nearby rings can stream.

      if (generationBudget > 0 && !chunks.has(key2(pcx, pcz))) {
        getChunk(pcx, pcz);
        generationBudget--;
      }

      // Warm the next chunk in the direction of travel first, then fall back
      // to the cached nearest-first ring around the player.
      if (generationBudget > 0) {
        const leadCx = pcx + Math.round(chunkTravelX);
        const leadCz = pcz + Math.round(chunkTravelZ);
        if (leadCx !== pcx || leadCz !== pcz) {
          const leadKey = key2(leadCx, leadCz);
          if (!chunks.has(leadKey)) {
            getChunk(leadCx, leadCz);
            generationBudget--;
          }
        }
      }

      for (const entry of candidates) {
        const cx = pcx + entry.dx, cz = pcz + entry.dz;
        const key = key2(cx, cz);
        if (!chunks.has(key) && generationBudget > 0) {
          getChunk(cx, cz);
          generationBudget--;
        }
        if (generationBudget <= 0) break;
      }

      // Keep the current view plus a small travel buffer. This cap protects
      // memory during long exploration while allowing the preload ring to fill.
      const cacheLimit = Math.max(100, Math.min(1100, Math.ceil(Math.PI * (renderDistance + 1) * (renderDistance + 1)) + 100));
      if (chunks.size > cacheLimit) {
        for (const [key, chunk] of chunks) {
          if (Math.abs(chunk.cx - pcx) > renderDistance + 1 || Math.abs(chunk.cz - pcz) > renderDistance + 1) {
            if (threeRenderer) threeRenderer.removeChunk(chunk.cx, chunk.cz);
            chunks.delete(key);
            lightSourcesByChunk.delete(key);
            localLightCacheDirty = true;
          }
        }
      }
    }
    function getDirection() {
      const cp = Math.cos(pitch);
      return [Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    }

    function rayAabbHit(origin, dir, min, max) {
      let near = -Infinity, far = Infinity;
      let hitNormal = { x: 0, y: 0, z: 0 };
      for (const axis of ['x', 'y', 'z']) {
        const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
        const direction = dir[index];
        if (Math.abs(direction) < 1e-9) {
          if (origin[axis] < min[axis] || origin[axis] > max[axis]) return null;
          continue;
        }
        let entry, exit, entryNormal;
        if (direction > 0) {
          entry = (min[axis] - origin[axis]) / direction;
          exit = (max[axis] - origin[axis]) / direction;
          entryNormal = -1;
        } else {
          entry = (max[axis] - origin[axis]) / direction;
          exit = (min[axis] - origin[axis]) / direction;
          entryNormal = 1;
        }
        if (entry > near) {
          near = entry;
          hitNormal = { x: 0, y: 0, z: 0 };
          hitNormal[axis] = entryNormal;
        }
        far = Math.min(far, exit);
        if (near > far) return null;
      }
      if (far < 0) return null;
      if (near < 0) {
        const dominant = Math.abs(dir[0]) >= Math.abs(dir[1]) && Math.abs(dir[0]) >= Math.abs(dir[2])
          ? 0 : Math.abs(dir[1]) >= Math.abs(dir[2]) ? 1 : 2;
        hitNormal = { x: 0, y: 0, z: 0 };
        hitNormal[dominant] = dir[dominant] > 0 ? -1 : 1;
      }
      return { distance: Math.max(0, near), normal: hitNormal };
    }

    function raycast(maxDistance, includeWater = false) {
      const dir = getDirection();
      const epsilon = 1e-7;
      const startCell = (value, direction) => {
        const floor = Math.floor(value);
        return direction < 0 && Math.abs(value - floor) < epsilon ? floor - 1 : floor;
      };
      let x = startCell(camera.x, dir[0]);
      let y = startCell(camera.y, dir[1]);
      let z = startCell(camera.z, dir[2]);
      const stepX = dir[0] >= 0 ? 1 : -1;
      const stepY = dir[1] >= 0 ? 1 : -1;
      const stepZ = dir[2] >= 0 ? 1 : -1;
      const deltaX = Math.abs(dir[0]) < epsilon ? Infinity : Math.abs(1 / dir[0]);
      const deltaY = Math.abs(dir[1]) < epsilon ? Infinity : Math.abs(1 / dir[1]);
      const deltaZ = Math.abs(dir[2]) < epsilon ? Infinity : Math.abs(1 / dir[2]);
      let maxX = dir[0] > epsilon ? (x + 1 - camera.x) * deltaX : dir[0] < -epsilon ? (camera.x - x) * deltaX : Infinity;
      let maxY = dir[1] > epsilon ? (y + 1 - camera.y) * deltaY : dir[1] < -epsilon ? (camera.y - y) * deltaY : Infinity;
      let maxZ = dir[2] > epsilon ? (z + 1 - camera.z) * deltaZ : dir[2] < -epsilon ? (camera.z - z) * deltaZ : Infinity;
      let distance = 0;
      let normal = { x: 0, y: 0, z: 0 };
      const maxSteps = Math.ceil(maxDistance * (Math.abs(dir[0]) + Math.abs(dir[1]) + Math.abs(dir[2]))) + 8;

      for (let step = 0; step < maxSteps && distance <= maxDistance + epsilon; step++) {
        const id = getLoadedBlock(x, y, z);
        if (id && (includeWater || !isWaterBlock(id))) {
          let hitNormal = normal;
          if (id === 57) {
            const bedHit = rayAabbHit(camera, dir,
              { x: x + 0.04, y, z: z + 0.04 },
              { x: x + 0.96, y: y + 0.62, z: z + 0.96 });
            if (bedHit && bedHit.distance <= maxDistance) {
              hitNormal = bedHit.normal;
              return {
                x, y, z,
                px: x + hitNormal.x, py: y + hitNormal.y, pz: z + hitNormal.z,
                nx: hitNormal.x, ny: hitNormal.y, nz: hitNormal.z,
                id, distance: bedHit.distance
              };
            }
            // Continue if the ray passed through the empty space above a bed.
          } else {
            if (!hitNormal.x && !hitNormal.y && !hitNormal.z) {
              const dominant = Math.abs(dir[0]) >= Math.abs(dir[1]) && Math.abs(dir[0]) >= Math.abs(dir[2])
                ? 0 : Math.abs(dir[1]) >= Math.abs(dir[2]) ? 1 : 2;
              hitNormal = { x: 0, y: 0, z: 0 };
              hitNormal[dominant] = dir[dominant] > 0 ? -1 : 1;
            }
            return {
              x, y, z,
              px: x + hitNormal.x, py: y + hitNormal.y, pz: z + hitNormal.z,
              nx: hitNormal.x, ny: hitNormal.y, nz: hitNormal.z,
              id, distance
            };
          }
        }
        const nextDistance = Math.min(maxX, maxY, maxZ);
        if (!Number.isFinite(nextDistance) || nextDistance > maxDistance + epsilon) break;
        // Step tied axes together to avoid selecting blocks touched only at a corner.
        const crossX = Math.abs(maxX - nextDistance) <= epsilon;
        const crossY = Math.abs(maxY - nextDistance) <= epsilon;
        const crossZ = Math.abs(maxZ - nextDistance) <= epsilon;
        const axes = [];
        if (crossX) axes.push(0);
        if (crossY) axes.push(1);
        if (crossZ) axes.push(2);
        let faceAxis = axes[0];
        for (const axis of axes) if (Math.abs(dir[axis]) > Math.abs(dir[faceAxis])) faceAxis = axis;
        if (crossX) { x += stepX; maxX += deltaX; }
        if (crossY) { y += stepY; maxY += deltaY; }
        if (crossZ) { z += stepZ; maxZ += deltaZ; }
        normal = { x: 0, y: 0, z: 0 };
        normal[faceAxis === 0 ? 'x' : faceAxis === 1 ? 'y' : 'z'] =
          faceAxis === 0 ? -stepX : faceAxis === 1 ? -stepY : -stepZ;
        distance = nextDistance;
      }
      return null;
    }

    function itemMaxStack(id) {
      if (id === 134 || id === 135) return 16;
      return isUnstackable(id) ? 1 : 64;
    }

    function addItem(id, amount) {
      if (!id || amount <= 0 || mode === 'creative') return;
      let remaining = amount;
      const maxStack = itemMaxStack(id);
      for (let i = 0; i < inventory.length && remaining > 0; i++) {
        if (inventory[i].id === id && inventory[i].count < maxStack) {
          const take = Math.min(maxStack - inventory[i].count, remaining);
          inventory[i].count += take;
          remaining -= take;
        }
      }
      for (let i = 0; i < inventory.length && remaining > 0; i++) {
        if (inventory[i].id === 0 || inventory[i].count <= 0) {
          const take = Math.min(maxStack, remaining);
          inventory[i] = { id, count: take };
          remaining -= take;
        }
      }
      updateUI();
      if (inventoryOpen) populateRecipes();
      scheduleSave();
      if (remaining > 0) showMessage('Inventory full');
      return remaining === 0;
    }

    function spawnItemDrop(id, amount, x = player.x, y = player.y + 0.35, z = player.z, networkId = null) {
      if (!id || amount <= 0 || !BLOCKS[id]) return null;
      const drop = { uid: networkId || ('drop-' + String(options.localPlayerId || 'local') + '-' + Date.now().toString(36) + '-' + (++dropSequence).toString(36)), id, count: Math.min(64, amount),
        x: Number(x), y: Number(y), z: Number(z), vx: (Math.random() - .5) * 1.8, vy: 2.2, vz: (Math.random() - .5) * 1.8, age: 0 };
      itemDrops.push(drop);
      if (typeof options.onItemDrop === 'function' && !networkId) { try { options.onItemDrop({ uid: drop.uid, id: drop.id, count: drop.count, x: drop.x, y: drop.y, z: drop.z }); } catch (_) {} }
      return drop;
    }
    function dropSelectedItem(dropStack = false) {
      if (paused || inventoryOpen || dead) return false;
      const slot = inventory[selectedSlot];
      if (!slot || !slot.id || slot.count <= 0 || !BLOCKS[slot.id]) {
        showMessage('Nothing to drop');
        return false;
      }
      const id = slot.id;
      const amount = dropStack ? slot.count : 1;
      const direction = getDirection();
      const drop = spawnItemDrop(id, amount,
        player.x + direction[0] * 1.9,
        player.y + 0.85,
        player.z + direction[2] * 1.9);
      if (!drop) return false;
      slot.count -= amount;
      if (slot.count <= 0) inventory[selectedSlot] = { id: 0, count: 0 };
      updateUI();
      if (inventoryOpen) populateRecipes();
      scheduleSave();
      playSound('pickup', id);
      showMessage('Dropped ' + amount + ' × ' + BLOCKS[id].name);
      return true;
    }

    function setRemoteItemDrop(drop) {
      if (!drop || !drop.uid || !Number.isFinite(Number(drop.id))) return;
      if (itemDrops.some(d => d.uid === String(drop.uid))) return;
      spawnItemDrop(Number(drop.id), Math.max(1, Math.min(64, Number(drop.count) || 1)), Number(drop.x) || 0, Number(drop.y) || 0, Number(drop.z) || 0, String(drop.uid));
    }
    function removeItemDrop(uid) { itemDrops = itemDrops.filter(d => d.uid !== String(uid)); }
    function addDroppedItems(id, amount) {
      if (mode !== 'creative') return addItem(id, amount);
      if (!BLOCKS[id] || amount <= 0) return false;
      let remaining = Math.floor(amount);
      const maxStack = itemMaxStack(id);
      for (const slot of inventory) {
        if (slot.id === id && slot.count < maxStack && remaining > 0) {
          const take = Math.min(maxStack - slot.count, remaining);
          slot.count += take;
          remaining -= take;
        }
      }
      for (const slot of inventory) {
        if ((!slot.id || slot.count <= 0) && remaining > 0) {
          const take = Math.min(maxStack, remaining);
          slot.id = id;
          slot.count = take;
          remaining -= take;
        }
      }
      updateUI();
      if (inventoryOpen) populateRecipes();
      scheduleSave();
      return remaining === 0;
    }

    function confirmItemPickup(uid) {
      const index = itemDrops.findIndex(d => d.uid === String(uid));
      if (index < 0) return false;
      const d = itemDrops[index];
      if (!canAddItem(d.id, d.count) || !addDroppedItems(d.id, d.count)) { d.pending = false; return false; }
      playSound('pickup', d.id); itemDrops.splice(index, 1); return true;
    }
    function denyItemPickup(uid) { const d = itemDrops.find(entry => entry.uid === String(uid)); if (d) d.pending = false; }
    function updateItemDrops(dt) {
      for (let i = itemDrops.length - 1; i >= 0; i--) {
        const d = itemDrops[i]; d.age += dt;
        const dropFlow = getWaterFlowAt(d.x, d.y, d.z);
        if (dropFlow.inWater) {
          d.vx += dropFlow.fx * 4.2 * dt;
          d.vz += dropFlow.fz * 4.2 * dt;
          d.vy = Math.max(-1.8, d.vy + (1.6 + dropFlow.fy * 2.2) * dt);
        } else {
          d.vy -= 9.8 * dt;
        }
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        const floor = Math.floor(d.y - .12);
        const floorBlock = getLoadedBlock(Math.floor(d.x), floor, Math.floor(d.z));
        if (d.y < floor + 1.12 && floorBlock !== AIR && !isWaterBlock(floorBlock)) { d.y = floor + 1.12; d.vy = 0; d.vx *= .72; d.vz *= .72; }
        d.vx *= Math.max(0, 1 - dt * (dropFlow.inWater ? 1.4 : 2.5)); d.vz *= Math.max(0, 1 - dt * (dropFlow.inWater ? 1.4 : 2.5));
        // Compare against the player's full standing volume; bouncing drops often sit
        // above the feet, outside the previous feet-to-feet pickup test.
        const pickupDx = d.x - player.x, pickupDz = d.z - player.z;
        const pickupDy = d.y - (player.y + player.height * 0.52);
        if (!d.pending && d.age > 1.0 && pickupDx * pickupDx + pickupDz * pickupDz < 1.55 * 1.55 && Math.abs(pickupDy) < 1.65) {
          if (canAddItem(d.id, d.count)) {
            if (typeof options.onItemPickup === 'function') {
              d.pending = true;
              try { options.onItemPickup({ uid:d.uid }); } catch (_) { d.pending = false; }
            } else if (addDroppedItems(d.id, d.count)) { playSound('pickup', d.id); itemDrops.splice(i,1); }
          }
        }
        if (d.age > 600) itemDrops.splice(i,1);
      }
    }

    function countItems(id) {
      return inventory.reduce((total, slot) => total + (slot.id === id ? slot.count : 0), 0);
    }

    function canAddItem(id, amount) {
      if (!BLOCKS[id] || !Number.isFinite(amount) || amount <= 0) return false;
      const maxStack = itemMaxStack(id);
      let capacity = 0;
      for (const slot of inventory) {
        if (slot.id === id) capacity += Math.max(0, maxStack - slot.count);
        else if (!slot.id || slot.count <= 0) capacity += maxStack;
      }
      return capacity >= amount;
    }

    function removeItems(id, amount) {
      amount = Math.floor(Number(amount));
      if (!Number.isInteger(id) || amount <= 0 || countItems(id) < amount) return false;
      let remaining = amount;
      for (const slot of inventory) {
        if (slot.id !== id || remaining <= 0) continue;
        const take = Math.min(slot.count, remaining);
        slot.count -= take;
        remaining -= take;
        if (slot.count <= 0) { slot.id = 0; slot.count = 0; }
      }
      updateUI();
      if (inventoryOpen) populateRecipes();
      scheduleSave();
      return remaining === 0;
    }

    function canAddItems(items) {
      if (!Array.isArray(items)) return false;
      const simulated = inventory.map(slot => ({ id: slot.id, count: slot.count }));
      for (const pair of items) {
        const id = Number(pair && pair[0]);
        let remaining = Math.floor(Number(pair && pair[1]));
        if (!BLOCKS[id] || remaining <= 0) return false;
        const maxStack = itemMaxStack(id);
        for (const slot of simulated) {
          if (slot.id === id && slot.count < maxStack && remaining > 0) {
            const take = Math.min(maxStack - slot.count, remaining);
            slot.count += take;
            remaining -= take;
          }
        }
        for (const slot of simulated) {
          if ((!slot.id || slot.count <= 0) && remaining > 0) {
            const take = Math.min(maxStack, remaining);
            slot.id = id;
            slot.count = take;
            remaining -= take;
          }
        }
        if (remaining > 0) return false;
      }
      return true;
    }

    const FOOD_VALUES = { 22: 3, 23: 3, 24: 2, 38: 6, 39: 7, 40: 6, 162: 8, 188: 5, 189: 3 };
    let eatState = null;
    function eatSelectedFood() {
      if (mode !== 'survival' || dead) return false;
      if (eatState) return true;
      const slot = inventory[selectedSlot], nutrition = slot && FOOD_VALUES[slot.id];
      if (!nutrition) return false;
      if (hunger >= 20 && !(slot.id === 162 && health < 20)) { showMessage('You are not hungry'); return true; }
      eatState = { id:slot.id, slotIndex:selectedSlot, nutrition, elapsed:0, duration:1.45 };
      showMessage('Eating ' + BLOCKS[slot.id].name + '…');
      return true;
    }
    function updateEating(dt) {
      if (!eatState || paused || inventoryOpen || dead) return;
      eatState.elapsed += dt;
      eatTickTimer -= dt;
      if (eatTickTimer <= 0 && eatState.elapsed < eatState.duration - 0.1) {
        eatTickTimer = 0.25;
        playSound('eat', eatState.id);
      }
      if (eatState.elapsed < eatState.duration) return;
      const eating=eatState;eatState=null;eatTickTimer=0;
      const slot=inventory[eating.slotIndex];
      if (!slot || slot.id!==eating.id || slot.count<=0) return;
      if (hunger>=20 && !(eating.id === 162 && health < 20)) { showMessage('You are full'); return; }
      hunger=Math.min(20,hunger+eating.nutrition);
      if (eating.id === 162) health = Math.min(20, health + 6);
      slot.count--;
      if(slot.count<=0)inventory[eating.slotIndex]={id:0,count:0};
      updateUI();scheduleSave();playSound('eat_finish',eating.id);
      if (eating.id === 162) {
        addXp(3);
        showMessage('Ate Golden Apple · +6 HP & +8 Hunger');
      } else {
        showMessage('Ate ' + BLOCKS[eating.id].name);
      }
    }

    function xpForNextLevel(lvl) {
      return 12 + lvl * 8;
    }

    function addXp(amount, reason = '') {
      const gain = Math.max(0, Math.round(Number(amount) || 0));
      if (!gain) return;
      xp += gain;
      let leveledUp = false;
      while (xp >= xpForNextLevel(level)) {
        xp -= xpForNextLevel(level);
        level++;
        leveledUp = true;
      }
      if (leveledUp) {
        playSound('level_up', 0);
        showMessage('Level Up! Level ' + level + (reason ? ' · ' + reason : ''));
      }
      updateUI();
      scheduleSave();
    }

    function igniteTnt(x, y, z, fuse = 2.6) {
      const bx = Math.floor(x), by = Math.floor(y), bz = Math.floor(z);
      if (getLoadedBlock(bx, by, bz) !== 155) return false;
      setBlock(bx, by, bz, AIR, true);
      tntEntities.push({
        x: bx + 0.5,
        y: by + 0.5,
        z: bz + 0.5,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 2.3,
        vz: (Math.random() - 0.5) * 1.4,
        fuse,
        maxFuse: fuse
      });
      playSound('tnt_ignite', 155, { x: bx + 0.5, y: by + 0.5, z: bz + 0.5 });
      showMessage('TNT ignited! Stand clear!');
      return true;
    }

    function updateTntEntities(dt) {
      for (let i = tntEntities.length - 1; i >= 0; i--) {
        const t = tntEntities[i];
        t.fuse -= dt;
        t.vy -= 18 * dt;
        t.x += t.vx * dt;
        t.z += t.vz * dt;
        t.vx *= Math.max(0, 1 - 4 * dt);
        t.vz *= Math.max(0, 1 - 4 * dt);
        const nextY = t.y + t.vy * dt;
        const floorId = getLoadedBlock(Math.floor(t.x), Math.floor(nextY - 0.45), Math.floor(t.z));
        if (t.vy < 0 && floorId && BLOCKS[floorId] && BLOCKS[floorId].solid) {
          t.y = Math.floor(nextY - 0.45) + 1.45;
          t.vy = 0;
          t.vx *= 0.45;
          t.vz *= 0.45;
        } else {
          t.y = nextY;
        }
        if (Math.random() < 0.55) {
          spawnParticle({
            x: t.x + (Math.random() - 0.5) * 0.25,
            y: t.y + 0.55,
            z: t.z + (Math.random() - 0.5) * 0.25,
            vx: (Math.random() - 0.5) * 0.6,
            vy: 1.8 + Math.random() * 1.6,
            vz: (Math.random() - 0.5) * 0.6,
            r: 0.95, g: 0.72 + Math.random() * 0.2, b: 0.25,
            size: 0.06, maxLife: 0.35, gravity: 2.0
          });
        }
        if (t.fuse <= 0) {
          const ex = t.x, ey = t.y, ez = t.z;
          tntEntities.splice(i, 1);
          playSound('explosion', 0, { x: ex, y: ey, z: ez });
          const cx = Math.floor(ex), cy = Math.floor(ey), cz = Math.floor(ez);
          for (let oy = -3; oy <= 3; oy++) {
            for (let oz = -3; oz <= 3; oz++) {
              for (let ox = -3; ox <= 3; ox++) {
                const d = Math.hypot(ox, oy, oz);
                if (d > 3.45) continue;
                const wx = cx + ox, wy = cy + oy, wz = cz + oz;
                if (wy <= WORLD_MIN_Y || wy > WORLD_MAX_Y) continue;
                const bid = getLoadedBlock(wx, wy, wz);
                if (!bid || bid === 7) continue;
                if (bid === 155) {
                  igniteTnt(wx, wy, wz, 0.45);
                  continue;
                }
                if (BLOCKS[bid] && BLOCKS[bid].liquid) continue;
                if (setBlock(wx, wy, wz, AIR, true)) {
                  if (bid === 181) {
                    const ck = `${wx},${wy},${wz}`;
                    if (chestStates.has(ck)) {
                      for (const sl of chestStates.get(ck)) if (sl && sl.id > 0 && sl.count > 0) spawnItemDrop(sl.id, sl.count, wx + 0.5, wy + 0.5, wz + 0.5);
                      chestStates.delete(ck);
                    }
                    spawnItemDrop(181, 1, wx + 0.5, wy + 0.5, wz + 0.5);
                  } else if (bid === 151) {
                    spawnItemDrop(152, 4, wx + 0.5, wy + 0.5, wz + 0.5);
                  } else if (isOreBlock(bid) || Math.random() < 0.38) {
                    const dropId = bid === 3 ? 10 : bid === 74 ? 75 : (bid === 15 || bid === 82) ? 145 : bid;
                    if (BLOCKS[dropId] && (BLOCKS[dropId].solid || BLOCKS[dropId].placeable)) {
                      spawnItemDrop(dropId, 1, wx + 0.5, wy + 0.5, wz + 0.5);
                    }
                  }
                }
              }
            }
          }
          for (let p = 0; p < 24; p++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 2.5 + Math.random() * 5.0;
            spawnParticle({
              x: ex, y: ey, z: ez,
              vx: Math.cos(ang) * spd, vy: 1.5 + Math.random() * 4.5, vz: Math.sin(ang) * spd,
              r: p % 2 === 0 ? 1.0 : 0.42, g: p % 2 === 0 ? 0.48 : 0.40, b: p % 2 === 0 ? 0.14 : 0.38,
              size: 0.12 + Math.random() * 0.08, maxLife: 0.55 + Math.random() * 0.35, gravity: 7.5
            });
          }
          if (mode === 'survival' && !dead) {
            const pDist = Math.hypot(player.x - ex, (player.y + 0.8) - ey, player.z - ez);
            if (pDist < 5.8) {
              const dmg = Math.max(1, Math.round((5.8 - pDist) * 2.4));
              damage(dmg, { x: ex, z: ez });
            }
          }
          for (let a = animals.length - 1; a >= 0; a--) {
            const an = animals[a];
            const aDist = Math.hypot(an.x - ex, (an.y + 0.5) - ey, an.z - ez);
            if (aDist < 5.5) {
              an.health -= Math.max(2, Math.round((5.5 - aDist) * 3));
              an.hurtTimer = 0.3;
              if (an.health <= 0) {
                animals.splice(a, 1);
                addXp(HOSTILE_MOBS.has(an.type) ? 4 : 2);
              }
            }
          }
        }
      }
    }

    function renderArmedTnt() {
      if (!threeRenderer || !threeRenderer.setGeometryLayer) return;
      if (!tntEntities.length) {
        threeRenderer.setGeometryLayer('armedTnt', [], [], []);
        return;
      }
      const pos = [], col = [], uv = [];
      for (const t of tntEntities) {
        const blinkSpeed = t.fuse < 0.7 ? 24 : 11;
        const flash = Math.sin(t.fuse * blinkSpeed) > 0;
        const swell = t.fuse < 0.45 ? 1 + (0.45 - t.fuse) * 0.5 : 1.0;
        const boxColor = flash ? [0.98, 0.96, 0.94] : [0.84, 0.20, 0.16];
        appendRemoteBox([t.x, t.y, t.z, 0.96 * swell, 0.96 * swell, 0.96 * swell, 0], boxColor, pos, col, uv);
      }
      threeRenderer.setGeometryLayer('armedTnt', pos, col, uv);
    }

    function seedWayshrineChest(coordKey, hit) {
      const slots = Array.from({ length: 27 }, () => ({ id: 0, count: 0 }));
      const h = (salt) => hash3(hit.x, hit.y, hit.z, seed ^ salt);
      // Ensure chests outside wayshrines stay empty unless placed atop stone brick/basalt/moss plinths.
      const under = getLoadedBlock(hit.x, hit.y - 1, hit.z);
      if (under === 32 || under === 182 || under === 196 || under === 163) {
        const pool = [
          { id: 152, min: 3, max: 6, chance: 0.92 },
          { id: 162, min: 1, max: 1, chance: 0.58 },
          { id: 35, min: 2, max: 5, chance: 0.78 },
          { id: 36, min: 2, max: 4, chance: 0.65 },
          { id: 188, min: 2, max: 4, chance: 0.85 },
          { id: 191, min: 6, max: 14, chance: 0.72 },
          { id: 69, min: 1, max: 3, chance: 0.50 },
          { id: 145, min: 1, max: 2, chance: 0.34 },
          { id: 12, min: 4, max: 10, chance: 0.80 }
        ];
        let slotCursor = 2;
        for (let idx = 0; idx < pool.length; idx++) {
          const entry = pool[idx];
          if (h(0x54e20 + idx * 17) > entry.chance) continue;
          const cnt = entry.min + Math.floor(h(0x54e90 + idx * 31) * (entry.max - entry.min + 0.99));
          slots[slotCursor % 27] = { id: entry.id, count: cnt };
          slotCursor += 3;
        }
        if (h(0x54eff) > 0.72) slots[13] = { id: 190, count: 1 };
      }
      chestStates.set(coordKey, slots);
      return slots;
    }

    function removeSelectedItem() {
      if (mode === 'creative') return true;
      const slot = inventory[selectedSlot];
      if (!slot || slot.count <= 0) return false;
      const usedId = slot.id;
      slot.count--;
      if (slot.count <= 0) {
        inventory[selectedSlot] = { id: 0, count: 0 };
        if (usedId && usedId !== 134 && usedId !== 135) {
          const refillIndex = inventory.findIndex((entry, idx) => idx >= 9 && entry.id === usedId && entry.count > 0);
          if (refillIndex >= 9) {
            inventory[selectedSlot] = { id: inventory[refillIndex].id, count: inventory[refillIndex].count };
            inventory[refillIndex] = { id: 0, count: 0 };
            showMessage('Refilled ' + (BLOCKS[usedId]?.name || 'item') + ' from backpack');
          }
        }
      }
      updateUI();
      return true;
    }

    function playBreakSound(id) {
      playSound('break', id);
    }

    function raycastAnimal(maxDistance) {
      const dir = getDirection();
      const origin = { x:camera.x, y:camera.y, z:camera.z };
      let nearest = null;
      let nearestDistance = maxDistance;
      for (const animal of animals) {
        const hitbox = getAnimalHitbox(animal);
        const hit = rayAabbHit(origin, dir,
          { x:animal.x-hitbox.radius, y:animal.y+0.03, z:animal.z-hitbox.radius },
          { x:animal.x+hitbox.radius, y:animal.y+hitbox.height, z:animal.z+hitbox.radius });
        if (!hit || hit.distance > nearestDistance) continue;
        nearest = { animal, distance:hit.distance, hitbox };
        nearestDistance = hit.distance;
      }
      return nearest;
    }

    function attackAnimal(animal) {
      if (!animal || paused || inventoryOpen || dead) return;

      const now = global.performance && global.performance.now
        ? global.performance.now()
        : Date.now();

      if (now - lastAnimalAttack < 260) return;
      lastAnimalAttack = now;

      const heldId = inventory[selectedSlot].id;
      let damageAmount = 1;

      if (heldId === 25) damageAmount = 2;
      if (heldId === 26) damageAmount = 3;
      if (heldId === 27) damageAmount = 4;
      if (heldId === 58 || heldId === 59) damageAmount = 2;
      if (heldId === 60) damageAmount = 3;
      if (heldId === 147) damageAmount = 5;
      if (heldId === 148) damageAmount = 4;

      animal.health = Math.max(0, animal.health - damageAmount);
      animal.hurtTimer = 0.22;
      animal.provoked = true;
      if (animal.modEntity) emitModEvent('entity.damaged', { entityId: animal.modEntityId, health: animal.health, damage: damageAmount, x: animal.x, y: animal.y, z: animal.z });

      const awayX = animal.x - player.x;
      const awayZ = animal.z - player.z;
      const awayLength = Math.hypot(awayX, awayZ) || 1;
      const kbForce = animal.type === 'cow' ? 4.2 : animal.type === 'slime' ? 6.5 : 5.4;
      animal.knockX = (awayX / awayLength) * kbForce;
      animal.knockZ = (awayZ / awayLength) * kbForce;
      if (animal.grounded) {
        animal.vy = 3.2;
        animal.grounded = false;
      }

      if (!HOSTILE_MOBS.has(animal.type) && animal.type !== 'dog') {
        // Panic & alert nearby herd mates within 6 blocks
        animal.aiState = 'flee';
        animal.panicTimer = 4.2;
        animal.targetX = animal.x + (awayX / awayLength) * 7.5;
        animal.targetZ = animal.z + (awayZ / awayLength) * 7.5;
        animal.timer = 2.0;
        for (const peer of animals) {
          if (peer !== animal && !HOSTILE_MOBS.has(peer.type) && peer.type !== 'villager' &&
              Math.hypot(peer.x - animal.x, peer.z - animal.z) < 6.5) {
            peer.aiState = 'flee';
            peer.panicTimer = 3.2;
            peer.targetX = peer.x + (awayX / awayLength) * 6.5;
            peer.targetZ = peer.z + (awayZ / awayLength) * 6.5;
            peer.timer = 1.6;
          }
        }
      } else if (HOSTILE_MOBS.has(animal.type)) {
        animal.aiState = 'attack';
        animal.targetX = player.x;
        animal.targetZ = player.z;
        animal.timer = 0.4;
      }
      animal.stepChoice = null;
      animal.pathTimer = 0;

      if (animal.health <= 0) {
        const index = animals.indexOf(animal);
        if (index >= 0) animals.splice(index, 1);
        if (animal.modEntity) emitModEvent('entity.despawned', { entityId: animal.modEntityId, x: animal.x, y: animal.y, z: animal.z, reason: 'defeated' });

        const drops = {
          pig: 22,
          cow: 23,
          sheep: 24,
          chicken: 22,
          fox: 24,
          zombie: Math.random() < 0.25 ? 35 : 38,
          skeleton: 18,
          spider: 70,
          slime: 123,
          creeper: 8
        };
        const label = animal.type.charAt(0).toUpperCase() + animal.type.slice(1);
        if (drops[animal.type]) {
          const bonus = (animal.type === 'sheep' || animal.type === 'skeleton') ? 2 : 1;
          spawnItemDrop(drops[animal.type], bonus + (Math.random() < 0.35 ? 1 : 0), animal.x, animal.y + 0.5, animal.z);
          if (animal.type === 'sheep') spawnItemDrop(70, 1, animal.x + 0.2, animal.y + 0.5, animal.z);
          if (animal.type === 'cow') spawnItemDrop(145, Math.random() < 0.08 ? 1 : 0, animal.x, animal.y + 0.5, animal.z);
          showMessage(label + ' defeated · dropped ' + (BLOCKS[drops[animal.type]]?.name || 'loot'));
        } else {
          showMessage(label + ' wandered away');
        }

        playSound('hit', 0, { x: animal.x, y: animal.y + 0.8, z: animal.z });
        playSound('mob', 0, { mob: animal.type, mood: 'death', x: animal.x, y: animal.y + 0.8, z: animal.z });
        addXp(HOSTILE_MOBS.has(animal.type) ? 5 : 2);
      } else {
        showMessage(
          animal.type.charAt(0).toUpperCase() +
          animal.type.slice(1) + ' hit · ' + Math.ceil(animal.health) + ' HP left'
        );
        playSound('hit', 0, { x: animal.x, y: animal.y + 0.8, z: animal.z });
        playSound('mob', 0, { mob: animal.type, mood: 'hurt', x: animal.x, y: animal.y + 0.8, z: animal.z });
      }
    }

    function heldToolInfo() {
      const id = inventory[selectedSlot] && inventory[selectedSlot].id;
      const tools = {
        19: { kind: 'pickaxe', tier: 1, name: 'Wooden Pickaxe' },
        20: { kind: 'pickaxe', tier: 2, name: 'Stone Pickaxe' },
        21: { kind: 'pickaxe', tier: 3, name: 'Iron Pickaxe' },
        58: { kind: 'axe', tier: 1, name: 'Wooden Axe' },
        59: { kind: 'axe', tier: 2, name: 'Stone Axe' },
        60: { kind: 'axe', tier: 3, name: 'Iron Axe' },
        61: { kind: 'shovel', tier: 1, name: 'Wooden Shovel' },
        62: { kind: 'shovel', tier: 2, name: 'Stone Shovel' },
        63: { kind: 'shovel', tier: 3, name: 'Iron Shovel' },
        146: { kind: 'pickaxe', tier: 4, name: 'Diamond Pickaxe' },
        148: { kind: 'axe', tier: 4, name: 'Diamond Axe' },
        149: { kind: 'shovel', tier: 4, name: 'Diamond Shovel' }
      };
      return tools[id] || null;
    }

    function blockToolKind(id) {
      if ([3,7,8,10,13,14,15,16,29,32,34,74,75,76,77,78,79,80,81,82,83,84,85,86,151,156,157,158,159,163,164,196,198,199].includes(id)) return 'pickaxe';
      if ([4,9,17,65,154,155].includes(id)) return 'axe';
      if ([1,2,6,28,30,31,67,68,197].includes(id)) return 'shovel';
      return null;
    }

    function blockHardness(id) {
      const hardness = {
        1:0.65, 2:0.58, 3:2.55, 4:1.55, 5:0.28, 6:0.48, 7:5.0,
        8:2.85, 9:0.95, 10:2.35, 11:0.20, 13:3.25, 14:3.55, 15:3.9,
        16:3.0, 17:1.35, 28:0.36, 29:1.95, 30:0.55, 31:0.72,
        32:2.25, 33:0.28, 34:2.15, 45:0.34, 46:0.34, 47:0.34,
        48:0.34, 49:0.34, 50:0.34, 51:0.34, 52:0.34, 53:0.34,
        54:0.34, 55:0.34, 56:0.34, 57:0.72, 64:0.18, 65:1.6,
        66:0.28, 67:0.72, 68:0.82, 74:3.4, 75:3.1, 76:3.6, 77:3.8, 78:3.9,
        79:3.5, 80:3.8, 81:4.0, 82:4.2, 83:3.7, 84:4.4, 85:4.5, 86:4.8,
        151:1.75, 154:1.15, 155:0.35, 156:3.6, 157:4.2, 158:2.9, 159:1.65, 163:4.5, 164:2.55,
        196:2.4, 197:0.46, 198:2.6, 199:4.6
      };
      return hardness[id] || 0.75;
    }

    function miningDurationFor(id) {
      const kind = blockToolKind(id);
      const tool = heldToolInfo();
      let speed = 1;
      if (kind && tool && tool.kind === kind) {
        const speeds = {
          pickaxe: [0, 1.65, 2.45, 3.35, 4.25],
          axe: [0, 1.75, 2.65, 3.60, 4.45],
          shovel: [0, 1.85, 2.75, 3.75, 4.65]
        };
        speed = speeds[kind][tool.tier] || 1;
      }
      return clamp((blockHardness(id) / speed) * 0.82, 0.12, 4.5);
    }

    function minimumPickaxeTier(id) {
      return ({ 3:1, 8:1, 10:1, 13:2, 14:3, 15:3, 16:2, 29:1, 32:1, 34:1, 74:1, 75:1, 76:1, 77:1, 78:1, 79:1, 80:2, 81:3, 82:3, 83:2, 84:3, 85:3, 86:3, 88:0, 89:0, 90:0, 91:0, 92:1, 93:0, 96:0, 151:2, 156:2, 157:2, 158:2, 163:3, 164:1, 196:1, 198:1, 199:3 })[id] || 0;
    }

    function finishMining(hit) {
      if (!hit || hit.y < WORLD_MIN_Y || (hit.y === WORLD_MIN_Y && mode !== 'creative')) return;
      if (canBreakBlock && !canBreakBlock({ x: hit.x, y: hit.y, z: hit.z, id: hit.id })) {
        showMessage('Block breaking is disabled in this challenge');
        breakTarget = null;
        breakProgress = 0;
        updateBreakUI();
        return;
      }
      const current = getLoadedBlock(hit.x, hit.y, hit.z);
      if (!current || current !== hit.id) return;
      const isDoorPart = current === 110 || current === 131 || current === 132 || current === 133;
      const doorLowerY = (current === 131 || current === 133) ? hit.y - 1 : hit.y;
      if (isDoorPart) {
        setBlock(hit.x, doorLowerY, hit.z, AIR);
        setBlock(hit.x, doorLowerY + 1, hit.z, AIR);
      }
      if (setBlock(hit.x, hit.y, hit.z, AIR, true) || isDoorPart) {
        if (typeof spawnBlockBreakParticles === 'function') spawnBlockBreakParticles(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, current);
        if (current === 181) {
          const chestKey = `${hit.x},${hit.y},${hit.z}`;
          if (chestStates.has(chestKey)) {
            const slots = chestStates.get(chestKey);
            for (const slot of slots) {
              if (slot && slot.id > 0 && slot.count > 0) {
                spawnItemDrop(slot.id, slot.count, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
              }
            }
            chestStates.delete(chestKey);
          }
          spawnItemDrop(181, 1, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
        } else if (current === 176) {
          spawnItemDrop(187, 1, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
          spawnItemDrop(186, 1 + Math.floor(Math.random() * 3), hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
        } else if (current >= 173 && current <= 175) {
          spawnItemDrop(186, 1, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
        } else if (current === 180) {
          spawnItemDrop(189, 2 + Math.floor(Math.random() * 3), hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
        } else if (current >= 177 && current <= 179) {
          spawnItemDrop(189, 1, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
        } else if (current === 171 || current === 172) {
          spawnItemDrop(2, 1, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
        } else if (current === 151) {
          const tool = heldToolInfo();
          const canHarvest = tool && tool.kind === 'pickaxe' && tool.tier >= 2;
          if (canHarvest) {
            spawnItemDrop(152, 4, hit.x + 0.5, hit.y + 0.65, hit.z + 0.5);
            recordJourneyMining(151, hit);
            addXp(3);
            playSound('geode_chime', 151, { x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 });
          }
        } else {
          const drop = isDoorPart ? 110 : current === 3 ? 10 : current === 74 ? 75 : (current === 15 || current === 82) ? 145 : current;
          const harvestBlockId = isDoorPart ? 110 : current;
          const requiredTier = minimumPickaxeTier(harvestBlockId);
          const tool = heldToolInfo();
          const canHarvest = requiredTier === 0 || (tool && tool.kind === 'pickaxe' && tool.tier >= requiredTier);
          const recoverablePlacedBlock = !!(BLOCKS[harvestBlockId] &&
            (BLOCKS[harvestBlockId].solid || BLOCKS[harvestBlockId].placeable || harvestBlockId === 18));
          if (canHarvest && recoverablePlacedBlock) spawnItemDrop(drop, 1, hit.x + .5, hit.y + .65, hit.z + .5);
          if (current === 6 && Math.random() < 0.25) spawnItemDrop(186, 1, hit.x + .5, hit.y + .65, hit.z + .5);
          if (canHarvest) {
            recordJourneyMining(harvestBlockId, hit);
            if ([8, 13, 14, 15, 16, 79, 80, 81, 82, 83, 84, 85, 86].includes(harvestBlockId)) {
              addXp((harvestBlockId === 15 || harvestBlockId === 82 || harvestBlockId === 16 || harvestBlockId === 83) ? 4 : 2);
            }
          }
        }
        playBreakSound(current);
        showMessage((BLOCKS[current] && BLOCKS[current].name || 'Block') + ' broken');
      }
      breakTarget = null;
      breakProgress = 0;
      updateBreakUI();
    }

    function beginBreaking() {
      if (paused || inventoryOpen || dead) return;

      const animalHit = raycastAnimal(MAX_RAY_DISTANCE);
      const blockHit = raycast(MAX_RAY_DISTANCE);

      if (
        animalHit &&
        (!blockHit || animalHit.distance <= blockHit.distance + 0.02)
      ) {
        breakHeld = false;
        breakTarget = null;
        breakProgress = 0;
        attackAnimal(animalHit.animal);
        updateBreakUI();
        return;
      }

      breakHeld = true;
      const hit = blockHit;
      if (!hit || hit.y < WORLD_MIN_Y || (hit.y === WORLD_MIN_Y && mode !== 'creative')) {
        breakTarget = null;
        breakProgress = 0;
        updateBreakUI();
        return;
      }
      const id = key3(hit.x, hit.y, hit.z);
      if (!breakTarget || breakTarget.key !== id) {
        breakTarget = { ...hit, key: id };
        breakProgress = 0;
        miningHitTimer = 0.04;
        currentBreakDuration = miningDurationFor(hit.id);
        const kind = blockToolKind(hit.id);
        const tool = heldToolInfo();
        if (kind && (!tool || tool.kind !== kind)) {
          showMessage(BLOCKS[hit.id].name + ' · ' + kind + ' makes this faster');
        } else if (kind && tool && tool.kind === kind) {
          showMessage(BLOCKS[hit.id].name + ' · ' + tool.name);
        }
      }
      if (mode === 'creative') {
        // Creative mode instantly removes the targeted block, including bedrock.
        finishMining(breakTarget);
        breakHeld = false;
        breakProgress = 0;
        updateBreakUI();
        return;
      }
      updateBreakUI();
    }

    function stopBreaking() {
      breakHeld = false;
      breakProgress = 0;
      miningHitTimer = 0;
      breakTarget = null;
      currentBreakDuration = 0.75;
      updateBreakUI();
    }

    function updateBreaking(dt) {
      if (!breakHeld || paused || inventoryOpen || dead || mode === 'creative') return;
      const animalHit = raycastAnimal(MAX_RAY_DISTANCE);
      const hit = raycast(MAX_RAY_DISTANCE);
      if (animalHit && (!hit || animalHit.distance <= hit.distance + 0.02)) {
        breakTarget = null;
        breakProgress = 0;
        updateBreakUI();
        return;
      }
      if (!hit || hit.y < WORLD_MIN_Y || (hit.y === WORLD_MIN_Y && mode !== 'creative')) {
        breakTarget = null;
        breakProgress = 0;
        updateBreakUI();
        return;
      }
      const id = key3(hit.x, hit.y, hit.z);
      if (!breakTarget || breakTarget.key !== id) {
        breakTarget = { ...hit, key: id };
        breakProgress = 0;
        miningHitTimer = 0.02;
      } else {
        breakTarget = { ...hit, key: id };
      }
      currentBreakDuration = miningDurationFor(hit.id);
      breakProgress += dt;
      miningHitTimer -= dt;
      if (miningHitTimer <= 0 && breakProgress < currentBreakDuration * 0.94) {
        miningHitTimer = 0.24;
        playSound('mining_hit', hit.id, { progress: clamp(breakProgress / Math.max(0.1, currentBreakDuration), 0, 1), x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 });
      }
      if (breakProgress >= currentBreakDuration) {
        finishMining(breakTarget);
        if (breakHeld) beginBreaking();
      } else {
        updateBreakUI();
      }
    }

    // Each recipe is a shaped pattern. Zero means an empty crafting square.
    const RECIPES = [
      { name: 'Oak Planks', pattern: [[4]], output: { id: 9, count: 4 } },
      { name: 'Sticks', pattern: [[9], [9]], output: { id: 18, count: 4 } },
      { name: 'Crafting Table', pattern: [[9,9], [9,9]], output: { id: 17, count: 1 } },
      { name: 'Wooden Sword', pattern: [[9], [9], [18]], output: { id: 25, count: 1 } },
      { name: 'Wooden Pickaxe', pattern: [[9,9,9], [0,18,0], [0,18,0]], output: { id: 19, count: 1 } },
      { name: 'Stone Pickaxe', pattern: [[10,10,10], [0,18,0], [0,18,0]], output: { id: 20, count: 1 } },
      { name: 'Iron Pickaxe', pattern: [[35,35,35], [0,18,0], [0,18,0]], output: { id: 21, count: 1 } },
      { name: 'Diamond Pickaxe', pattern: [[145,145,145], [0,18,0], [0,18,0]], output: { id: 146, count: 1 } },
      { name: 'Wooden Axe', pattern: [[9,9], [9,18], [0,18]], output: { id: 58, count: 1 } },
      { name: 'Stone Axe', pattern: [[10,10], [10,18], [0,18]], output: { id: 59, count: 1 } },
      { name: 'Iron Axe', pattern: [[35,35], [35,18], [0,18]], output: { id: 60, count: 1 } },
      { name: 'Diamond Axe', pattern: [[145,145], [145,18], [0,18]], output: { id: 148, count: 1 } },
      { name: 'Wooden Shovel', pattern: [[9], [18], [18]], output: { id: 61, count: 1 } },
      { name: 'Stone Shovel', pattern: [[10], [18], [18]], output: { id: 62, count: 1 } },
      { name: 'Iron Shovel', pattern: [[35], [18], [18]], output: { id: 63, count: 1 } },
      { name: 'Diamond Shovel', pattern: [[145], [18], [18]], output: { id: 149, count: 1 } },
      { name: 'Stone Sword', pattern: [[10], [10], [18]], output: { id: 26, count: 1 } },
      { name: 'Iron Sword', pattern: [[35], [35], [18]], output: { id: 27, count: 1 } },
      { name: 'Diamond Sword', pattern: [[145], [145], [18]], output: { id: 147, count: 1 } },
      { name: 'Torches', pattern: [[8], [18]], output: { id: 12, count: 4 } },
      { name: 'Furnace', pattern: [[10,10,10], [10,0,10], [10,10,10]], output: { id: 34, count: 1 } },
      { name: 'Iron Helmet', pattern: [[35,35,35], [35,0,35]], output: { id: 41, count: 1 } },
      { name: 'Iron Chestplate', pattern: [[35,0,35], [35,35,35], [35,35,35]], output: { id: 42, count: 1 } },
      { name: 'Iron Leggings', pattern: [[35,35,35], [35,0,35], [35,0,35]], output: { id: 43, count: 1 } },
      { name: 'Iron Boots', pattern: [[35,0,35], [35,0,35]], output: { id: 44, count: 1 } },
      { name: 'Bookshelf', pattern: [[9,9,9], [9,9,9]], output: { id: 98, count: 1 } },
      { name: 'Barrel', pattern: [[9,18,9], [9,0,9], [9,9,9]], output: { id: 99, count: 1 } },
      { name: 'Composter', pattern: [[9,0,9], [9,0,9], [9,9,9]], output: { id: 100, count: 1 } },
      { name: 'Lantern', pattern: [[35,35,35], [35,12,35], [0,35,0]], output: { id: 102, count: 1 } },
      { name: 'Lever', pattern: [[18], [10]], output: { id: 104, count: 1 } },
      { name: 'Stone Button', pattern: [[10]], output: { id: 105, count: 1 } },
      { name: 'Pressure Plate', pattern: [[10,10]], output: { id: 106, count: 1 } },
      { name: 'Piston', pattern: [[9,9,9], [10,35,10], [10,18,10]], output: { id: 107, count: 1 } },
      { name: 'Sticky Piston', pattern: [[5], [107]], output: { id: 108, count: 1 } },
      { name: 'Copper Lamp', pattern: [[37,37,37], [37,12,37], [37,37,37]], output: { id: 109, count: 1 } },
      { name: 'Oak Door', pattern: [[9,9], [9,9], [9,9]], output: { id: 110, count: 1 } },
      { name: 'Oak Slab', pattern: [[9,9,9]], output: { id: 112, count: 6 } },
      { name: 'Bucket', pattern: [[35,0,35],[0,35,0]], output: { id: 134, count: 1 } },
      { name: 'Wooden Hoe', pattern: [[9,9],[0,18],[0,18]], output: { id: 183, count: 1 } },
      { name: 'Stone Hoe', pattern: [[10,10],[0,18],[0,18]], output: { id: 184, count: 1 } },
      { name: 'Iron Hoe', pattern: [[35,35],[0,18],[0,18]], output: { id: 185, count: 1 } },
      { name: 'Storage Chest', pattern: [[9,9,9],[9,0,9],[9,9,9]], output: { id: 181, count: 1 } },
      { name: 'Bread', pattern: [[187,187,187]], output: { id: 188, count: 1 } },
      { name: 'Wheat Seeds', pattern: [[187]], output: { id: 186, count: 1 } },
      { name: 'Bow', pattern: [[0,18,195],[18,0,195],[0,18,195]], output: { id: 190, count: 1 } },
      { name: 'Arrows', pattern: [[10],[18],[195]], output: { id: 191, count: 4 } },
      { name: 'Shield', pattern: [[9,35,9],[9,9,9],[0,9,0]], output: { id: 192, count: 1 } },
      { name: 'Bone Meal', pattern: [[193]], output: { id: 194, count: 3 } },
      { name: 'Spyglass', pattern: [[0,152,0],[0,37,0],[0,37,0]], output: { id: 153, count: 1 } },
      { name: 'Campfire', pattern: [[0,18,0],[18,8,18],[4,4,4]], output: { id: 154, count: 1 } },
      { name: 'TNT', pattern: [[8,6,8],[6,8,6],[8,6,8]], output: { id: 155, count: 1 } },
      { name: 'Emerald Block', pattern: [[69,69,69],[69,69,69],[69,69,69]], output: { id: 156, count: 1 } },
      { name: 'Emeralds', pattern: [[156]], output: { id: 69, count: 9 } },
      { name: 'Diamond Block', pattern: [[145,145,145],[145,145,145],[145,145,145]], output: { id: 157, count: 1 } },
      { name: 'Diamonds', pattern: [[157]], output: { id: 145, count: 9 } },
      { name: 'Gold Block', pattern: [[36,36,36],[36,36,36],[36,36,36]], output: { id: 158, count: 1 } },
      { name: 'Gold Ingots', pattern: [[158]], output: { id: 36, count: 9 } },
      { name: 'Amethyst Lamp', pattern: [[152,152,152],[152,12,152],[36,196,36]], output: { id: 159, count: 1 } },
      { name: 'Glider Wings', pattern: [[195,18,195],[70,152,70],[70,0,70]], output: { id: 160, count: 1 } },
      { name: 'Wayfinder Compass', pattern: [[0,35,0],[35,152,35],[0,35,0]], output: { id: 161, count: 1 } },
      { name: 'Golden Apple', pattern: [[36,36,36],[36,189,36],[36,36,36]], output: { id: 162, count: 1 } },
      { name: 'Obsidian Bricks', pattern: [[199,199],[199,199]], output: { id: 163, count: 4 } },
      { name: 'Magma Bricks', pattern: [[198,198],[198,198]], output: { id: 164, count: 4 } }
    ];
    for (const mod of registeredMods.values()) if (activeModIds.has(mod.id)) RECIPES.push(...mod.recipes);

    function getCraftGridSize() {
      return craftingTableOpen ? 3 : 2;
    }

    function getCraftGridIndices() {
      return craftingTableOpen
        ? [0,1,2,3,4,5,6,7,8]
        : [0,1,3,4];
    }

    function countItem(id) {
      return inventory.reduce(
        (sum, slot) => sum + (slot.id === id ? slot.count : 0),
        0
      );
    }

    function canFitOutput(id, amount) {
      if (mode === 'creative') return true;
      const maxStack = itemMaxStack(id);
      let capacity = 0;
      for (const slot of inventory) {
        if (slot.id === id) capacity += Math.max(0, maxStack - slot.count);
        else if (!slot.id || slot.count <= 0) capacity += maxStack;
      }
      return capacity >= amount;
    }

    function matchCraftingRecipe() {
      const size = getCraftGridSize();
      const gridIndices = getCraftGridIndices();
      const grid = Array.from({ length: size * size }, (_, i) => craftingGrid[gridIndices[i]]);

      for (const recipe of RECIPES) {
        const height = recipe.pattern.length;
        const width = recipe.pattern[0].length;
        if (width > size || height > size) continue;

        for (let offsetY = 0; offsetY <= size - height; offsetY++) {
          for (let offsetX = 0; offsetX <= size - width; offsetX++) {
            let matches = true;
            const used = [];

            for (let y = 0; y < size && matches; y++) {
              for (let x = 0; x < size; x++) {
                const gridIndex = y * size + x;
                const slot = grid[gridIndex] || { id: 0, count: 0 };
                const patternX = x - offsetX;
                const patternY = y - offsetY;
                const expected =
                  patternX >= 0 && patternX < width &&
                  patternY >= 0 && patternY < height
                    ? recipe.pattern[patternY][patternX]
                    : 0;

                if (expected === 0) {
                  if (slot.id !== 0 && slot.count > 0) {
                    matches = false;
                    break;
                  }
                } else if (slot.id !== expected || slot.count < 1) {
                  matches = false;
                  break;
                } else {
                  used.push(gridIndices[gridIndex]);
                }
              }
            }

            if (matches) return { recipe, used };
          }
        }
      }

      return null;
    }

    function insertCraftingItem(inventoryIndex) {
      const source = inventory[inventoryIndex];
      if (!source || source.id <= 0 || source.count <= 0) return;
      const target = craftingGrid[selectedCraftSlot];

      if (target.id !== 0 && target.id !== source.id) {
        showMessage('That crafting square already has a different item');
        return;
      }

      if (target.count >= 64) {
        showMessage('That crafting stack is full');
        return;
      }

      target.id = source.id;
      target.count++;

      if (mode !== 'creative') {
        source.count--;
        if (source.count <= 0) inventory[inventoryIndex] = { id: 0, count: 0 };
      }

      updateUI();
      populateRecipes();
      scheduleSave();
    }

    function returnCraftingItem(gridIndex) {
      const source = craftingGrid[gridIndex];
      if (!source || source.id <= 0 || source.count <= 0) return;

      if (!canFitOutput(source.id, 1)) {
        showMessage('Make room in your inventory first');
        return;
      }

      addItem(source.id, 1);
      source.count--;
      if (source.count <= 0) craftingGrid[gridIndex] = { id: 0, count: 0 };

      selectedCraftSlot = gridIndex;
      updateUI();
      populateRecipes();
      scheduleSave();
    }

    function craftFromGrid(targetIndexOrEvent, craftAll = false) {
      const targetIndex = Number.isInteger(targetIndexOrEvent) ? targetIndexOrEvent : null;
      const shiftAll = targetIndex === null && (craftAll === true || !!(targetIndexOrEvent && targetIndexOrEvent.shiftKey));
      let match = matchCraftingRecipe();
      if (!match) {
        showMessage('That recipe does not make anything');
        return false;
      }

      const targetOutputId = match.recipe.output.id;
      const targetOutputName = match.recipe.name;
      const maxCrafts = (shiftAll && mode !== 'creative' && !isUnstackable(targetOutputId)) ? 64 : 1;
      let totalCraftedItems = 0;
      let craftsDone = 0;

      while (match && match.recipe.output.id === targetOutputId && craftsDone < maxCrafts) {
        const output = match.recipe.output;
        let destination = null;
        if (targetIndex !== null) {
          destination = inventory[targetIndex];
          if (destination.id && destination.id !== output.id) {
            if (!craftsDone) showMessage('That inventory slot contains a different item');
            break;
          }
          if (destination.count + output.count > itemMaxStack(output.id)) {
            if (!craftsDone) showMessage('That inventory stack is full');
            break;
          }
        }

        if (mode !== 'creative' && !canFitOutput(output.id, output.count)) {
          if (!craftsDone) showMessage('Make room in your inventory first');
          break;
        }

        // Consume one item from each required crafting square per craft.
        if (mode !== 'creative') {
          for (const index of match.used) {
            const slot = craftingGrid[index];
            slot.count--;
            if (slot.count <= 0) craftingGrid[index] = { id: 0, count: 0 };
          }
        }

        if (destination) {
          destination.id = output.id;
          destination.count = mode === 'creative' ? itemMaxStack(output.id) : destination.count + output.count;
          selectedSlot = targetIndex % 9;
        } else if (mode === 'creative') {
          inventory[selectedSlot] = { id: output.id, count: itemMaxStack(output.id) };
        } else {
          addItem(output.id, output.count);
        }
        totalCraftedItems += output.count;
        craftsDone++;
        if (craftsDone >= maxCrafts) break;
        match = matchCraftingRecipe();
      }

      if (!craftsDone) return false;
      playSound('craft', targetOutputId);
      updateUI();
      populateRecipes();
      scheduleSave();
      const qtySuffix = craftsDone > 1 ? ' ×' + totalCraftedItems : '';
      showMessage((mode === 'creative' ? 'Created ' : 'Crafted ') + targetOutputName + qtySuffix);
      return true;
    }

    const SMELT_RECIPES = {
      13: { id: 35, count: 1, seconds: 7 },
      14: { id: 36, count: 1, seconds: 7 },
      16: { id: 37, count: 1, seconds: 7 },
      22: { id: 38, count: 1, seconds: 5 },
      23: { id: 39, count: 1, seconds: 5 },
      24: { id: 40, count: 1, seconds: 5 }
    };
    function activateFurnace(hit) {
      if (!hit || hit.id !== 34) return;
      const nextKey = key3(hit.x, hit.y, hit.z);
      if (nextKey === activeFurnaceKey) return;
      furnaceStates.set(activeFurnaceKey, furnaceState);
      activeFurnaceKey = nextKey;
      furnaceState = furnaceStates.get(nextKey) || {
        input: { id: 0, count: 0 }, fuel: { id: 0, count: 0 },
        output: { id: 0, count: 0 }, burnTime: 0, burnMax: 0, progress: 0
      };
      furnaceStates.set(nextKey, furnaceState);
      refreshFurnaceUI();
    }
    function fuelSeconds(id) {
      if (id === 8) return 40;
      if (id === 4 || id === 9) return 15;
      if (id === 18) return 5;
      return 0;
    }
    function furnaceCanOutput(recipe) {
      const out = furnaceState.output;
      return !out.id || (out.id === recipe.id && out.count + recipe.count <= itemMaxStack(out.id));
    }
    function consumeFurnaceInput() {
      furnaceState.input.count--;
      if (furnaceState.input.count <= 0) furnaceState.input = { id: 0, count: 0 };
    }
    function consumeFurnaceFuel() {
      const seconds = fuelSeconds(furnaceState.fuel.id);
      if (!seconds || furnaceState.fuel.count <= 0) return false;
      furnaceState.fuel.count--;
      if (furnaceState.fuel.count <= 0) furnaceState.fuel = { id: 0, count: 0 };
      furnaceState.burnTime = seconds;
      furnaceState.burnMax = seconds;
      return true;
    }
    function updateFurnace(dt) {
      furnaceRefreshTimer -= dt;
      const shouldRefresh = furnaceRefreshTimer <= 0;
      if (shouldRefresh) furnaceRefreshTimer = 0.14;
      const recipe = SMELT_RECIPES[furnaceState.input.id];
      if (!recipe || !furnaceCanOutput(recipe)) {
        furnaceState.progress = Math.max(0, furnaceState.progress - dt * 0.7);
        furnaceState.burnTime = Math.max(0, furnaceState.burnTime - dt * 0.6);
        if (shouldRefresh && inventoryOpen && furnaceOpen) refreshFurnaceUI();
        return;
      }
      if (furnaceState.burnTime <= 0 && !consumeFurnaceFuel()) {
        furnaceState.progress = Math.max(0, furnaceState.progress - dt * 0.7);
        if (shouldRefresh && inventoryOpen && furnaceOpen) refreshFurnaceUI();
        return;
      }
      furnaceState.burnTime = Math.max(0, furnaceState.burnTime - dt);
      furnaceState.progress += dt;
      if (furnaceState.progress >= recipe.seconds) {
        consumeFurnaceInput();
        if (!furnaceState.output.id) furnaceState.output = { id: recipe.id, count: recipe.count };
        else furnaceState.output.count += recipe.count;
        furnaceState.progress = 0;
        playSound('smelt', recipe.id);
        addXp(2);
        scheduleSave();
        showMessage('Smelting complete: ' + BLOCKS[recipe.id].name);
      }
      if (shouldRefresh && inventoryOpen && furnaceOpen) refreshFurnaceUI();
    }
    function putFurnaceSlot(which, sourceRef) {
      const source = resolveSlotRef(sourceRef);
      if (!source || !source.id || source.count <= 0) return false;
      const target = furnaceState[which];
      if (which === 'output') return false;
      if (which === 'fuel' && !fuelSeconds(source.id)) { showMessage('That item is not furnace fuel'); return false; }
      if (which === 'input' && !SMELT_RECIPES[source.id]) { showMessage('That item cannot be smelted'); return false; }
      if (target.id && target.id !== source.id) { showMessage('Take the current stack out first'); return false; }
      target.id = source.id;
      target.count += source.count;
      source.id = 0; source.count = 0;
      scheduleSave();
      refreshFurnaceUI();
      updateUI();
      return true;
    }
    function collectFurnaceOutput() {
      const out = furnaceState.output;
      if (!out.id || out.count <= 0) return;
      if (!canFitOutput(out.id, out.count)) { showMessage('Make room in your inventory first'); return; }
      if (mode === 'creative') addCreativeItem(out.id);
      else addItem(out.id, out.count);
      furnaceState.output = { id: 0, count: 0 };
      scheduleSave();
      refreshFurnaceUI();
    }
    function refreshFurnaceUI() {
      if (!furnacePanel) return;
      const refs = ['input', 'fuel', 'output'];
      for (const which of refs) {
        const el = furnacePanel.querySelector(`[data-furnace-slot="${which}"]`);
        if (!el) continue;
        const slot = furnaceState[which];
        el.innerHTML = slot.id ? `${itemIconMarkup(slot.id, 'large')}<small>${slot.count}</small>` : '<span class="pc-empty-slot">+</span>';
        el.title = slot.id ? `${BLOCKS[slot.id].name} ×${slot.count}` : which.charAt(0).toUpperCase() + which.slice(1);
      }
      const burn = furnacePanel.querySelector('.pc-furnace-burn-fill');
      const cook = furnacePanel.querySelector('.pc-furnace-cook-fill');
      if (burn) burn.style.height = `${furnaceState.burnMax > 0 ? clamp(furnaceState.burnTime / furnaceState.burnMax, 0, 1) * 100 : 0}%`;
      const recipe = SMELT_RECIPES[furnaceState.input.id];
      if (cook) cook.style.width = `${recipe ? clamp(furnaceState.progress / recipe.seconds, 0, 1) * 100 : 0}%`;
    }

    function itemCategory(id) {
      if (ITEM_CATEGORIES.gear.has(id)) return 'gear';
      if (ITEM_CATEGORIES.food.has(id)) return 'food';
      if (ITEM_CATEGORIES.tools.has(id)) return 'tools';
      if (ITEM_CATEGORIES.ores.has(id)) return 'ores';
      if (ITEM_CATEGORIES.nature.has(id)) return 'nature';
      return (ITEM_CATEGORIES.blocks.has(id) || (BLOCKS[id] && BLOCKS[id].solid)) ? 'blocks' : 'items';
    }
    function addCreativeItem(id, targetIndex) {
      if (!BLOCKS[id]) return;
      const amount = isUnstackable(id) ? 1 : 64;
      const index = Number.isInteger(targetIndex) ? targetIndex : selectedSlot;
      inventory[index] = { id, count: amount };
      if (index < 9) selectedSlot = index;
      updateUI();
      scheduleSave();
      showMessage('Added ' + BLOCKS[id].name + ' to hotbar slot ' + (selectedSlot + 1));
    }
    function populateCreativeCatalog() {
      if (!creativeGrid) return;
      const search = creativeSearch.trim().toLowerCase();
      const ids = itemSlots.filter(id => {
        if (creativeCategory !== 'all' && itemCategory(id) !== creativeCategory && !(creativeCategory === 'blocks' && ITEM_CATEGORIES.blocks.has(id))) return false;
        return !search || BLOCKS[id].name.toLowerCase().includes(search);
      });
      creativeGrid.innerHTML = '';
      for (const id of ids) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'pc-creative-item';
        button.title = BLOCKS[id].name + ' — click to add a stack; drag to an inventory slot';
        button.innerHTML = `${itemIconMarkup(id, 'large')}<span>${escapeHTML(BLOCKS[id].name)}</span>`;
        button.addEventListener('click', () => addCreativeItem(id));
        enableSlotDrag(button, { type: 'creative', id });
        creativeGrid.appendChild(button);
      }
    }
    function setInventoryTab(tab) {
      inventoryTab = tab;
      const invScreen = uiRoot && uiRoot.querySelector('#pc-inventory-screen');
      const creativeScreen = uiRoot && uiRoot.querySelector('#pc-creative-screen');
      if (invScreen) invScreen.style.display = tab === 'inventory' ? 'grid' : 'none';
      if (creativeScreen) creativeScreen.style.display = tab === 'creative' ? 'flex' : 'none';
      if (uiRoot) uiRoot.querySelectorAll('[data-pc-tab]').forEach(button => button.classList.toggle('active', button.dataset.pcTab === tab));
      if (tab === 'creative') populateCreativeCatalog();
      if (tab === 'inventory') populateRecipes();
      const title = uiRoot && uiRoot.querySelector('#pc-inventory-title');
      if (title && !furnaceOpen) title.textContent = craftingTableOpen ? 'BOXCRAFT · CRAFTING TABLE' : tab === 'creative' ? 'BOXCRAFT · CREATIVE' : 'BOXCRAFT · INVENTORY';
    }

    function quickFillRecipe(recipe) {
      if (!recipe || !Array.isArray(recipe.pattern)) return false;
      const size=getCraftGridSize(),indices=getCraftGridIndices();
      const height=recipe.pattern.length,width=Math.max(0,...recipe.pattern.map(row=>row.length));
      if(!width||width>size||height>size){showMessage('Use a crafting table for this recipe');return false;}
      if(craftingGrid.some(slot=>slot.id&&slot.count>0)){
        showMessage('Clear the crafting grid before auto-filling a recipe');return false;
      }
      const needs=new Map();
      for(const row of recipe.pattern)for(const id of row)if(id)needs.set(id,(needs.get(id)||0)+1);
      if(mode!=='creative'){
        for(const [id,count] of needs)if(countItem(id)<count){
          showMessage('Missing '+BLOCKS[id].name+' ×'+count);return false;
        }
      }
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const id=recipe.pattern[y][x]||0;if(!id)continue;
        if(mode!=='creative'){
          let remaining=1;
          for(let index=0;index<inventory.length&&remaining;index++){
            const slot=inventory[index];if(slot.id!==id||slot.count<=0)continue;
            slot.count--;if(slot.count<=0)inventory[index]={id:0,count:0};
            remaining--;
          }
          if(remaining){showMessage('Could not load recipe ingredients');return false;}
        }
        const targetIndex=indices[y*size+x];
        craftingGrid[targetIndex]={id,count:1};
      }
      updateUI();
      populateRecipes();
      showMessage('Ingredients loaded — select the result to craft');
      scheduleSave();
      return true;
    }

    function populateRecipes() {
      if (!recipeElement) return;

      const table = craftingTableOpen;
      const size = table ? 3 : 2;
      const indices = getCraftGridIndices();
      const match = matchCraftingRecipe();
      activeCraftMatch = match;

      const title = table ? 'CRAFTING TABLE' : 'PLAYER CRAFTING';
      const instruction = table
        ? 'Drag stacks from your inventory into the 3×3 grid, or tap a square then tap an item.'
        : 'Drag items into the 2×2 grid. A Crafting Table unlocks 3×3 recipes.';

      recipeElement.innerHTML = `
        <div class="pc-craft-heading">
          <strong>${title}</strong>
          <span>${table ? '3 × 3' : '2 × 2'}</span>
        </div>
        <div class="pc-craft-instruction">${instruction}</div>
        <div class="pc-craft-workbench">
          <div id="pc-craft-grid" class="pc-craft-grid ${table ? 'three' : 'two'}"></div>
          <div class="pc-craft-arrow">➜</div>
          <button type="button" id="pc-craft-output" class="pc-craft-output" aria-label="Crafting result"></button>
        </div>
        <div id="pc-craft-result-name" class="pc-craft-result-name">${match ? escapeHTML(match.recipe.name) : 'Place ingredients to see a result'}</div>
        <div class="pc-craft-recipe-book">
          <div class="pc-recipe-title">RECIPE GUIDE · TAP TO AUTO-FILL</div>
          <input id="pc-recipe-search" class="pc-recipe-search" type="search" placeholder="Find a recipe…" value="">
          <div class="pc-craft-recipe-list"></div>
        </div>
      `;

      const gridElement = recipeElement.querySelector('#pc-craft-grid');
      indices.forEach((gridIndex, localIndex) => {
        const slot = craftingGrid[gridIndex];
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'pc-craft-slot';
        if (gridIndex === selectedCraftSlot) button.classList.add('selected');
        if (slot.id) {
          button.innerHTML = `${itemIconMarkup(slot.id, 'large')}<small>${slot.count}</small>`;
          button.title = `${BLOCKS[slot.id]?.name || 'Item'} ×${slot.count} — drag to inventory or click to return one`;
        } else {
          button.innerHTML = '<span class="pc-craft-plus">+</span>';
          button.title = 'Drag an item here or select this square then tap an inventory item';
        }
        enableSlotDrag(button, { type: 'craft', index: gridIndex });
        button.dataset.slotType = 'craft';
        button.dataset.slotIndex = String(gridIndex);
        button.addEventListener('click', () => {
          if (slot.id) {
            returnCraftingItem(gridIndex);
          } else {
            selectedCraftSlot = gridIndex;
            populateRecipes();
          }
        });
        gridElement.appendChild(button);
      });

      const outputButton = recipeElement.querySelector('#pc-craft-output');
      if (match) {
        outputButton.innerHTML = `${itemIconMarkup(match.recipe.output.id, 'large')}<small>×${match.recipe.output.count}</small>`;
        outputButton.classList.add('available');
        enableSlotDrag(outputButton, { type: 'craft-output' });
        outputButton.title = 'Click to craft ' + match.recipe.name + ' · Shift-click to craft stack';
        outputButton.addEventListener('click', craftFromGrid);
      } else {
        outputButton.innerHTML = '<span class="pc-craft-empty">?</span>';
        outputButton.disabled = true;
      }

      const recipeList = recipeElement.querySelector('.pc-craft-recipe-list');
      RECIPES.forEach(recipe => {
        const row = document.createElement('button');
        row.type='button';
        row.className = 'pc-craft-recipe-row';
        row.textContent = `${recipe.name}  ·  ${recipe.pattern.map(r => r.map(id => id ? (BLOCKS[id]?.name || 'Mod item') : '·').join(' ')).join(' / ')}`;
        row.addEventListener('click',()=>quickFillRecipe(recipe));
        recipeList.appendChild(row);
      });
      const recipeSearch=recipeElement.querySelector('#pc-recipe-search');
      if(recipeSearch)recipeSearch.addEventListener('input',()=>{
        const query=recipeSearch.value.trim().toLowerCase();
        recipeList.querySelectorAll('.pc-craft-recipe-row').forEach(row=>{
          row.hidden=query&&!row.textContent.toLowerCase().includes(query);
        });
      });
    }

    const COLLISION_UNLOADED = -1;

    function getCollisionBlock(x, y, z) {
      x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
      if (y < WORLD_MIN_Y) return 7;
      if (y > WORLD_MAX_Y) return 0;
      const chunk = chunks.get(key2(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE)));
      // Keep "not generated yet" distinct from bedrock. Movement treats an
      // unloaded footprint as temporarily blocked, never as a real floor.
      if (!chunk || !chunk.generationComplete) return COLLISION_UNLOADED;
      return chunk.blocks[chunkIndex(mod(x, CHUNK_SIZE), y, mod(z, CHUNK_SIZE))];
    }

    function blockCollisionTop(blockId, blockY) {
      if (blockId === 57) return blockY + 0.62;
      if (blockId === 112) return blockY + 0.50;
      return blockY + 1;
    }

    function collidesAt(x, y, z) {
      const minX = Math.floor(x - player.radius);
      const maxX = Math.floor(x + player.radius);
      const minY = Math.floor(y + 0.001);
      const maxY = Math.floor(y + player.height - 0.05);
      const minZ = Math.floor(z - player.radius);
      const maxZ = Math.floor(z + player.radius);
      for (let by = minY; by <= maxY; by++) {
        for (let bz = minZ; bz <= maxZ; bz++) {
          for (let bx = minX; bx <= maxX; bx++) {
            const blockId = getCollisionBlock(bx, by, bz);
            if (blockId === COLLISION_UNLOADED) return true;
            if (!BLOCKS[blockId] || !BLOCKS[blockId].solid) continue;
            if (blockId === 57) {
              if (y < by + 0.62 && y + player.height > by + 0.09) return true;
            } else if (blockId === 112) {
              if (y < by + 0.50 && y + player.height > by) return true;
            } else if (blockId === 110 || blockId === 131) {
              // Closed oak doors are thin panels, not full solid cubes.
              if (y < by + 1 && y + player.height > by &&
                  z + player.radius > bz + 0.43 && z - player.radius < bz + 0.57) return true;
            } else if (blockId === 111) {
              // Stair collision: a full-width lower half plus a raised rear half.
              const lowerHalf = y < by + 0.50 && y + player.height > by;
              const raisedHalf = y < by + 1 && y + player.height > by + 0.50 &&
                z + player.radius > bz + 0.50;
              if (lowerHalf || raisedHalf) return true;
            } else {
              return true;
            }
          }
        }
      }
      for (const animal of animals) {
        const hitbox = getAnimalHitbox(animal);
        const verticalOverlap = y < animal.y + hitbox.height - 0.04 && y + player.height > animal.y + 0.04;
        if (verticalOverlap &&
            Math.abs(x-animal.x) < player.radius + hitbox.radius &&
            Math.abs(z-animal.z) < player.radius + hitbox.radius) return true;
      }
      return false;
    }

    // Find a real top face crossed during downward movement. A side-wall
    // overlap must not be mistaken for a landing surface.
    function findLandingSurface(x, z, fromY, toY) {
      const minX = Math.floor(x - player.radius);
      const maxX = Math.floor(x + player.radius);
      const minZ = Math.floor(z - player.radius);
      const maxZ = Math.floor(z + player.radius);
      const minY = Math.max(WORLD_MIN_Y, Math.floor(toY) - 1);
      const maxY = Math.min(WORLD_MAX_Y, Math.floor(fromY));
      let highestTop = null;
      for (let by = minY; by <= maxY; by++) {
        for (let bz = minZ; bz <= maxZ; bz++) {
          for (let bx = minX; bx <= maxX; bx++) {
            const blockId = getCollisionBlock(bx, by, bz);
            if (blockId === COLLISION_UNLOADED) continue;
            if (!BLOCKS[blockId] || !BLOCKS[blockId].solid) continue;
            const top = blockCollisionTop(blockId, by);
            if (top <= fromY + 0.002 && top >= toY - 0.002 &&
                (highestTop === null || top > highestTop)) highestTop = top;
          }
        }
      }
      return highestTop;
    }

    function hasGroundSupport(x = player.x, y = player.y, z = player.z) {
      const by = Math.floor(y - 0.045);
      const minX = Math.floor(x - player.radius + 0.04);
      const maxX = Math.floor(x + player.radius - 0.04);
      const minZ = Math.floor(z - player.radius + 0.04);
      const maxZ = Math.floor(z + player.radius - 0.04);
      for (let bz = minZ; bz <= maxZ; bz++) {
        for (let bx = minX; bx <= maxX; bx++) {
          const blockId = getCollisionBlock(bx, by, bz);
          if (blockId === COLLISION_UNLOADED) continue;
          if (!BLOCKS[blockId] || !BLOCKS[blockId].solid) continue;
          const top = blockCollisionTop(blockId, by);
          if (top >= y - 0.11 && top <= y + 0.035) return true;
        }
      }
      return false;
    }

    // Spawn/teleport/flight recovery works in both modes. Creative mode used to
    // skip this path, so players could disable flight while inside terrain.
    function liftPlayerOutOfBlocks() {
      const cx = floorDiv(Math.floor(player.x), CHUNK_SIZE);
      const cz = floorDiv(Math.floor(player.z), CHUNK_SIZE);
      if (!chunks.has(key2(cx, cz))) getChunk(cx, cz);
      if (!collidesAt(player.x, player.y, player.z)) {
        onGround = hasGroundSupport();
        return false;
      }

      const originalY = player.y;
      for (let offset = 0.25; offset <= 12.0; offset += 0.25) {
        const candidateY = originalY + offset;
        if (candidateY > WORLD_MAX_Y - player.height) break;
        if (!collidesAt(player.x, candidateY, player.z)) {
          player.y = candidateY;
          verticalVelocity = 0;
          onGround = hasGroundSupport();
          camera.x = player.x;
          camera.y = player.y + 1.62;
          camera.z = player.z;
          return true;
        }
      }

      const surfaceY = Math.min(WORLD_MAX_Y - player.height, heightAt(Math.floor(player.x), Math.floor(player.z)) + 2);
      if (!collidesAt(player.x, surfaceY, player.z)) {
        player.y = surfaceY;
        verticalVelocity = 0;
        onGround = hasGroundSupport();
        camera.x = player.x;
        camera.y = player.y + 1.62;
        camera.z = player.z;
        return true;
      }
      return false;
    }

    function toggleCreativeFlight() {
      if (mode !== 'creative') return;
      const disabling = fly;
      fly = !fly;
      verticalVelocity = 0;
      if (disabling) {
        liftPlayerOutOfBlocks();
        onGround = hasGroundSupport();
      } else {
        onGround = false;
      }
      showMessage(fly ? 'Flight enabled' : 'Flight disabled');
    }

    function makeBoxWireframe(x, y, z, size = 1.002, offset = -0.001) {
      const x0 = x + offset, x1 = x + size + offset;
      const y0 = y + offset, y1 = y + size + offset;
      const z0 = z + offset, z1 = z + size + offset;
      return [
        x0, y0, z0, x1, y0, z0,
        x1, y0, z0, x1, y0, z1,
        x1, y0, z1, x0, y0, z1,
        x0, y0, z1, x0, y0, z0,
        x0, y1, z0, x1, y1, z0,
        x1, y1, z0, x1, y1, z1,
        x1, y1, z1, x0, y1, z1,
        x0, y1, z1, x0, y1, z0,
        x0, y0, z0, x0, y1, z0,
        x1, y0, z0, x1, y1, z0,
        x1, y0, z1, x1, y1, z1,
        x0, y0, z1, x0, y1, z1
      ];
    }

    function getBridgingHit(blockId) {
      if (!blockId || !BLOCKS[blockId] || !BLOCKS[blockId].solid) return null;
      const dir = getDirection();
      if (dir[1] > 0.32) return null;

      const feetBlockY = Math.floor(player.y - 0.15);
      const bridgeLevels = [feetBlockY, feetBlockY - 1, feetBlockY + 1];
      const neighbors = [
        { dx: -1, dy: 0, dz: 0, nx: 1, ny: 0, nz: 0 },
        { dx: 1, dy: 0, dz: 0, nx: -1, ny: 0, nz: 0 },
        { dx: 0, dy: 0, dz: -1, nx: 0, ny: 0, nz: 1 },
        { dx: 0, dy: 0, dz: 1, nx: 0, ny: 0, nz: -1 },
        { dx: 0, dy: -1, dz: 0, nx: 0, ny: 1, nz: 0 }
      ];

      let bestHit = null;
      let bestDist = Infinity;

      if (Math.abs(dir[1]) > 0.04) {
        for (const by of bridgeLevels) {
          if (by < WORLD_MIN_Y + 1 || by > WORLD_MAX_Y - 1) continue;
          const planeY = by + 1.0;
          const t = (planeY - camera.y) / dir[1];
          if (t <= 0.35 || t > 5.5) continue;

          const ix = camera.x + dir[0] * t;
          const iz = camera.z + dir[2] * t;
          const bx = Math.floor(ix);
          const bz = Math.floor(iz);

          if (getLoadedBlock(bx, by, bz) !== 0) continue;

          if (bx + 1 > player.x - player.radius && bx < player.x + player.radius &&
              by + 0.90 > player.y && by < player.y + player.height &&
              bz + 1 > player.z - player.radius && bz < player.z + player.radius) {
            continue;
          }

          for (const n of neighbors) {
            const nx = bx + n.dx;
            const ny = by + n.dy;
            const nz = bz + n.dz;
            const nid = getLoadedBlock(nx, ny, nz);
            if (nid && BLOCKS[nid] && BLOCKS[nid].solid) {
              const distFromPlayer = Math.hypot(bx + 0.5 - player.x, bz + 0.5 - player.z);
              if (distFromPlayer <= 4.8 && t < bestDist) {
                bestDist = t;
                bestHit = {
                  x: nx, y: ny, z: nz,
                  px: bx, py: by, pz: bz,
                  nx: n.nx, ny: n.ny, nz: n.nz,
                  id: nid,
                  distance: t,
                  isBridge: true
                };
              }
            }
          }
        }
      }

      if (!bestHit) {
        const curFeetX = Math.floor(player.x);
        const curFeetZ = Math.floor(player.z);
        const supportId = getLoadedBlock(curFeetX, feetBlockY, curFeetZ);

        if (supportId && BLOCKS[supportId] && BLOCKS[supportId].solid) {
          const candidateOffsets = [
            { ox: 1, oz: 0, nx: -1, nz: 0 },
            { ox: -1, oz: 0, nx: 1, nz: 0 },
            { ox: 0, oz: 1, nx: 0, nz: -1 },
            { ox: 0, oz: -1, nx: 0, nz: 1 }
          ];

          let bestEdgeScore = -1;
          for (const off of candidateOffsets) {
            const bx = curFeetX + off.ox;
            const by = feetBlockY;
            const bz = curFeetZ + off.oz;
            if (getLoadedBlock(bx, by, bz) === 0) {
              const toBlockX = (bx + 0.5) - camera.x;
              const toBlockZ = (bz + 0.5) - camera.z;
              const len = Math.hypot(toBlockX, toBlockZ) || 1;
              const dot = (toBlockX / len) * dir[0] + (toBlockZ / len) * dir[2];
              if (dot > 0.35 && dot > bestEdgeScore) {
                if (!(bx + 1 > player.x - player.radius && bx < player.x + player.radius &&
                      by + 0.90 > player.y && by < player.y + player.height &&
                      bz + 1 > player.z - player.radius && bz < player.z + player.radius)) {
                  bestEdgeScore = dot;
                  bestHit = {
                    x: curFeetX, y: by, z: curFeetZ,
                    px: bx, py: by, pz: bz,
                    nx: off.ox, ny: 0, nz: off.oz,
                    id: supportId,
                    distance: Math.hypot(toBlockX, toBlockZ),
                    isBridge: true
                  };
                }
              }
            }
          }
        }
      }

      return bestHit;
    }

    function placeBlockNow() {
      const selected = inventory[selectedSlot];
      const blockId = selected && selected.id > 0 && selected.count > 0 ? selected.id : 0;
      if (!blockId || !BLOCKS[blockId]) return;
      const selectedDefinition = BLOCKS[blockId];
      // Inventory items are not world blocks. Only solid blocks and explicitly
      // placeable non-solid objects (plants, torches, controls, etc.) may be placed.
      if (!selectedDefinition.solid && !selectedDefinition.placeable && blockId !== 134 && blockId !== 135) {
        if (blockId === 18) showMessage('Sticks are crafting items and cannot be placed');
        return;
      }
      let hit = raycast(MAX_RAY_DISTANCE, blockId === 134);
      if (!hit && selectedDefinition.solid) {
        hit = getBridgingHit(blockId);
      }
      if (!hit) return;

      // Empty buckets collect source blocks; flowing water is not collectable.
      if (blockId === 134) {
        if (hit.id !== 64) { showMessage('A bucket can collect a source block'); return; }
        if (!setBlock(hit.x, hit.y, hit.z, AIR, true)) return;
        removeSelectedItem();
        addItem(135, 1);
        playSound('pickup', 64);
        showMessage('Water bucket filled');
        return;
      }

      // Hoes till grass and dirt into farmland
      if (blockId >= 183 && blockId <= 185) {
        if ((hit.id === 1 || hit.id === 2) && getLoadedBlock(hit.x, hit.y + 1, hit.z) === 0) {
          let hydrated = weatherState.intensity > 0.20;
          if (!hydrated) {
            for (let dx = -4; dx <= 4 && !hydrated; dx++) {
              for (let dz = -4; dz <= 4 && !hydrated; dz++) {
                for (let dy = -1; dy <= 1 && !hydrated; dy++) {
                  if (isWaterBlock(getLoadedBlock(hit.x + dx, hit.y + dy, hit.z + dz))) hydrated = true;
                }
              }
            }
          }
          if (setBlock(hit.x, hit.y, hit.z, hydrated ? 172 : 171, true)) {
            playSound('place', 2);
            showMessage(hydrated ? 'Tilled hydrated farmland' : 'Tilled farmland');
          }
          return;
        }
      }

      // Planting seeds or carrots onto farmland
      if (blockId === 186 || blockId === 189) {
        if ((hit.id === 171 || hit.id === 172) && getLoadedBlock(hit.x, hit.y + 1, hit.z) === 0) {
          const cropId = blockId === 186 ? 173 : 177;
          if (setBlock(hit.x, hit.y + 1, hit.z, cropId, true)) {
            removeSelectedItem();
            playSound('place', 1);
            showMessage(blockId === 186 ? 'Planted wheat seeds' : 'Planted carrot');
          }
          return;
        }
      }

      // Bone Meal fertilization accelerates crop growth or blooms wildflowers on grass
      if (blockId === 194) {
        const crop = hit.id;
        if ((crop >= 173 && crop <= 175) || (crop >= 177 && crop <= 179)) {
          const matureStage = crop <= 176 ? 176 : 180;
          const nextStage = Math.min(matureStage, crop + 1 + (Math.random() < 0.5 ? 1 : 0));
          if (setBlock(hit.x, hit.y, hit.z, nextStage, true)) {
            removeSelectedItem();
            playSound('place', 1);
            if (typeof spawnBoneMealParticles === 'function') spawnBoneMealParticles(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
            showMessage('Fertilized crop');
          }
          return;
        }
        if (hit.id === 1 && hit.ny === 1) {
          let bloomed = 0;
          const flora = [136, 136, 137, 138, 139, 140, 143];
          for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
            const gx = hit.x + dx, gz = hit.z + dz;
            if (getLoadedBlock(gx, hit.y, gz) === 1 && getLoadedBlock(gx, hit.y + 1, gz) === AIR) {
              if ((dx === 0 && dz === 0) || Math.random() < 0.58) {
                const plantId = flora[Math.floor(Math.random() * flora.length)];
                if (setBlock(gx, hit.y + 1, gz, plantId, true)) bloomed++;
              }
            }
          }
          if (bloomed > 0) {
            removeSelectedItem();
            playSound('place', 1);
            if (typeof spawnBoneMealParticles === 'function') spawnBoneMealParticles(hit.x + 0.5, hit.y + 1.0, hit.z + 0.5);
            showMessage('Bloomed wildflowers & tall grass');
          }
          return;
        }
      }

      // Filled buckets place a fresh source on the face being targeted.
      if (blockId === 135) {
        const x = hit.px, y = hit.py, z = hit.pz;
        if (canPlaceBlock && !canPlaceBlock({ x, y, z, hit, liquid: true })) {
          showMessage('Water placement is disabled in this challenge');
          return;
        }
        if (y < WORLD_MIN_Y + 1 || y > WORLD_MAX_Y || getLoadedBlock(x,y,z) !== AIR) return;
        const targetChunk = chunks.get(key2(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE)));
        if (!targetChunk) { showMessage('That area is still loading'); return; }
        if (x + 1 > player.x - player.radius && x < player.x + player.radius &&
            y + 1 > player.y && y < player.y + player.height &&
            z + 1 > player.z - player.radius && z < player.z + player.radius) return;
        if (!setBlock(x,y,z,64,true)) return;
        removeSelectedItem();
        addItem(134,1);
        playSound('swim',64,{x:x+0.5,y:y+0.5,z:z+0.5});
        showMessage('Water placed');
        return;
      }

      if (getLoadedBlock(hit.x, hit.y, hit.z) !== hit.id) return;
      if (canPlaceBlock && !canPlaceBlock({ x: hit.px, y: hit.py, z: hit.pz, hit })) {
        showMessage('Block placing is disabled in this challenge');
        return;
      }
      const x = hit.px, y = hit.py, z = hit.pz;
      if (y < WORLD_MIN_Y + 1 || y > WORLD_MAX_Y) return;
      const targetChunk = chunks.get(key2(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE)));
      if (!targetChunk) { showMessage('That area is still loading'); return; }
      if (getLoadedBlock(x, y, z) !== 0) return;
      if (blockId === 110) {
        if (x + 1 > player.x - player.radius && x < player.x + player.radius &&
            y + 2 > player.y && y + 1 < player.y + player.height &&
            z + 1 > player.z - player.radius && z < player.z + player.radius) return;
        if (y + 1 > WORLD_MAX_Y || getLoadedBlock(x,y+1,z) !== 0) { showMessage('A door needs two clear blocks of space'); return; }
        if (!setBlock(x,y,z,110,true)) return;
        if (!setBlock(x,y+1,z,131,true)) { setBlock(x,y,z,0,true); return; }
        removeSelectedItem(); playSound('door',110,{x:x+0.5,y:y+1,z:z+0.5}); showMessage('Oak door placed'); return;
      }
      const yCheck = (hit && hit.isBridge) ? y + 0.90 : y + 0.98;
      if (x + 1 > player.x - player.radius && x < player.x + player.radius &&
          yCheck > player.y && y < player.y + player.height &&
          z + 1 > player.z - player.radius && z < player.z + player.radius) return;
      if (!setBlock(x, y, z, blockId, true)) return;
      if (blockId === 181) {
        chestStates.set(`${x},${y},${z}`, Array.from({ length: 27 }, () => ({ id: 0, count: 0 })));
      }
      removeSelectedItem();
      playSound('place', blockId, { x: x + 0.5, y: y + 0.5, z: z + 0.5 });
      showMessage((BLOCKS[blockId].name || 'Block') + ' placed');
    }
    function requestPlaceBlock() {
      if (paused || inventoryOpen || dead || placeQueued) return;
      if (eatSelectedFood()) return;
      placeRequestHit = raycast(MAX_RAY_DISTANCE);
      if (!placeRequestHit) {
        const selected = inventory[selectedSlot];
        const blockId = selected && selected.id > 0 && selected.count > 0 ? selected.id : 0;
        if (blockId && BLOCKS[blockId] && BLOCKS[blockId].solid) {
          placeRequestHit = getBridgingHit(blockId);
        }
      }
      if (!placeRequestHit) return;
      // Execute placement in the input handler; don't make clicks/taps wait in a queue.
      placeQueued = false;
      placeDelayRemaining = 0;
      placeBlockNow();
      placeRequestHit = null;
      placeRepeatTimer = PLACE_REPEAT_DELAY;
    }

    function updatePlacement(dt) {
      if (paused || inventoryOpen || dead) {
        placeQueued = false;
        placeRequestHit = null;
        placeDelayRemaining = 0;
        return;
      }

      if (placeQueued) {
        placeDelayRemaining -= dt;
        if (placeDelayRemaining <= 0) {
          placeQueued = false;
          placeRequestHit = null;
          placeBlockNow();
          placeRepeatTimer = PLACE_REPEAT_DELAY;
        }
        return;
      }

      if (placeHeld) {
        placeRepeatTimer -= dt;
        if (placeRepeatTimer <= 0) {
          placeBlockNow();
          placeRepeatTimer = PLACE_REPEAT_DELAY;
        }
      }
    }

    function selectSlot(index) {
      const previousSlot = selectedSlot;
      selectedSlot = mod(index, 9);
      updateUI();
      if (selectedSlot !== previousSlot) {
        playSound('ui_click', 0);
        const selected = inventory[selectedSlot];
        const selectedName = selected && selected.id && BLOCKS[selected.id]
          ? BLOCKS[selected.id].name
          : 'Empty slot';
        showMessage('Selected: ' + selectedName);
      }
    }

    function returnAllCraftingItems() {
      const totals = new Map();
      for (const slot of craftingGrid) {
        if (slot.id && slot.count > 0) {
          totals.set(slot.id, (totals.get(slot.id) || 0) + slot.count);
        }
      }
      for (const [id, count] of totals) {
        if (mode !== 'creative' && !canFitOutput(id, count)) {
          showMessage('Inventory full — remove some items before closing');
          return false;
        }
      }
      for (const slot of craftingGrid) {
        if (slot.id && slot.count > 0 && mode !== 'creative') {
          addItem(slot.id, slot.count);
        }
        slot.id = 0;
        slot.count = 0;
      }
      return true;
    }

    function toggleInventory(force, station) {
      const nextOpen = typeof force === 'boolean' ? force : !inventoryOpen;

      if (nextOpen && !inventoryOpen) {
        const targeted = station === 'table' ? null : station === 'furnace' ? null : station === 'chest' ? null : raycast(5);
        craftingTableOpen = station === 'table' || (!!targeted && targeted.id === 17);
        furnaceOpen = station === 'furnace' || (!!targeted && targeted.id === 34);
        chestOpen = station === 'chest' || (!!targeted && targeted.id === 181);
        if (chestOpen && targeted && targeted.id === 181) {
          activeChestCoord = `${targeted.x},${targeted.y},${targeted.z}`;
          if (!chestStates.has(activeChestCoord)) {
            if (!edits.has(activeChestCoord)) seedWayshrineChest(activeChestCoord, targeted);
            else chestStates.set(activeChestCoord, Array.from({ length: 27 }, () => ({ id: 0, count: 0 })));
          }
        }
        if (furnaceOpen && targeted && targeted.id === 34) activateFurnace(targeted);
        const visibleSlots = craftingTableOpen ? [0,1,2,3,4,5,6,7,8] : [0,1,3,4];
        if (!visibleSlots.includes(selectedCraftSlot)) selectedCraftSlot = visibleSlots[0];
        if (craftingTableOpen || furnaceOpen || chestOpen) setInventoryTab('inventory');
        else setInventoryTab(mode === 'creative' ? 'creative' : 'inventory');
      } else if (!nextOpen && inventoryOpen) {
        // Closing a crafting screen returns unused ingredients to the inventory.
        if (!returnAllCraftingItems()) return;
        craftingTableOpen = false;
        furnaceOpen = false;
        chestOpen = false;
        activeChestCoord = null;
      }

      inventoryOpen = nextOpen;
      if (inventoryPanel) {
        inventoryPanel.style.display = inventoryOpen ? 'flex' : 'none';
        inventoryPanel.classList.toggle('pc-furnace-mode', furnaceOpen);
        inventoryPanel.classList.toggle('pc-chest-mode', chestOpen);
      }
      const invScreen = uiRoot && uiRoot.querySelector('#pc-inventory-screen');
      const creativeScreen = uiRoot && uiRoot.querySelector('#pc-creative-screen');
      if (invScreen) invScreen.style.display = inventoryOpen && inventoryTab === 'inventory' ? 'grid' : 'none';
      if (creativeScreen) creativeScreen.style.display = inventoryOpen && !furnaceOpen && !chestOpen && inventoryTab === 'creative' ? 'flex' : 'none';
      if (furnacePanel) furnacePanel.style.display = inventoryOpen && furnaceOpen ? 'flex' : 'none';
      if (chestPanel) chestPanel.style.display = inventoryOpen && chestOpen ? 'flex' : 'none';
      if (inventoryOpen && document.pointerLockElement === canvas) document.exitPointerLock();
      if (inventoryOpen) {
        placeQueued = false;
        placeDelayRemaining = 0;
        placeHeld = false;
        if (chestOpen) { refreshChestUI(); showMessage('Storage Chest · 27 slots'); }
        else if (furnaceOpen) { refreshFurnaceUI(); showMessage('Furnace · smelting'); }
        else { populateRecipes(); if (inventoryTab === 'creative') populateCreativeCatalog(); if (craftingTableOpen) showMessage('Crafting Table · 3×3 crafting'); }
        const title = uiRoot && uiRoot.querySelector('#pc-inventory-title');
        if (title) title.textContent = chestOpen ? 'BOXCRAFT · STORAGE CHEST' : furnaceOpen ? 'BOXCRAFT · FURNACE' : craftingTableOpen ? 'BOXCRAFT · CRAFTING TABLE' : inventoryTab === 'creative' ? 'BOXCRAFT · CREATIVE' : 'BOXCRAFT · INVENTORY';
      }
      updateUI();
    }

    function openChest(hit) {
      if (!hit) hit = raycast(5);
      if (!hit || hit.id !== 181) { showMessage('Look at a Storage Chest first'); return false; }
      activeChestCoord = `${hit.x},${hit.y},${hit.z}`;
      if (!chestStates.has(activeChestCoord)) {
        if (!edits.has(activeChestCoord)) seedWayshrineChest(activeChestCoord, hit);
        else chestStates.set(activeChestCoord, Array.from({ length: 27 }, () => ({ id: 0, count: 0 })));
      }
      toggleInventory(true, 'chest');
      playSound('chest', 181, { x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 });
      return true;
    }

    function openCraftingTable() {
      const hit = raycast(5);
      if (!hit || hit.id !== 17) { showMessage('Look at a Crafting Table first'); return false; }
      toggleInventory(true, 'table');
      playSound('ui_click', 17);
      return true;
    }
    function openFurnace() {
      const hit = raycast(5);
      if (!hit || hit.id !== 34) { showMessage('Look at a Furnace first'); return false; }
      activateFurnace(hit);
      toggleInventory(true, 'furnace');
      playSound('ui_click', 34);
      return true;
    }

    function setPaused(value) {
      paused = !!value;
      keys.clear();
      activeActionPointers.clear();
      activeActionCounts.clear();
      stopBreaking();
      placeHeld = false;
      placeQueued = false;
      placeRequestHit = null;
      placeDelayRemaining = 0;
      if (paused && document.pointerLockElement === canvas) document.exitPointerLock();
      applyAudioBusGains();
    }

    function showMessage(message) {
      if (!messageElement) return;
      messageElement.textContent = message;
      messageElement.classList.add('visible');
      clearTimeout(showMessage.timer);
      showMessage.timer = setTimeout(() => messageElement && messageElement.classList.remove('visible'), 1300);
    }

    function resolveSlotRef(ref) {
      if (!ref) return null;
      if (ref.type === 'inventory') return inventory[ref.index] || null;
      if (ref.type === 'craft') return craftingGrid[ref.index] || null;
      if (ref.type === 'armor') return equippedArmor[ref.slot] || null;
      if (ref.type === 'furnace') return furnaceState[ref.slot] || null;
      if (ref.type === 'chest') {
        const chest = chestStates.get(activeChestCoord);
        return chest ? chest[ref.index] || null : null;
      }
      return null;
    }
    function setSlotRef(ref, slot) {
      if (!ref) return;
      if (ref.type === 'inventory') inventory[ref.index] = slot;
      else if (ref.type === 'craft') craftingGrid[ref.index] = slot;
      else if (ref.type === 'armor') equippedArmor[ref.slot] = slot;
      else if (ref.type === 'furnace') furnaceState[ref.slot] = slot;
      else if (ref.type === 'chest') {
        const chest = chestStates.get(activeChestCoord);
        if (chest) chest[ref.index] = slot;
      }
    }
    function slotAccepts(ref, slot) {
      if (!ref || !slot || !slot.id) return false;
      if (ref.type === 'chest') return true;
      if (ref.type === 'armor') return armorSlotForItem(slot.id) === ref.slot;
      if (ref.type === 'furnace') {
        if (ref.slot === 'input') return !!SMELT_RECIPES[slot.id];
        if (ref.slot === 'fuel') return fuelSeconds(slot.id) > 0;
        return false;
      }
      return ref.type === 'inventory' || ref.type === 'craft';
    }
    function handleSlotDrop(sourceRef, targetRef) {
      if (!sourceRef || !targetRef) return;
      if (sourceRef.type === 'creative') {
        if (targetRef.type === 'inventory') { addCreativeItem(sourceRef.id, targetRef.index); return; }
        if (targetRef.type === 'armor' && armorSlotForItem(sourceRef.id) === targetRef.slot) {
          const old = equippedArmor[targetRef.slot];
          equippedArmor[targetRef.slot] = { id: sourceRef.id, count: 1 };
          if (old.id) addCreativeItem(old.id);
          updateUI(); scheduleSave();
        }
        return;
      }
      if (sourceRef.type === 'craft-output') {
        if (targetRef.type === 'inventory') craftFromGrid(targetRef.index);
        return;
      }
      if (sourceRef.type === 'furnace' && sourceRef.slot === 'output') {
        if (targetRef.type !== 'inventory') return;
        const out = furnaceState.output;
        if (!out.id || !canFitOutput(out.id, out.count)) return;
        const target = inventory[targetRef.index];
        if (target.id && target.id !== out.id) return;
        const capacity = itemMaxStack(out.id) - target.count;
        const moved = Math.min(capacity, out.count);
        target.id = out.id; target.count += moved; out.count -= moved;
        if (out.count <= 0) furnaceState.output = { id: 0, count: 0 };
        updateUI(); refreshFurnaceUI(); scheduleSave(); return;
      }
      const source = resolveSlotRef(sourceRef);
      const target = resolveSlotRef(targetRef);
      if (!source || !target || !source.id || source.count <= 0) return;
      if (sourceRef.type === targetRef.type && sourceRef.index === targetRef.index && sourceRef.slot === targetRef.slot) return;
      if (!slotAccepts(targetRef, source)) { showMessage('That item does not fit in this slot'); return; }
      if (targetRef.type === 'furnace' && targetRef.slot === 'output') return;
      if (target.id && target.id !== source.id && !slotAccepts(sourceRef, target)) { showMessage('The items cannot be swapped'); return; }
      const sourceCopy = { id: source.id, count: source.count };
      const targetCopy = { id: target.id, count: target.count };
      if (target.id === source.id && targetRef.type !== 'armor' && targetRef.type !== 'furnace') {
        const moved = Math.min(itemMaxStack(target.id) - target.count, source.count);
        if (moved <= 0) return;
        target.count += moved; source.count -= moved;
        if (source.count <= 0) { source.id = 0; source.count = 0; }
      } else {
        setSlotRef(targetRef, sourceCopy);
        setSlotRef(sourceRef, targetCopy);
      }
      updateUI();
      if (inventoryOpen) populateRecipes();
      if (furnaceOpen) refreshFurnaceUI();
      scheduleSave();
    }
    function enableSlotDrag(element, ref) {
      element.draggable = true;
      element.addEventListener('dragstart', event => {
        try { event.dataTransfer.setData('application/x-picocraft-slot', JSON.stringify(ref)); event.dataTransfer.effectAllowed = 'move'; } catch (_) {}
        element.classList.add('dragging');
      });
      element.addEventListener('dragend', () => element.classList.remove('dragging'));
      element.addEventListener('dragover', event => { event.preventDefault(); element.classList.add('drag-over'); });
      element.addEventListener('dragleave', () => element.classList.remove('drag-over'));
      element.addEventListener('drop', event => {
        event.preventDefault(); element.classList.remove('drag-over');
        let sourceRef = null;
        try { sourceRef = JSON.parse(event.dataTransfer.getData('application/x-picocraft-slot')); } catch (_) {}
        if (sourceRef) handleSlotDrop(sourceRef, ref);
      });
    }
    function equipArmorFromInventory(index) {
      const item = inventory[index];
      const slotName = armorSlotForItem(item.id);
      if (!slotName) return false;
      const old = equippedArmor[slotName];
      equippedArmor[slotName] = { id: item.id, count: 1 };
      item.count--;
      if (item.count <= 0) inventory[index] = { id: 0, count: 0 };
      if (old.id) { if (mode === 'creative') addCreativeItem(old.id); else addItem(old.id, 1); }
      showMessage('Equipped ' + BLOCKS[equippedArmor[slotName].id].name);
      updateUI(); scheduleSave();
      return true;
    }
    function unequipArmor(slotName) {
      const slot = equippedArmor[slotName];
      if (!slot || !slot.id) return;
      if (!canFitOutput(slot.id, 1)) { showMessage('Make room in your inventory first'); return; }
      if (mode === 'creative') addCreativeItem(slot.id); else addItem(slot.id, 1);
      equippedArmor[slotName] = { id: 0, count: 0 };
      updateUI(); scheduleSave();
    }
    function refreshChestUI() {
      if (!chestGrid || !activeChestCoord) return;
      const slots = chestStates.get(activeChestCoord) || [];
      chestGrid.innerHTML = '';
      for (let i = 0; i < 27; i++) {
        const item = slots[i] || { id: 0, count: 0 };
        const slotEl = document.createElement('div');
        slotEl.className = 'pc-slot pc-chest-slot' + (item.id ? ' filled' : '');
        slotEl.dataset.chestIndex = String(i);
        slotEl.title = item.id ? BLOCKS[item.id].name + ' (x' + item.count + ')' : 'Empty Storage Slot';
        if (item.id) {
          slotEl.innerHTML = `${itemIconMarkup(item.id, 'large')}${item.count > 1 ? `<small>${item.count}</small>` : ''}`;
        }
        enableSlotDrag(slotEl, { type: 'chest', index: i });
        slotEl.addEventListener('click', event => {
          if (event.shiftKey) {
            event.preventDefault();
            quickMoveChestSlot(i);
          }
        });
        chestGrid.appendChild(slotEl);
      }
    }

    function quickMoveInventoryToChest(invIndex) {
      if (!chestOpen || !activeChestCoord) return false;
      const item = inventory[invIndex];
      if (!item || !item.id || item.count <= 0) return false;
      let chest = chestStates.get(activeChestCoord);
      if (!chest) {
        chest = Array.from({ length: 27 }, () => ({ id: 0, count: 0 }));
        chestStates.set(activeChestCoord, chest);
      }
      const maxStack = itemMaxStack(item.id);
      for (let i = 0; i < 27 && item.count > 0; i++) {
        if (chest[i].id === item.id && chest[i].count < maxStack) {
          const move = Math.min(maxStack - chest[i].count, item.count);
          chest[i].count += move;
          item.count -= move;
          if (item.count <= 0) { item.id = 0; item.count = 0; break; }
        }
      }
      if (item.count > 0) {
        for (let i = 0; i < 27; i++) {
          if (!chest[i].id || chest[i].count <= 0) {
            chest[i] = { id: item.id, count: item.count };
            item.id = 0; item.count = 0;
            break;
          }
        }
      }
      finishInventoryMove();
      return true;
    }

    function quickMoveChestSlot(chestIndex) {
      if (!chestOpen || !activeChestCoord) return false;
      const chest = chestStates.get(activeChestCoord);
      if (!chest) return false;
      const item = chest[chestIndex];
      if (!item || !item.id || item.count <= 0) return false;
      if (canAddItem(item.id, item.count)) {
        addItem(item.id, item.count);
        item.id = 0; item.count = 0;
        finishInventoryMove();
        return true;
      }
      showMessage('Inventory is full');
      return false;
    }

    function finishInventoryMove(message) {
      updateUI();
      if (inventoryOpen && !furnaceOpen && !chestOpen) populateRecipes();
      if (furnaceOpen) refreshFurnaceUI();
      if (chestOpen) refreshChestUI();
      scheduleSave();
      if (message) showMessage(message);
    }

    // Shift-click quickly moves a whole stack between the hotbar and backpack.
    // Matching stacks are topped up first, then empty slots are used.
    function quickMoveInventorySlot(index) {
      if (!inventoryOpen || !Number.isInteger(index) || index < 0 || index >= inventory.length) return false;
      if (chestOpen && activeChestCoord) return quickMoveInventoryToChest(index);
      const source = inventory[index];
      if (!source || !source.id || source.count <= 0) return false;
      const targetStart = index < 9 ? 9 : 0;
      const targetEnd = index < 9 ? 36 : 9;
      const maxStack = itemMaxStack(source.id);
      let remaining = source.count;

      for (let pass = 0; pass < 2 && remaining > 0; pass++) {
        for (let targetIndex = targetStart; targetIndex < targetEnd && remaining > 0; targetIndex++) {
          const target = inventory[targetIndex];
          const canMerge = pass === 0
            ? target.id === source.id && target.count < maxStack
            : (!target.id || target.count <= 0);
          if (!canMerge) continue;
          const available = pass === 0 ? maxStack - target.count : maxStack;
          const moved = Math.min(available, remaining);
          if (moved <= 0) continue;
          if (!target.id) inventory[targetIndex] = { id: source.id, count: moved };
          else target.count += moved;
          remaining -= moved;
        }
      }

      const moved = source.count - remaining;
      if (moved <= 0) {
        showMessage(index < 9 ? 'Backpack is full' : 'Hotbar is full');
        return false;
      }
      source.count = remaining;
      if (remaining <= 0) inventory[index] = { id: 0, count: 0 };
      finishInventoryMove(moved + ' ' + BLOCKS[source.id].name + (moved === 1 ? ' moved' : ' moved') + (index < 9 ? ' to backpack' : ' to hotbar'));
      return true;
    }

    // Right-click splits half a stack into the first empty slot on the other
    // side of the inventory. It never silently discards an overflow amount.
    function splitInventoryStack(index) {
      if (!inventoryOpen || !Number.isInteger(index) || index < 0 || index >= inventory.length) return false;
      const source = inventory[index];
      if (!source || !source.id || source.count < 2 || itemMaxStack(source.id) < 2) {
        showMessage('Need at least two stackable items to split');
        return false;
      }
      const targetStart = index < 9 ? 9 : 0;
      const targetEnd = index < 9 ? 36 : 9;
      let targetIndex = -1;
      for (let i = targetStart; i < targetEnd; i++) {
        if (!inventory[i].id || inventory[i].count <= 0) { targetIndex = i; break; }
      }
      if (targetIndex < 0) {
        showMessage(index < 9 ? 'No empty backpack slot' : 'No empty hotbar slot');
        return false;
      }
      const moved = Math.floor(source.count / 2);
      if (moved < 1) return false;
      inventory[targetIndex] = { id: source.id, count: moved };
      source.count -= moved;
      finishInventoryMove('Split ' + BLOCKS[source.id].name + ' stack');
      return true;
    }

    function sortInventory() {
      // Merge partial stacks in the backpack first, then sort while keeping
      // the player's chosen hotbar arrangement intact.
      const merged = [];
      const totals = new Map();
      for (let i = 9; i < inventory.length; i++) {
        const slot = inventory[i];
        if (!slot || !slot.id || slot.count <= 0) continue;
        if (itemMaxStack(slot.id) === 1) {
          merged.push({ id: slot.id, count: 1 });
        } else {
          totals.set(slot.id, (totals.get(slot.id) || 0) + slot.count);
        }
      }
      for (const [id, total] of totals) {
        const maxStack = itemMaxStack(id);
        let remaining = total;
        while (remaining > 0) {
          const take = Math.min(maxStack, remaining);
          merged.push({ id, count: take });
          remaining -= take;
        }
      }
      merged.sort((a, b) => a.id - b.id || b.count - a.count);
      for (let i = 9; i < inventory.length; i++) inventory[i] = merged[i - 9] || { id: 0, count: 0 };
      finishInventoryMove('Backpack stacked & sorted · hotbar unchanged');
    }

    function addUI() {
      const parent = canvas.parentElement || document.body;
      const style = global.getComputedStyle ? global.getComputedStyle(parent) : null;
      if (style && style.position === 'static') parent.style.position = 'relative';

      uiRoot = document.createElement('div');
      uiRoot.id = 'pc-engine-ui';
      uiRoot.className = 'pc-engine-ui';
      uiRoot.innerHTML = `
        <div id="pc-status" class="pc-status"><span class="pc-health">♥ 20</span><span class="pc-hunger">● 20</span><span id="pc-air-status" class="pc-air-status" style="display:none">🫧 10</span><span id="pc-shield-badge" class="pc-shield-badge" style="display:none">🛡 Guard</span><span id="pc-glider-badge" class="pc-glider-badge" style="display:none">✈ Glide</span><span class="pc-armor-status">◆ 0</span><span class="pc-biome">Plains</span><span class="pc-weather">☼ Clear</span><span class="pc-time">☀ 12:00</span><span class="pc-coords">0, 0, 0</span></div>
        <div id="pc-compass" class="pc-compass" aria-label="Cardinal compass"><div class="pc-compass-window"><div id="pc-compass-track" class="pc-compass-track"></div><span class="pc-compass-center">▼</span></div><div id="pc-compass-info" class="pc-compass-info">N · 0°</div></div>
        <div id="pc-minimap" class="pc-minimap" aria-label="Terrain minimap"><canvas id="pc-minimap-canvas" width="88" height="88"></canvas><div class="pc-minimap-label">MAP · M</div></div>
        <div id="pc-spyglass-overlay" class="pc-spyglass-overlay" style="display:none"><div class="pc-spyglass-reticle"></div></div>
        <section id="pc-journey" class="pc-journey" aria-label="Frontier Journal">
          <div class="pc-journey-head"><strong>FRONTIER JOURNAL</strong><span id="pc-journey-rank">Rank 1</span></div>
          <div id="pc-journey-list"></div>
          <div class="pc-journey-foot">Press R or Use near a villager to trade. Progress saves with this world.</div>
        </section>
        <div id="pc-crosshair" class="pc-crosshair" aria-hidden="true"><span class="pc-crosshair-arm pc-crosshair-top"></span><span class="pc-crosshair-arm pc-crosshair-right"></span><span class="pc-crosshair-arm pc-crosshair-bottom"></span><span class="pc-crosshair-arm pc-crosshair-left"></span><span class="pc-crosshair-dot"></span><div id="pc-bow-meter" class="pc-bow-meter" style="display:none"><div id="pc-bow-meter-fill" class="pc-bow-meter-fill"></div></div></div>
        <div id="pc-message" class="pc-message"></div>
        <div id="pc-death-overlay" hidden style="position:absolute;inset:0;z-index:100;display:none;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;background:rgba(3,7,5,.78);backdrop-filter:blur(8px);pointer-events:auto">
          <section style="width:min(420px,100%);padding:28px 24px;text-align:center;border:1px solid rgba(255,255,255,.2);border-radius:16px;background:linear-gradient(160deg,#202a25,#101713);box-shadow:0 20px 70px #000b;color:#fff">
            <div style="font-size:11px;letter-spacing:3px;color:#a8d58a;font-weight:900">BOXCRAFT</div>
            <h2 style="font-size:32px;margin:12px 0 6px">You died</h2>
            <p style="margin:0 0 22px;color:#c5d0c4">You fell into the void. Your inventory is still with you.</p>
            <button type="button" id="pc-respawn-button" style="width:100%;padding:13px 18px;border:0;border-radius:9px;background:linear-gradient(135deg,#9bd66b,#5b9c42);color:#14200f;font-weight:900;font-size:15px;cursor:pointer">RESPAWN</button>
          </section>
        </div>
        <div id="pc-xp-bar" class="pc-xp-bar"><span id="pc-xp-level" class="pc-xp-level">Lv 0</span><div class="pc-xp-track"><div id="pc-xp-fill" class="pc-xp-fill"></div></div></div>
        <div id="pc-hotbar" class="pc-hotbar"></div>
        <div id="pc-inventory" class="pc-inventory" style="display:none">
          <div class="pc-inventory-head"><strong id="pc-inventory-title">BOXCRAFT · INVENTORY</strong><button type="button" id="pc-close-inventory">×</button></div>
          <div class="pc-tabs"><button type="button" data-pc-tab="inventory">Inventory</button><button type="button" data-pc-tab="creative">Creative Items</button><button type="button" data-pc-tab="sort" id="pc-sort-items">Sort</button></div>
          <div id="pc-inventory-screen" class="pc-inventory-screen">
            <div class="pc-player-panel"><div class="pc-player-title">PLAYER · G TO SWAP OFFHAND</div><div class="pc-equipment-slot pc-offhand-slot" id="pc-offhand-slot" title="Offhand · press G to swap">OFF</div><div class="pc-player-doll"><span>●</span><i></i><b></b></div><div class="pc-armor-slots">
              <div class="pc-equipment-slot" data-armor-slot="head" title="Helmet">⌑</div>
              <div class="pc-equipment-slot" data-armor-slot="chest" title="Chestplate">▣</div>
              <div class="pc-equipment-slot" data-armor-slot="legs" title="Leggings">Ⅱ</div>
              <div class="pc-equipment-slot" data-armor-slot="feet" title="Boots">⌟</div>
            </div><div class="pc-armor-stat" id="pc-armor-stat">Armor 0 / 7</div></div>
            <div class="pc-inventory-work"><div id="pc-recipes" class="pc-recipes"></div><div class="pc-inventory-label">INVENTORY</div><div id="pc-inventory-grid" class="pc-inventory-grid"></div><div class="pc-hotbar-label">HOTBAR · 1–9</div></div>
          </div>
          <div id="pc-creative-screen" class="pc-creative-screen" style="display:none">
            <div class="pc-creative-toolbar"><input id="pc-creative-search" type="search" placeholder="Search blocks and items…" autocomplete="off"></div>
            <div class="pc-creative-categories"><button data-category="all" class="active">All</button><button data-category="blocks">Blocks</button><button data-category="nature">Nature</button><button data-category="ores">Ores</button><button data-category="tools">Tools</button><button data-category="food">Food</button><button data-category="gear">Gear</button></div>
            <div class="pc-creative-hint">Click an item to add a stack. Drag it to a hotbar or inventory slot.</div>
            <div id="pc-creative-grid" class="pc-creative-grid"></div>
          </div>
          <div id="pc-furnace-panel" class="pc-furnace-panel" style="display:none">
            <div class="pc-furnace-title">BOXCRAFT · FURNACE</div><div class="pc-furnace-work">
              <div class="pc-furnace-input-wrap"><span>INPUT</span><button class="pc-furnace-slot" data-furnace-slot="input"></button><span>FUEL</span><button class="pc-furnace-slot" data-furnace-slot="fuel"></button></div>
              <div class="pc-furnace-meter"><div class="pc-furnace-burn"><div class="pc-furnace-burn-fill"></div></div><div class="pc-furnace-arrow"><div class="pc-furnace-cook-fill"></div></div></div>
              <div class="pc-furnace-output-wrap"><span>RESULT</span><button class="pc-furnace-slot pc-furnace-result" data-furnace-slot="output"></button></div>
            </div><p class="pc-furnace-note">Ores and raw food cook here. Coal, logs, planks and sticks work as fuel.</p>
          </div>
          <div id="pc-chest-panel" class="pc-chest-panel" style="display:none">
            <div class="pc-chest-title">BOXCRAFT · STORAGE CHEST (27 SLOTS)</div>
            <div id="pc-chest-grid" class="pc-chest-grid"></div>
            <p class="pc-chest-note">Drag or click items between chest and inventory. Shift-click to quickly transfer stacks.</p>
          </div>
        </div>
        <div class="pc-breakbar" id="pc-breakbar"><div id="pc-breakbar-fill"></div></div>
        <div id="pc-touch-controls" class="pc-touch-controls" style="display:none">
          <div class="pc-joystick" aria-label="Movement joystick"><div class="pc-joystick-knob"></div></div>
          <div class="pc-touch-actions">
            <button type="button" data-action="jump" aria-label="Jump">Jump</button>
            <button type="button" data-action="sprint" aria-label="Sprint">Run</button>
            <button type="button" data-action="break" aria-label="Break block">Mine</button>
            <button type="button" data-action="place" aria-label="Place block">Place</button>
            <button type="button" data-action="interact" aria-label="Interact with door or block">Use</button>
            <button type="button" data-action="sneak" aria-label="Sneak">Sneak</button>
            <button type="button" data-action="inventory" aria-label="Open inventory">Bag</button>
            <button type="button" data-action="drop" aria-label="Drop selected item">Drop</button>
            <button type="button" data-action="attack" aria-label="Attack player" style="display:none">Hit</button>
            <button type="button" data-action="fly" aria-label="Toggle flight" style="display:none">Fly</button>
          </div>
        </div>
        <section id="pc-debug-overlay" class="pc-debug-overlay" hidden>
          <div class="pc-debug-head"><strong>BOXCRAFT DIAGNOSTICS</strong><button type="button" id="pc-debug-close" aria-label="Close diagnostics">×</button></div>
          <pre id="pc-debug-data">Waiting for diagnostics…</pre>
          <div class="pc-debug-actions"><button type="button" id="pc-debug-run">Run checks</button><span id="pc-debug-results">Not run</span></div>
        </section>`;
      parent.appendChild(uiRoot);
      hotbarElement = uiRoot.querySelector('#pc-hotbar');
      inventoryPanel = uiRoot.querySelector('#pc-inventory');
      inventoryGrid = uiRoot.querySelector('#pc-inventory-grid');
      inventoryElement = inventoryGrid;
      recipeElement = uiRoot.querySelector('#pc-recipes');
      creativeGrid = uiRoot.querySelector('#pc-creative-grid');
      furnacePanel = uiRoot.querySelector('#pc-furnace-panel');
      chestPanel = uiRoot.querySelector('#pc-chest-panel');
      chestGrid = uiRoot.querySelector('#pc-chest-grid');
      statusElement = uiRoot.querySelector('#pc-status');
      journeyPanelElement = uiRoot.querySelector('#pc-journey');
      biomeElement = uiRoot.querySelector('.pc-biome');
      messageElement = uiRoot.querySelector('#pc-message');
      deadOverlayElement = uiRoot.querySelector('#pc-death-overlay');
      const respawnButton = uiRoot.querySelector('#pc-respawn-button');
      if (respawnButton) listen(respawnButton, 'click', respawn);
      crosshairElement = uiRoot.querySelector('#pc-crosshair');
      touchControls = uiRoot.querySelector('#pc-touch-controls');
      applyHudPosition(hudPosition);
      if (statusElement) {
        statusElement.title = 'Drag to move the status HUD';
        listen(statusElement, 'pointerdown', event => {
          if (event.pointerType === 'mouse' && event.button !== 0) return;
          const rect = statusElement.getBoundingClientRect();
          hudDragPointer = {
            id:event.pointerId,
            offsetX:event.clientX - rect.left,
            offsetY:event.clientY - rect.top
          };
          statusElement.classList.add('pc-hud-dragging');
          try { statusElement.setPointerCapture(event.pointerId); } catch (_) {}
          event.preventDefault();
        });
        listen(statusElement, 'pointermove', event => {
          if (!hudDragPointer || event.pointerId !== hudDragPointer.id || !uiRoot) return;
          const bounds = uiRoot.getBoundingClientRect();
          const maxLeft = Math.max(8, bounds.width - statusElement.offsetWidth - 8);
          const maxTop = Math.max(8, bounds.height - statusElement.offsetHeight - 92);
          const left = clamp(event.clientX - bounds.left - hudDragPointer.offsetX, 8, maxLeft);
          const top = clamp(event.clientY - bounds.top - hudDragPointer.offsetY, 8, maxTop);
          hudDragPosition = {
            x:maxLeft > 8 ? (left - 8) / (maxLeft - 8) : 0,
            y:maxTop > 8 ? (top - 8) / (maxTop - 8) : 0
          };
          applyHudPosition();
          event.preventDefault();
        });
        const finishHudDrag = event => {
          if (!hudDragPointer || event.pointerId !== hudDragPointer.id) return;
          const pointerId = hudDragPointer.id;
          hudDragPointer = null;
          statusElement.classList.remove('pc-hud-dragging');
          try {
            if (statusElement.hasPointerCapture(pointerId)) statusElement.releasePointerCapture(pointerId);
          } catch (_) {}
          saveHudDragPosition();
        };
        listen(statusElement, 'pointerup', finishHudDrag);
        listen(statusElement, 'pointercancel', finishHudDrag);
        listen(global, 'resize', () => {
          if (hudDragPosition) applyHudPosition();
        });
      }
      joystick = uiRoot.querySelector('.pc-joystick');
      debugOverlayElement = uiRoot.querySelector('#pc-debug-overlay');
      refreshJourneyUI();

      const styleElement = document.createElement('style');
      styleElement.id = 'pc-engine-default-style';
      styleElement.textContent = `
        .pc-engine-ui{position:absolute;inset:0;z-index:15;pointer-events:none;font-family:Arial,sans-serif;color:#fff;text-shadow:0 2px 3px #000;}
        .pc-debug-overlay{position:absolute;top:56px;right:10px;z-index:95;width:min(360px,calc(100vw - 20px));max-height:54vh;overflow:auto;padding:10px;background:#07110fee;border:1px solid #a6c59b;border-radius:9px;box-shadow:0 8px 30px #000b;pointer-events:auto;text-shadow:none;color:#e8f4e4;font:11px/1.5 ui-monospace,monospace;}
        .pc-debug-overlay[hidden]{display:none!important}.pc-debug-head{display:flex;align-items:center;justify-content:space-between;font:800 11px Arial,sans-serif;letter-spacing:1px;}
        .pc-debug-head button{width:26px;height:26px;border:1px solid #78906f;border-radius:5px;background:#243a2a;color:white;font-size:18px;}
        .pc-debug-overlay pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:9px 0;font:inherit;color:#cfe0ca;}
        .pc-debug-actions{display:flex;align-items:center;gap:10px}.pc-debug-actions button{padding:7px 10px;border:1px solid #83c957;border-radius:5px;background:#29452d;color:white;font-weight:700;font-size:11px;}
        .pc-status{position:absolute;top:14px;right:14px;display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box;padding:9px 13px;background:#101b16e8;border:1px solid #ffffff32;border-radius:9px;font-size:14px;font-weight:800;line-height:1.35;box-shadow:0 4px 18px #0008;white-space:normal;overflow-wrap:anywhere;backdrop-filter:blur(8px);pointer-events:auto;touch-action:none;user-select:none;cursor:grab;transition:top .16s ease,left .16s ease,right .16s ease,bottom .16s ease,transform .16s ease;will-change:top,left;}
        .pc-status.pc-hud-dragging{cursor:grabbing;transition:none!important;}
        .pc-journey{position:absolute;top:64px;left:max(12px,env(safe-area-inset-left));width:min(238px,calc(100vw - 28px));max-height:36vh;overflow:auto;padding:9px 10px 8px;background:rgba(11,24,17,.88);border:1px solid rgba(198,231,182,.34);border-radius:9px;box-shadow:0 5px 18px #0007;pointer-events:none;text-shadow:0 1px 2px #000;transition:top .15s ease;}
        .pc-journey[hidden]{display:none!important}.pc-journey-head{display:flex;justify-content:space-between;align-items:center;font-size:10px;letter-spacing:1px;color:#d9edcf;margin-bottom:6px}.pc-journey-head span{color:#f3d48b;font-size:10px;letter-spacing:0}
        .pc-journey-row{margin:5px 0 7px}.pc-journey-row-top{display:flex;justify-content:space-between;gap:8px;font-size:10px;font-weight:700;color:#fff}.pc-journey-row-top small{font-size:9px;color:#d4decf;font-weight:500;white-space:nowrap}.pc-journey-bar{height:4px;margin-top:3px;background:#ffffff24;border-radius:5px;overflow:hidden}.pc-journey-fill{height:100%;background:linear-gradient(90deg,#84b95f,#d5ce73);border-radius:5px}.pc-journey-foot{font-size:9px;color:#b9c9b2;opacity:.88;margin-top:4px;line-height:1.35}
        .pc-hud-hidden #pc-status,.pc-hud-hidden #pc-hotbar,.pc-hud-hidden #pc-xp-bar,.pc-hud-hidden #pc-compass,.pc-hud-hidden #pc-minimap,.pc-hud-hidden #pc-vitals,.pc-hud-hidden #pc-crosshair,.pc-hud-hidden #pc-breakbar{opacity:0!important;pointer-events:none!important;transition:opacity .15s ease;}

        .pc-compass{position:absolute;top:12px;left:50%;transform:translateX(-50%);width:min(260px,36vw);display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:none;z-index:16;}
        @media(max-width:1180px){.pc-compass{top:58px;}}
        .pc-compass-window{position:relative;width:100%;height:22px;background:rgba(12,21,17,.82);border:1px solid rgba(255,255,255,.22);border-radius:7px;overflow:hidden;backdrop-filter:blur(6px);box-shadow:0 3px 12px #0006;}
        .pc-compass-track{position:relative;width:100%;height:100%;}
        .pc-compass-mark{position:absolute;top:50%;transform:translate(-50%,-50%);font-size:10px;font-weight:800;letter-spacing:.6px;color:#cfe2ca;white-space:nowrap;}
        .pc-compass-mark.cardinal{color:#fff3b8;font-size:11px;}
        .pc-compass-mark.beacon{color:#d99bff;font-size:11px;}
        .pc-compass-center{position:absolute;left:50%;top:0;transform:translateX(-50%);font-size:8px;color:#9bd66b;line-height:1;}
        .pc-compass-info{font-size:10px;font-weight:700;color:#dcead9;background:rgba(12,21,17,.7);padding:1px 8px;border-radius:5px;}
        .pc-minimap{position:absolute;top:62px;right:max(12px,env(safe-area-inset-right));left:auto;padding:4px;background:rgba(10,20,15,.86);border:1px solid rgba(198,231,182,.35);border-radius:9px;box-shadow:0 4px 16px #0008;display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:none;z-index:16;}
        .pc-minimap-hidden #pc-minimap{display:none!important;}
        #pc-minimap-canvas{display:block;width:88px;height:88px;border-radius:5px;image-rendering:pixelated;border:1px solid rgba(255,255,255,.12);}
        .pc-minimap-label{font-size:8px;font-weight:800;letter-spacing:1px;color:#b8d2b2;}
        .pc-xp-bar{position:absolute;left:50%;bottom:64px;transform:translateX(-50%);display:flex;align-items:center;gap:6px;width:min(360px,78vw);pointer-events:none;z-index:16;}
        .pc-xp-level{min-width:34px;text-align:center;font-size:11px;font-weight:900;color:#c9ff7a;background:rgba(15,28,18,.88);border:1px solid rgba(155,214,107,.45);border-radius:6px;padding:1px 5px;}
        .pc-xp-track{flex:1;height:6px;background:rgba(12,21,16,.88);border:1px solid rgba(255,255,255,.2);border-radius:6px;overflow:hidden;}
        .pc-xp-fill{width:0;height:100%;background:linear-gradient(90deg,#64d44d,#b5f75c);transition:width .18s ease;}
        .pc-spyglass-overlay{position:absolute;inset:0;pointer-events:none;z-index:14;background:radial-gradient(circle at 50% 50%,transparent 31%,rgba(5,8,10,.96) 44%);}
        .pc-spyglass-reticle{position:absolute;left:50%;top:50%;width:min(62vmin,440px);height:min(62vmin,440px);transform:translate(-50%,-50%);border-radius:50%;border:4px solid rgba(196,154,78,.68);box-shadow:inset 0 0 28px rgba(0,0,0,.65);}
        .pc-air-status{color:#7cd9ff}.pc-shield-badge{color:#a8d5ff}.pc-glider-badge{color:#ffe49a}
        .pc-bow-meter{position:absolute;left:50%;top:28px;transform:translateX(-50%);width:48px;height:5px;background:rgba(12,18,14,.86);border:1px solid rgba(255,255,255,.45);border-radius:4px;overflow:hidden;}
        .pc-bow-meter-fill{width:0;height:100%;background:linear-gradient(90deg,#f5b942,#84eb55);}

        .pc-health{color:#ff7777}.pc-hunger{color:#ffc86b}.pc-biome{color:#b8e1b1}.pc-time{color:#ffe8a6}.pc-coords{color:#d9e8d9;opacity:.9}.pc-armor-status{color:#c7d9ef}
        #pc-engine-ui #pc-crosshair{position:absolute!important;left:50%!important;top:50%!important;width:22px!important;height:22px!important;display:block!important;transform:translate(-50%,-50%)!important;pointer-events:none;opacity:.98;filter:drop-shadow(0 1px 2px #000b);}
        #pc-engine-ui #pc-crosshair .pc-crosshair-arm{position:absolute;display:block;border-radius:1px;background:#f2ffe9;box-shadow:0 0 0 1px #17251a88;}
        #pc-engine-ui #pc-crosshair .pc-crosshair-top{left:50%;top:0;width:2px;height:5px;transform:translateX(-50%);}
        #pc-engine-ui #pc-crosshair .pc-crosshair-right{right:0;top:50%;width:5px;height:2px;transform:translateY(-50%);}
        #pc-engine-ui #pc-crosshair .pc-crosshair-bottom{left:50%;bottom:0;width:2px;height:5px;transform:translateX(-50%);}
        #pc-engine-ui #pc-crosshair .pc-crosshair-left{left:0;top:50%;width:5px;height:2px;transform:translateY(-50%);}
        #pc-engine-ui #pc-crosshair .pc-crosshair-dot{position:absolute;left:50%;top:50%;width:3px;height:3px;transform:translate(-50%,-50%);border-radius:50%;background:#c9f49d;box-shadow:0 0 0 1px #101a12;}
        .pc-message{position:absolute;left:50%;top:63%;transform:translate(-50%,-50%);padding:7px 12px;background:#101b16e8;border-radius:7px;font-size:13px;opacity:0;transition:opacity .15s;}.pc-message.visible{opacity:1}
        .pc-hotbar{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;gap:4px;pointer-events:auto;}
        .pc-slot{width:43px;height:43px;display:flex;align-items:center;justify-content:center;position:relative;background:#17231de8;border:2px solid #9aab9a88;border-radius:5px;box-sizing:border-box;cursor:pointer;color:white;font-size:10px;}
        .pc-slot.selected{border:2px solid #fff;box-shadow:0 0 0 2px #202b22,0 0 12px #ffffff55;}
        .pc-slot .pc-item-icon{width:30px;height:30px;}.pc-slot .pc-slot-count{position:absolute;right:3px;bottom:1px;font-size:11px;font-weight:bold;color:#fff;text-shadow:1px 1px #000;}
        .pc-item-icon{display:inline-block;width:26px;height:26px;background-size:contain;background-position:center;background-repeat:no-repeat;image-rendering:pixelated;flex:0 0 auto;filter:drop-shadow(1px 1px 1px #0008);}.pc-item-icon.large{width:32px;height:32px;}
        .pc-inventory{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(720px,96vw);max-height:92%;overflow:auto;padding:14px;background:linear-gradient(155deg,#21342b,#14221b);border:1px solid #6e8d69;border-radius:14px;display:none;flex-direction:column;gap:8px;pointer-events:auto;box-shadow:0 18px 55px #000c;text-shadow:none;color:#ecf4e9;}
        .pc-inventory-head{display:flex;align-items:center;justify-content:space-between;color:#f1f7ed;font-size:13px;letter-spacing:1.2px;padding:1px 2px 7px;border-bottom:1px solid #ffffff22;}.pc-inventory-head button{border:1px solid #6a8769;background:#24382d;color:#f4fff0;border-radius:7px;font-size:20px;width:32px;height:30px;cursor:pointer;}
        .pc-tabs{display:flex;gap:6px}.pc-tabs button,.pc-creative-categories button{border:1px solid #4d654f;border-radius:7px;background:#1a2b22;color:#cfe0cc;padding:6px 11px;font-size:11px;font-weight:bold;cursor:pointer;}.pc-tabs button.active,.pc-creative-categories button.active{background:#527b43;color:#fff;border-color:#9bd278;}
        .pc-inventory-screen{display:grid;grid-template-columns:150px minmax(0,1fr);gap:12px;align-items:start;}.pc-player-panel{min-height:300px;background:linear-gradient(155deg,#24382f,#17251e);border:1px solid #4e6951;border-radius:11px;padding:10px;display:flex;flex-direction:column;align-items:center;gap:10px;}.pc-player-title,.pc-inventory-label,.pc-hotbar-label{font-size:10px;font-weight:bold;color:#cfe0cb;letter-spacing:1px;align-self:flex-start;}.pc-player-doll{position:relative;width:80px;height:105px;background:#14211b;border:1px solid #4a634d;border-radius:8px;display:flex;align-items:center;justify-content:center;clip-path:polygon(25% 0,75% 0,75% 15%,98% 20%,90% 60%,76% 58%,76% 100%,24% 100%,24% 58%,10% 60%,2% 20%,25% 15%);}.pc-player-doll span{position:absolute;top:5px;font-size:26px;color:#e1b28e;text-shadow:none;}.pc-player-doll i{position:absolute;top:37px;width:26px;height:45px;background:#526a82;}.pc-player-doll b{position:absolute;top:42px;left:7px;width:66px;height:13px;background:#526a82;}.pc-armor-slots{display:grid;grid-template-columns:repeat(2,42px);gap:6px;}.pc-equipment-slot{width:42px;height:42px;border:1px solid #536b55;border-radius:7px;background:#121f18;display:flex;align-items:center;justify-content:center;color:#c2d4bf;font-size:18px;position:relative;cursor:pointer;}.pc-equipment-slot .pc-item-icon{width:31px;height:31px;}.pc-offhand-slot{width:42px;height:42px;display:flex;align-items:center;justify-content:center;border:1px solid #c2d48f;border-radius:7px;background:#2f4531;color:#f1f7e8;font-size:9px;font-weight:bold;cursor:pointer}.pc-offhand-slot .pc-item-icon{width:30px;height:30px}.pc-armor-stat{font-size:10px;color:#b8ceb6;font-weight:bold;}
        .pc-inventory-work{display:flex;flex-direction:column;gap:7px;min-width:0;}.pc-inventory-grid{display:grid;grid-template-columns:repeat(9,minmax(0,1fr));gap:4px;}.pc-inventory .pc-slot{width:auto;height:42px;background:#13211a;border:1px solid #4c644f;border-radius:6px;}.pc-inventory .pc-slot .pc-item-icon{width:31px;height:31px;}.pc-inventory .pc-slot.selected{outline:2px solid #b5ea82;border:1px solid #d5f6ae;}
        .pc-recipes{display:flex;flex-direction:column;gap:7px;padding:10px;background:#182820;border:1px solid #49624c;border-radius:10px;}.pc-craft-heading{display:flex;align-items:center;justify-content:space-between;color:#e7f2e3;font-size:12px;letter-spacing:1px;font-weight:bold;}.pc-craft-heading span{font-size:10px;color:#9eb59d;letter-spacing:0;}.pc-craft-instruction{font-size:10px;line-height:1.35;color:#adc2ab;}.pc-craft-workbench{display:flex;align-items:center;justify-content:center;gap:20px;padding:9px;background:#122019;border:1px solid #3c533f;border-radius:8px;}.pc-craft-grid{display:grid;gap:4px;}.pc-craft-grid.two{grid-template-columns:repeat(2,42px);}.pc-craft-grid.three{grid-template-columns:repeat(3,38px);}.pc-craft-slot,.pc-craft-output{position:relative;display:flex;align-items:center;justify-content:center;min-width:0;height:42px;padding:2px;border:1px solid #526b54;border-radius:6px;background:#1c2e24;color:white;cursor:pointer;text-align:center;}.pc-craft-slot .pc-item-icon,.pc-craft-output .pc-item-icon{width:31px;height:31px;}.pc-craft-grid.three .pc-craft-slot{height:38px;}.pc-craft-slot.selected{outline:2px solid #b5ea82;background:#294132;}.pc-craft-slot small,.pc-craft-output small,.pc-furnace-slot small{position:absolute;right:3px;bottom:1px;font-size:10px;font-weight:bold;color:white;text-shadow:1px 1px #000;}.pc-craft-plus,.pc-empty-slot{font-size:18px;color:#9fb69e;}.pc-craft-arrow{font-size:27px;color:#8cb875;text-shadow:none;}.pc-craft-output{width:56px;height:56px;background:#1c2e24;}.pc-craft-output.available{background:#345136;outline:2px solid #9fdb76;}.pc-craft-output:disabled{opacity:.65;cursor:default;}.pc-craft-result-name{font-size:10px;color:#cfe2cc;text-align:center;min-height:13px;}.pc-craft-recipe-book{border-top:1px solid #ffffff1a;padding-top:6px;}.pc-recipe-title{color:#cfe0cb;font-size:10px;letter-spacing:1px;font-weight:bold;margin-bottom:4px;}.pc-craft-recipe-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;max-height:72px;overflow:auto;}.pc-craft-recipe-row{padding:4px 6px;background:#1b2c23;color:#d6e6d3;font-size:9px;line-height:1.3;border-radius:5px;}
        .pc-creative-screen{display:none;flex-direction:column;gap:7px;min-height:300px;}.pc-creative-toolbar input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #567057;border-radius:8px;background:#111d17;color:#eef6eb;font-size:12px;}.pc-creative-categories{display:flex;flex-wrap:wrap;gap:4px;}.pc-creative-hint{font-size:10px;color:#b2c6b0;}.pc-creative-grid{display:grid;grid-template-columns:repeat(9,minmax(0,1fr));gap:4px;max-height:410px;overflow:auto;padding:2px;}.pc-creative-item{min-width:0;min-height:58px;border:1px solid #4c644f;border-radius:6px;background:#17271f;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;cursor:grab;color:#eaf4e8;font-size:8px;text-align:center;padding:2px;}.pc-creative-item:hover{background:#23392d;border-color:#88c56b;}.pc-creative-item span:last-child{max-width:100%;overflow-wrap:anywhere;line-height:1.05;}.pc-creative-item:active{cursor:grabbing;}.pc-slot.drag-over,.pc-craft-slot.drag-over,.pc-equipment-slot.drag-over,.pc-furnace-slot.drag-over{outline:2px solid #b5ea82;filter:brightness(1.2);}
        .pc-furnace-panel,.pc-chest-panel{display:flex;flex-direction:column;gap:12px;padding:14px;background:#182820;border:1px solid #49624c;border-radius:10px;min-height:210px;}.pc-inventory.pc-furnace-mode .pc-inventory-screen,.pc-inventory.pc-chest-mode .pc-inventory-screen{grid-template-columns:minmax(0,1fr);}.pc-inventory.pc-furnace-mode .pc-player-panel,.pc-inventory.pc-furnace-mode #pc-recipes,.pc-inventory.pc-chest-mode .pc-player-panel,.pc-inventory.pc-chest-mode #pc-recipes{display:none;}.pc-furnace-title,.pc-chest-title{font-weight:bold;font-size:13px;letter-spacing:1px;color:#edf6ea;}.pc-chest-grid{display:grid;grid-template-columns:repeat(9,minmax(0,1fr));gap:4px;}.pc-chest-note{font-size:10px;color:#b2c6b0;margin:0;text-align:center;}.pc-furnace-work{display:flex;align-items:center;justify-content:center;gap:22px;}.pc-furnace-input-wrap,.pc-furnace-output-wrap{display:flex;flex-direction:column;align-items:center;gap:5px;font-size:9px;font-weight:bold;color:#c7dac5;}.pc-furnace-slot{width:50px;height:50px;background:#13211a;border:1px solid #526b54;border-radius:7px;display:flex;align-items:center;justify-content:center;position:relative;cursor:pointer;}.pc-furnace-slot .pc-item-icon{width:36px;height:36px;}.pc-furnace-meter{display:flex;align-items:center;gap:8px;}.pc-furnace-burn{width:12px;height:42px;border:1px solid #4c644f;border-radius:4px;background:#111c16;display:flex;align-items:flex-end;overflow:hidden;}.pc-furnace-burn-fill{width:100%;height:0;background:#ef892e;}.pc-furnace-arrow{width:55px;height:13px;border:1px solid #4c644f;border-radius:4px;background:#111c16;position:relative;overflow:hidden;}.pc-furnace-cook-fill{height:100%;width:0;background:#9bd66b;}.pc-furnace-note{font-size:10px;color:#b2c6b0;margin:0;text-align:center;}
        .pc-breakbar{position:absolute;left:50%;top:calc(50% + 23px);transform:translateX(-50%);width:100px;height:6px;background:#1119;border:1px solid #fff8;border-radius:9px;overflow:hidden;opacity:0;}.pc-breakbar.active{opacity:1;}#pc-breakbar-fill{width:0;height:100%;background:#e7eadc;transition:width .04s linear;}
        .pc-touch-controls{position:absolute;inset:0;pointer-events:none;touch-action:none;}.pc-joystick{position:absolute;left:max(14px,env(safe-area-inset-left));bottom:max(18px,env(safe-area-inset-bottom));width:116px;height:116px;border-radius:50%;background:#0b171b88;border:2px solid #ffffff8a;box-shadow:inset 0 0 0 8px #ffffff0c,0 6px 20px #0005;pointer-events:auto;touch-action:none;}.pc-joystick-knob{position:absolute;left:35px;top:35px;width:42px;height:42px;border-radius:50%;background:linear-gradient(145deg,#ffffffd8,#bcd4d2aa);border:1px solid #fff;box-shadow:0 2px 8px #0005;}.pc-touch-actions{position:absolute;right:max(12px,env(safe-area-inset-right));bottom:max(17px,env(safe-area-inset-bottom));display:grid;grid-template-columns:repeat(3,minmax(48px,58px));gap:6px;pointer-events:auto;}.pc-touch-actions button{min-width:48px;height:46px;padding:0 4px;border:1px solid #ffffffa6;border-radius:13px;background:linear-gradient(145deg,#243d3beF,#101b20ee);box-shadow:0 4px 12px #0005,inset 0 1px #ffffff2a;color:white;font-weight:800;font-size:10px;letter-spacing:.2px;touch-action:none;user-select:none;-webkit-user-select:none;}.pc-touch-actions button:active{transform:scale(.94);background:#4f7b69;}.pc-touch-actions button[data-action=break]{background:linear-gradient(145deg,#9a493d,#542821);}.pc-touch-actions button[data-action=jump]{background:linear-gradient(145deg,#3b805c,#204834);}.pc-touch-actions button[data-action=sprint]{background:linear-gradient(145deg,#4c7395,#27435d);}.pc-touch-actions button.pc-sprinting{background:linear-gradient(145deg,#5b974d,#2d5a35);border-color:#d6f5ad;box-shadow:0 0 0 2px #8fca5c44,0 4px 12px #0005,inset 0 1px #ffffff45;}
        @media(max-width:650px){.pc-status{font-size:10px;gap:5px 8px;padding:7px 9px;max-width:calc(100vw - 16px)}.pc-compass{width:170px;top:6px;}.pc-minimap{display:flex;}.pc-journey{top:62px;}.pc-xp-bar{bottom:54px;width:240px;}.pc-crosshair{width:22px;height:22px}.pc-crosshair-arm{width:5px;height:2px}.pc-hotbar{bottom:8px;gap:2px;transform:translateX(-50%) scale(.88)}.pc-slot{width:36px;height:38px}.pc-touch-controls{display:block}.pc-inventory{width:96vw;padding:7px;max-height:88%;}.pc-inventory-screen{grid-template-columns:84px minmax(0,1fr);gap:6px;}.pc-player-panel{min-height:220px;padding:4px;gap:6px;}.pc-player-doll{width:62px;height:80px;}.pc-armor-slots{grid-template-columns:repeat(2,34px);gap:3px;}.pc-equipment-slot{width:34px;height:34px;}.pc-inventory-grid{gap:2px;}.pc-inventory .pc-slot{height:34px;}.pc-inventory .pc-slot .pc-item-icon{width:25px;height:25px;}.pc-craft-workbench{gap:8px;padding:5px;}.pc-craft-grid.two{grid-template-columns:repeat(2,34px);}.pc-craft-grid.three{grid-template-columns:repeat(3,31px);}.pc-craft-slot,.pc-craft-grid.three .pc-craft-slot{height:34px;}.pc-craft-slot .pc-item-icon,.pc-craft-output .pc-item-icon{width:25px;height:25px;}.pc-craft-output{width:46px;height:48px;}.pc-creative-grid{grid-template-columns:repeat(6,minmax(0,1fr));max-height:300px;}.pc-creative-item{min-height:52px;}.pc-creative-item .pc-item-icon{width:27px;height:27px;}.pc-craft-recipe-list{grid-template-columns:1fr 1fr;max-height:58px;}.pc-furnace-work{gap:10px;}}
      `;
      parent.appendChild(styleElement);
      applyHudPosition();
      uiRoot.querySelector('#pc-debug-close').addEventListener('click', () => setDiagnosticsVisible(false));
      uiRoot.querySelector('#pc-debug-run').addEventListener('click', () => {
        const results = runLocalDiagnostics();
        const passed = results.filter(result => result.ok).length;
        const target = uiRoot.querySelector('#pc-debug-results');
        target.textContent = passed + '/' + results.length + ' checks passed';
        target.title = results.map(result => (result.ok ? 'PASS ' : 'FAIL ') + result.name + (result.detail ? ': ' + result.detail : '')).join('\n');
        updateDebugOverlay(true);
      });

      for (let i = 0; i < 9; i++) {
        const slot = document.createElement('div');
        slot.className = 'pc-slot';
        slot.dataset.slot = String(i);
        slot.title = 'Hotbar slot ' + (i + 1);
        slot.addEventListener('click', event => {
          if (inventoryOpen && event.shiftKey) { event.preventDefault(); quickMoveInventorySlot(i); return; }
          selectSlot(i);
        });
        slot.addEventListener('contextmenu', event => {
          if (!inventoryOpen) return;
          event.preventDefault();
          splitInventoryStack(i);
        });
        enableSlotDrag(slot, { type: 'inventory', index: i });
        hotbarElement.appendChild(slot);
      }
      const closeInventoryButton = uiRoot.querySelector('#pc-close-inventory');
      closeInventoryButton.addEventListener('click', () => toggleInventory(false));
      const offhandButton = uiRoot.querySelector('#pc-offhand-slot');
      if (offhandButton) offhandButton.addEventListener('click', () => { const selected = inventory[selectedSlot]; inventory[selectedSlot] = { ...offhandSlot }; offhandSlot = { ...selected }; updateUI(); scheduleSave(); showMessage('Offhand swapped'); });
      uiRoot.querySelectorAll('[data-pc-tab]').forEach(button => {
        button.addEventListener('click', () => {
          if (button.dataset.pcTab === 'sort') { sortInventory(); return; }
          if (button.dataset.pcTab === 'creative' && mode !== 'creative') { showMessage('Creative items are only available in Creative mode'); return; }
          if (furnaceOpen || craftingTableOpen) return;
          setInventoryTab(button.dataset.pcTab);
        });
      });
      uiRoot.querySelectorAll('[data-category]').forEach(button => {
        button.addEventListener('click', () => {
          creativeCategory = button.dataset.category;
          uiRoot.querySelectorAll('[data-category]').forEach(item => item.classList.toggle('active', item === button));
          populateCreativeCatalog();
        });
      });
      const searchInput = uiRoot.querySelector('#pc-creative-search');
      searchInput.addEventListener('input', () => { creativeSearch = searchInput.value; populateCreativeCatalog(); });
      uiRoot.querySelectorAll('[data-armor-slot]').forEach(element => {
        const slotName = element.dataset.armorSlot;
        enableSlotDrag(element, { type: 'armor', slot: slotName });
        element.addEventListener('click', () => unequipArmor(slotName));
      });
      uiRoot.querySelectorAll('[data-furnace-slot]').forEach(element => {
        const which = element.dataset.furnaceSlot;
        enableSlotDrag(element, { type: 'furnace', slot: which });
        element.addEventListener('click', () => {
          if (which === 'output') collectFurnaceOutput();
          else if (inventoryOpen && furnaceOpen) {
            const choice = inventory.findIndex(item => item.id && (which === 'input' ? SMELT_RECIPES[item.id] : fuelSeconds(item.id)));
            if (choice >= 0) putFurnaceSlot(which, { type: 'inventory', index: choice });
          }
        });
      });
      if (mode !== 'creative') uiRoot.querySelector('[data-pc-tab="creative"]').style.display = 'none';
      if (mode === 'creative') setInventoryTab('creative');
      else setInventoryTab('inventory');
      refreshFurnaceUI();
      for (let i = 0; i < 36; i++) {
        const slot = document.createElement('div');
        slot.className = 'pc-slot';
        slot.dataset.slot = String(i);
        slot.title = 'Inventory slot';
        slot.addEventListener('click', event => {
          if (!inventoryOpen || !inventory[i].id || inventory[i].count <= 0) return;
          if (event.shiftKey) { event.preventDefault(); quickMoveInventorySlot(i); return; }
          if (armorSlotForItem(inventory[i].id)) equipArmorFromInventory(i);
          else if (furnaceOpen) {
            if (SMELT_RECIPES[inventory[i].id] && !furnaceState.input.id) putFurnaceSlot('input', { type: 'inventory', index: i });
            else if (fuelSeconds(inventory[i].id) && !furnaceState.fuel.id) putFurnaceSlot('fuel', { type: 'inventory', index: i });
            else showMessage('Drag the item into an empty furnace slot');
          } else insertCraftingItem(i);
        });
        slot.addEventListener('contextmenu', event => {
          if (!inventoryOpen) return;
          event.preventDefault();
          splitInventoryStack(i);
        });
        enableSlotDrag(slot, { type: 'inventory', index: i });
        inventoryElement.appendChild(slot);
      }
      // Bind touch controls on every device. Their visibility and touch-look
      // behaviour are controlled by the selectable input mode, so switching
      // modes from the pause/settings screen works without restarting a world.
      touchControls.dataset.mode = mode;
      const attackButton = touchControls.querySelector('[data-action="attack"]');
      if (attackButton) attackButton.style.display = options.playerCombat ? '' : 'none';
      uiRoot.querySelectorAll('[data-action]').forEach(button => {
        const action = button.dataset.action;
        const down = event => {
          event.preventDefault();
          if (button.setPointerCapture && event.pointerId != null) {
            try { button.setPointerCapture(event.pointerId); } catch (_) {}
          }
          if (event.pointerId != null) {
            activeActionPointers.set(event.pointerId, up);
            if (['jump', 'sprint', 'sneak', 'break', 'place'].includes(action)) {
              activeActionCounts.set(action, (activeActionCounts.get(action) || 0) + 1);
            }
          }
          if (action === 'jump') keys.add(' ');
          if (action === 'sprint' && (activeActionCounts.get(action) || 1) === 1) pressSprint();
          if (action === 'sneak') keys.add('shift');
          if (action === 'break') { ensureAudio(); beginBreaking(); }
          if (action === 'place') { handleRightClickUse(keys.has('shift')); }
          if (action === 'inventory') toggleInventory();
          if (action === 'drop') dropSelectedItem(false);
          if (action === 'attack') tryAttackRemotePlayer();
          if (action === 'interact') interactEngineeringBlock();
          if (action === 'fly' && mode === 'creative') toggleCreativeFlight();
        };
        const up = event => {
          if (event.pointerId != null) {
            if (!activeActionPointers.has(event.pointerId)) return;
            activeActionPointers.delete(event.pointerId);
            const remaining = activeActionCounts.get(action) || 1;
            if (remaining > 1) { activeActionCounts.set(action, remaining - 1); return; }
            activeActionCounts.delete(action);
          }
          if (event.cancelable) event.preventDefault();
          if (action === 'jump') keys.delete(' ');
          if (action === 'sprint') releaseSprint();
          if (action === 'sneak') keys.delete('shift');
          if (action === 'break') stopBreaking();
          if (action === 'place') releaseRightClick();
        };
        button.addEventListener('pointerdown', down);
        button.addEventListener('pointerup', up);
        button.addEventListener('pointercancel', up);
        button.addEventListener('lostpointercapture', up);
      });
      setupJoystick();
      applyInputMode(inputMode);
      updateSprintButton();
      updateUI();
    }

    function applyInputMode(nextMode) {
      if (!['auto', 'pc', 'touchscreen'].includes(nextMode)) return false;
      inputMode = nextMode;
      touchMode = inputMode === 'touchscreen' || (inputMode === 'auto' && deviceHasTouch());
      if (touchControls) {
        touchControls.style.display = touchMode ? 'block' : 'none';
        touchControls.dataset.inputMode = inputMode;
        touchControls.dataset.mode = mode;
        const flyButton = touchControls.querySelector('[data-action="fly"]');
        if (flyButton) flyButton.style.display = mode === 'creative' ? '' : 'none';
      }
      if (!touchMode) {
        joystickPointer = null;
        joystickVector = { x: 0, y: 0 };
        const knob = joystick && joystick.querySelector('.pc-joystick-knob');
        if (knob) knob.style.transform = '';
        delete canvas.dataset.touchId;
        delete canvas.dataset.touchX;
        delete canvas.dataset.touchY;
      }
      return true;
    }

    function setupJoystick() {
      if (!joystick) return;
      const knob = joystick.querySelector('.pc-joystick-knob');
      const move = event => {
        const rect = joystick.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = event.clientX - cx;
        const dy = event.clientY - cy;
        const max = rect.width * 0.34;
        const length = Math.hypot(dx, dy) || 1;
        const scale = Math.min(1, max / length);
        joystickVector.x = (dx * scale) / max;
        joystickVector.y = (dy * scale) / max;
        knob.style.transform = `translate(${joystickVector.x * max}px,${joystickVector.y * max}px)`;
      };
      listen(joystick, 'pointerdown', event => {
        ensureAudio();
        joystickPointer = event.pointerId;
        joystick.setPointerCapture(event.pointerId);
        move(event);
      });
      listen(joystick, 'pointermove', event => { if (event.pointerId === joystickPointer) move(event); });
      const end = event => {
        if (event.pointerId !== joystickPointer) return;
        joystickPointer = null;
        joystickVector = { x: 0, y: 0 };
        knob.style.transform = '';
      };
      listen(joystick, 'pointerup', end);
      listen(joystick, 'pointercancel', end);
    }

    function updateUI() {
      if (!uiRoot) return;
      if (deadOverlayElement) {
        deadOverlayElement.hidden = !dead;
        deadOverlayElement.style.display = dead ? 'flex' : 'none';
      }
      if (statusElement) {
        const healthEl = statusElement.querySelector('.pc-health');
        const hungerEl = statusElement.querySelector('.pc-hunger');
        const airEl = statusElement.querySelector('#pc-air-status');
        const shieldEl = statusElement.querySelector('#pc-shield-badge');
        const gliderEl = statusElement.querySelector('#pc-glider-badge');
        const coordsEl = statusElement.querySelector('.pc-coords');
        const armorEl = statusElement.querySelector('.pc-armor-status');
        const weatherEl = statusElement.querySelector('.pc-weather');
        const timeEl = statusElement.querySelector('.pc-time');
        if (healthEl) { healthEl.textContent = '♥ ' + Math.max(0, Math.ceil(health)); healthEl.style.setProperty('--level', String(Math.max(0, Math.min(20, health)) * 5)); }
        if (hungerEl) { hungerEl.textContent = '● ' + Math.max(0, Math.ceil(hunger)); hungerEl.style.setProperty('--level', String(Math.max(0, Math.min(20, hunger)) * 5)); }
        if (airEl) {
          const showAir = mode === 'survival' && !dead && air < 9.95;
          airEl.style.display = showAir ? '' : 'none';
          if (showAir) airEl.textContent = '🫧 ' + Math.max(0, Math.ceil(air));
        }
        if (shieldEl) shieldEl.style.display = shieldGuarding ? '' : 'none';
        if (gliderEl) gliderEl.style.display = glidingActive ? '' : 'none';
        if (coordsEl) coordsEl.textContent = Math.floor(player.x) + ', ' + Math.floor(player.y) + ', ' + Math.floor(player.z);
        if (armorEl) armorEl.textContent = '◆ ' + armorPoints();
        if (weatherEl) {
          const w = weatherState.type;
          weatherEl.textContent = w === 'storm' ? '⚡ Storm' : w === 'rain' ? '☂ Rain' : w === 'snow' ? '❄ Snow' : '☼ Clear';
        }
        if (timeEl) {
          const clockHours = ((worldTime * 24 + 6) % 24 + 24) % 24;
          const hours = Math.floor(clockHours);
          const minutes = Math.floor((clockHours - hours) * 60);
          timeEl.textContent = (Math.sin(worldTime * Math.PI * 2) > 0 ? '☀ ' : '☾ ') + String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0');
        }
        if (biomeElement) biomeElement.textContent = biomeLabel(biomeAtPlayer(player.x, player.y, player.z));
      }
      const xpLevelEl = uiRoot.querySelector('#pc-xp-level');
      const xpFillEl = uiRoot.querySelector('#pc-xp-fill');
      if (xpLevelEl) xpLevelEl.textContent = 'Lv ' + level;
      if (xpFillEl) xpFillEl.style.width = Math.round(clamp(xp / Math.max(1, xpForNextLevel(level)), 0, 1) * 100) + '%';
      uiRoot.classList.toggle('pc-minimap-hidden', !minimapOpen);
      const offhandEl = uiRoot.querySelector('#pc-offhand-slot');
      if (offhandEl) { offhandEl.innerHTML = offhandSlot.id ? itemIconMarkup(offhandSlot.id) + '<small style="position:absolute;right:2px;bottom:0">' + offhandSlot.count + '</small>' : '<span>OFFHAND</span><small>CLICK / G</small>'; offhandEl.title = offhandSlot.id && BLOCKS[offhandSlot.id] ? 'Offhand: ' + BLOCKS[offhandSlot.id].name + ' ×' + offhandSlot.count + ' · press G to swap' : 'Offhand empty · press G to swap'; }
      if (hotbarElement) {
        Array.from(hotbarElement.children).forEach((element, i) => {
          const slot = inventory[i];
          element.classList.toggle('selected', i === selectedSlot);
          const name = slot.id && BLOCKS[slot.id] ? BLOCKS[slot.id].name : 'Empty';
          const count = slot.count > 0 ? `<span class="pc-slot-count">${slot.count}</span>` : '';
          element.title = slot.id ? `${name} ×${slot.count}` : `Hotbar slot ${i + 1}`;
          element.innerHTML = `${slot.id ? itemIconMarkup(slot.id) : ''}${count}`;
        });
      }
      if (inventoryElement) {
        Array.from(inventoryElement.children).forEach((element, i) => {
          const slot = inventory[i];
          element.classList.toggle('selected', i === selectedSlot);
          const name = slot.id && BLOCKS[slot.id] ? BLOCKS[slot.id].name : '';
          const count = slot.count > 0 ? `<span class="pc-slot-count">${slot.count}</span>` : '';
          element.title = slot.id ? `${name} ×${slot.count}` : 'Empty inventory slot';
          element.innerHTML = `${slot.id ? itemIconMarkup(slot.id) : ''}${count}`;
        });
      }
      if (uiRoot) {
        uiRoot.querySelectorAll('[data-armor-slot]').forEach(element => {
          const slot = equippedArmor[element.dataset.armorSlot];
          element.innerHTML = slot && slot.id ? itemIconMarkup(slot.id, 'large') : (element.dataset.armorSlot === 'head' ? '⌑' : element.dataset.armorSlot === 'chest' ? '▣' : element.dataset.armorSlot === 'legs' ? 'Ⅱ' : '⌟');
          element.title = slot && slot.id ? BLOCKS[slot.id].name + ' — click to unequip' : element.dataset.armorSlot;
        });
        const armorStat = uiRoot.querySelector('#pc-armor-stat');
        if (armorStat) armorStat.textContent = 'Armor ' + armorPoints() + ' / 7';
      }
      updateBreakUI();
      refreshJourneyUI();
    }

    let lastMinimapFrame = -999;
    function updateCompassAndMinimap() {
      if (!uiRoot || uiRoot.classList.contains('pc-hud-hidden')) return;
      if (frameCounter % 3 === 0) {
        const track = uiRoot.querySelector('#pc-compass-track');
        const info = uiRoot.querySelector('#pc-compass-info');
        if (track) {
          const markers = [
            { label: 'N', angle: 0, cls: 'cardinal' },
            { label: 'NE', angle: Math.PI * 0.25, cls: '' },
            { label: 'E', angle: Math.PI * 0.5, cls: 'cardinal' },
            { label: 'SE', angle: Math.PI * 0.75, cls: '' },
            { label: 'S', angle: Math.PI, cls: 'cardinal' },
            { label: 'SW', angle: -Math.PI * 0.75, cls: '' },
            { label: 'W', angle: -Math.PI * 0.5, cls: 'cardinal' },
            { label: 'NW', angle: -Math.PI * 0.25, cls: '' }
          ];
          const beacon = homeBeacon || { x: 0, z: 0 };
          const bAngle = Math.atan2(beacon.x - player.x, -(beacon.z - player.z));
          const bDist = Math.round(Math.hypot(beacon.x - player.x, beacon.z - player.z));
          markers.push({ label: homeBeacon ? '⌂' : '✦', angle: bAngle, cls: 'beacon' });
          let html = '';
          for (const m of markers) {
            const delta = ((m.angle - yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
            if (Math.abs(delta) > Math.PI * 0.62) continue;
            const pct = 50 + (delta / (Math.PI * 0.62)) * 50;
            html += `<span class="pc-compass-mark ${m.cls}" style="left:${pct.toFixed(1)}%">${m.label}</span>`;
          }
          track.innerHTML = html;
          if (info) {
            const deg = Math.round((((yaw * 180 / Math.PI) % 360) + 360) % 360);
            const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
            const card = dirs[Math.round(deg / 45) % 8];
            info.textContent = `${card} · ${deg}° · ${homeBeacon ? '⌂' : '✦'} ${bDist}m`;
          }
        }
      }
      if (mapMode !== 'hidden' && !voidWorld && (frameCounter - lastMinimapFrame >= 12)) {
        lastMinimapFrame = frameCounter;
        const mapCanvas = uiRoot.querySelector('#pc-minimap-canvas');
        const ctx = mapCanvas && mapCanvas.getContext('2d');
        if (ctx) {
          const w = mapCanvas.width, h = mapCanvas.height;
          const cells = 22, step = 2, pxSize = w / cells;
          const ox = Math.floor(player.x) - Math.floor(cells / 2) * step;
          const oz = Math.floor(player.z) - Math.floor(cells / 2) * step;
          const biomeMapColors = {
            desert: '#d8be74', snowy: '#dfe9f4', taiga: '#3c5e42', grove: '#748e82',
            savanna: '#9d9346', jungle: '#2c7e35', cherry_grove: '#d67da6', autumn_woods: '#ba6330',
            meadow: '#7bc653', forest: '#437c3b', flower_forest: '#6ba84e', swamp: '#43543a',
            volcanic: '#383238', ocean: '#22599a', beach: '#dfd095'
          };
          for (let cz = 0; cz < cells; cz++) {
            for (let cx = 0; cx < cells; cx++) {
              const wx = ox + cx * step, wz = oz + cz * step;
              const top = heightAt(wx, wz);
              const b = biomeAt(wx, wz, top);
              ctx.fillStyle = top <= WATER_LEVEL ? '#2362ad' : (biomeMapColors[b] || '#559642');
              ctx.fillRect(cx * pxSize, cz * pxSize, Math.ceil(pxSize), Math.ceil(pxSize));
            }
          }
          for (const an of animals) {
            const mx = ((an.x - ox) / (cells * step)) * w;
            const mz = ((an.z - oz) / (cells * step)) * h;
            if (mx < 1 || mx > w - 1 || mz < 1 || mz > h - 1) continue;
            ctx.fillStyle = HOSTILE_MOBS.has(an.type) ? '#ff5555' : an.type === 'villager' ? '#82f57c' : '#ffe885';
            ctx.fillRect(mx - 1.5, mz - 1.5, 3, 3);
          }
          const beacon = homeBeacon || { x: 0, z: 0 };
          const bx = clamp(((beacon.x - ox) / (cells * step)) * w, 3, w - 3);
          const bz = clamp(((beacon.z - oz) / (cells * step)) * h, 3, h - 3);
          ctx.fillStyle = '#d89bff';
          ctx.fillRect(bx - 2.5, bz - 2.5, 5, 5);
          ctx.save();
          ctx.translate(w / 2, h / 2);
          ctx.rotate(yaw);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(0, -5);
          ctx.lineTo(3.5, 4);
          ctx.lineTo(0, 2);
          ctx.lineTo(-3.5, 4);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
    }

    function journeyGoal(key) {
      const definition = JOURNEY_TRACK_DEFS[key], track = journey.tracks[key];
      return definition.base + track.tier * definition.step;
    }

    function refreshJourneyUI() {
      if (!journeyPanelElement) return;
      journeyPanelElement.hidden = voidWorld || mode === 'creative';
      if (journeyPanelElement.hidden) return;
      const rank = 1 + Object.values(journey.tracks).reduce((sum, track) => sum + track.tier, 0);
      const rankElement = journeyPanelElement.querySelector('#pc-journey-rank');
      if (rankElement) rankElement.textContent = 'Rank ' + rank;
      const list = journeyPanelElement.querySelector('#pc-journey-list');
      if (!list) return;
      list.innerHTML = Object.entries(JOURNEY_TRACK_DEFS).map(([key, definition]) => {
        const track = journey.tracks[key], goal = journeyGoal(key);
        const percent = clamp(track.progress / goal * 100, 0, 100);
        const rewardAmount = Math.min(64, definition.rewardBase + track.tier * definition.rewardStep);
        const rewardName = BLOCKS[definition.reward] ? BLOCKS[definition.reward].name : 'Supplies';
        return '<div class="pc-journey-row"><div class="pc-journey-row-top"><span>' +
          definition.label + ' · ' + definition.task + '</span><small>' +
          Math.min(track.progress, goal) + '/' + goal + ' ' + definition.unit +
          '</small></div><div class="pc-journey-bar"><div class="pc-journey-fill" style="width:' +
          percent.toFixed(1) + '%"></div></div><div class="pc-journey-row-top"><small>Reward: ' +
          rewardAmount + ' ' + rewardName + '</small><small>Tier ' + (track.tier + 1) + '</small></div></div>';
      }).join('');
    }

    function advanceJourneyTrack(key, amount = 1) {
      if (voidWorld || mode === 'creative' || !JOURNEY_TRACK_DEFS[key]) return;
      const definition = JOURNEY_TRACK_DEFS[key], track = journey.tracks[key];
      const increment = Math.max(0, Math.floor(Number(amount) || 0));
      if (!increment) return;
      track.progress += increment;
      while (track.progress >= journeyGoal(key)) {
        const previousTier = track.tier;
        track.progress -= journeyGoal(key);
        track.tier++;
        const rewardAmount = Math.min(64, definition.rewardBase + previousTier * definition.rewardStep);
        if (!addItem(definition.reward, rewardAmount)) {
          spawnItemDrop(definition.reward, rewardAmount, player.x, player.y + 0.6, player.z);
        }
        playSound('journey', definition.reward);
        showMessage(definition.label + ' contract complete · +' + rewardAmount + ' ' + BLOCKS[definition.reward].name);
      }
      refreshJourneyUI();
      scheduleSave();
    }

    function recordJourneyBiome() {
      if (voidWorld || mode === 'creative') return;
      const x = Math.floor(player.x), z = Math.floor(player.z);
      const biome = biomeAt(x, z, heightAt(x, z));
      if (journey.visitedBiomes.includes(biome)) return;
      journey.visitedBiomes.push(biome);
      if (journey.visitedBiomes.length > 48) journey.visitedBiomes.shift();
      advanceJourneyTrack('explore');
      showMessage('Discovered biome: ' + biomeLabel(biome));
      scheduleSave();
    }

    function updateJourneyDiscovery(dt) {
      if (voidWorld || mode === 'creative') return;
      journeyBiomeScanTimer += dt;
      if (journeyBiomeScanTimer < 1.0) return;
      journeyBiomeScanTimer = 0;
      recordJourneyBiome();
    }

    function recordJourneyMining(blockId, hit) {
      if (voidWorld || mode === 'creative') return;
      if ([4,65,127].includes(blockId)) advanceJourneyTrack('wood');
      if ([3,10,32,74,75,76,77,78].includes(blockId)) advanceJourneyTrack('stone');
      if (isOreBlock(blockId)) advanceJourneyTrack('ore');
      if (heightAt(hit.x, hit.z) - hit.y >= 12 && [2,3,10,32,67,68,74,75,76,77,78].includes(blockId)) {
        advanceJourneyTrack('cave');
      }
    }

    function escapeHTML(value) {
      return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    function updateBreakUI() {
      if (!uiRoot) return;
      const bar = uiRoot.querySelector('#pc-breakbar');
      const fill = uiRoot.querySelector('#pc-breakbar-fill');
      const active = !!(breakHeld && breakTarget);
      if (bar) bar.classList.toggle('active', active);
      if (fill) fill.style.width = `${clamp(breakProgress / currentBreakDuration, 0, 1) * 100}%`;
    }

    function setAudioGainSmooth(param, value, tc = 0.04) {
      if (!param || !audioContext) return;
      const v = Math.max(0, Number(value) || 0);
      try {
        param.setTargetAtTime(v, audioContext.currentTime, tc);
      } catch (_) {
        param.value = v;
      }
    }

    function applyAudioBusGains() {
      if (!audioContext || !audioMaster) return;
      const hidden = typeof document !== 'undefined' && document.hidden;
      const activeMaster = soundEnabled && !hidden ? masterVolume : 0;
      const pauseDuck = paused ? 0.25 : 1;
      setAudioGainSmooth(audioMaster.gain, activeMaster, 0.03);
      if (audioSfxBus) setAudioGainSmooth(audioSfxBus.gain, sfxVolume, 0.03);
      if (audioAmbienceBus) setAudioGainSmooth(audioAmbienceBus.gain, ambienceVolume * 0.62 * pauseDuck, 0.06);
      if (audioMusicBus) setAudioGainSmooth(audioMusicBus.gain, musicVolume * 0.44 * (paused ? 0.55 : 1), 0.08);
    }

    function buildAudioBuffers(ctx) {
      const sr = ctx.sampleRate || 44100;
      // 1.5s stereo white noise
      const whiteLen = Math.floor(sr * 1.5);
      const white = ctx.createBuffer(2, whiteLen, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = white.getChannelData(ch);
        for (let i = 0; i < whiteLen; i++) d[i] = Math.random() * 2 - 1;
      }
      // 2.0s warm stereo pink noise (Paul Kellet filter)
      const pinkLen = Math.floor(sr * 2.0);
      const pink = ctx.createBuffer(2, pinkLen, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = pink.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < pinkLen; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          d[i] = clamp((b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.14, -1, 1);
          b6 = w * 0.115926;
        }
      }
      // 1.5s sparse crackle impulses (for fire, lava, foliage, gravel)
      const crackleLen = Math.floor(sr * 1.5);
      const crackle = ctx.createBuffer(2, crackleLen, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = crackle.getChannelData(ch);
        let env = 0;
        for (let i = 0; i < crackleLen; i++) {
          if (Math.random() < 0.0028) env = 0.45 + Math.random() * 0.55;
          d[i] = (Math.random() * 2 - 1) * env;
          env *= 0.965;
        }
      }
      // 0.9s warm stereo impulse response for subtle outdoor air & rich cave echoes
      const revLen = Math.floor(sr * 0.92);
      const reverb = ctx.createBuffer(2, revLen, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = reverb.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < revLen; i++) {
          const t = i / revLen;
          const decay = Math.pow(1 - t, 2.75);
          const raw = (Math.random() * 2 - 1) * decay;
          lp = lp * 0.62 + raw * 0.38;
          d[i] = lp * 0.65;
        }
        // Early reflection taps for crisp cavern / courtyard depth
        for (const ms of [14, 29, 47, 73]) {
          const idx = Math.floor(sr * (ms / 1000)) + ch * 41;
          if (idx < revLen) d[idx] += (Math.random() > 0.5 ? 1 : -1) * 0.22;
        }
      }
      return { white, pink, crackle, reverb };
    }

    function initAmbienceNodes(ctx) {
      if (audioAmbienceNodes || !audioBuffers || !audioAmbienceBus) return;
      try {
        const rainSrc = ctx.createBufferSource();
        rainSrc.buffer = audioBuffers.pink;
        rainSrc.loop = true;
        const rainLow = ctx.createBiquadFilter();
        rainLow.type = 'lowpass';
        rainLow.frequency.value = 1050;
        const rainHigh = ctx.createBiquadFilter();
        rainHigh.type = 'bandpass';
        rainHigh.frequency.value = 3100;
        rainHigh.Q.value = 0.7;
        const rainGain = ctx.createGain();
        rainGain.gain.value = 0;
        const rainPatterGain = ctx.createGain();
        rainPatterGain.gain.value = 0;
        rainSrc.connect(rainLow);
        rainLow.connect(rainGain);
        rainSrc.connect(rainHigh);
        rainHigh.connect(rainPatterGain);
        rainGain.connect(audioAmbienceBus);
        rainPatterGain.connect(audioAmbienceBus);
        rainSrc.start();

        const windSrc = ctx.createBufferSource();
        windSrc.buffer = audioBuffers.pink;
        windSrc.loop = true;
        const windFilter = ctx.createBiquadFilter();
        windFilter.type = 'bandpass';
        windFilter.frequency.value = 340;
        windFilter.Q.value = 1.6;
        const windGain = ctx.createGain();
        windGain.gain.value = 0;
        windSrc.connect(windFilter);
        windFilter.connect(windGain);
        windGain.connect(audioAmbienceBus);
        windSrc.start();

        const waterSrc = ctx.createBufferSource();
        waterSrc.buffer = audioBuffers.pink;
        waterSrc.loop = true;
        const waterFilter = ctx.createBiquadFilter();
        waterFilter.type = 'bandpass';
        waterFilter.frequency.value = 620;
        waterFilter.Q.value = 0.85;
        const waterGain = ctx.createGain();
        waterGain.gain.value = 0;
        waterSrc.connect(waterFilter);
        waterFilter.connect(waterGain);
        waterGain.connect(audioAmbienceBus);
        waterSrc.start();

        const fireSrc = ctx.createBufferSource();
        fireSrc.buffer = audioBuffers.crackle;
        fireSrc.loop = true;
        const fireFilter = ctx.createBiquadFilter();
        fireFilter.type = 'bandpass';
        fireFilter.frequency.value = 1650;
        fireFilter.Q.value = 0.8;
        const fireGain = ctx.createGain();
        fireGain.gain.value = 0;
        fireSrc.connect(fireFilter);
        fireFilter.connect(fireGain);
        fireGain.connect(audioAmbienceBus);
        fireSrc.start();

        audioAmbienceNodes = {
          rainSrc, rainLow, rainHigh, rainGain, rainPatterGain,
          windSrc, windFilter, windGain,
          waterSrc, waterFilter, waterGain,
          fireSrc, fireFilter, fireGain
        };
      } catch (_) {
        audioAmbienceNodes = null;
      }
    }

    function ensureAudio() {
      if (!soundEnabled) return null;
      if (!audioContext) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        try {
          audioContext = new AudioCtx();
          audioCompressor = audioContext.createDynamicsCompressor();
          audioCompressor.threshold.value = -14;
          audioCompressor.knee.value = 12;
          audioCompressor.ratio.value = 4;
          audioCompressor.attack.value = 0.004;
          audioCompressor.release.value = 0.16;
          audioCompressor.connect(audioContext.destination);

          audioMaster = audioContext.createGain();
          audioMaster.gain.value = soundEnabled ? masterVolume : 0;
          audioMaster.connect(audioCompressor);

          audioSfxBus = audioContext.createGain();
          audioSfxBus.gain.value = sfxVolume;
          audioSfxBus.connect(audioMaster);

          audioAmbienceBus = audioContext.createGain();
          audioAmbienceBus.gain.value = ambienceVolume * 0.62;
          audioAmbienceBus.connect(audioMaster);

          audioMusicBus = audioContext.createGain();
          audioMusicBus.gain.value = musicVolume * 0.44;
          audioMusicBus.connect(audioMaster);

          audioBuffers = buildAudioBuffers(audioContext);

          if (typeof audioContext.createConvolver === 'function' && audioBuffers.reverb) {
            const convolver = audioContext.createConvolver();
            convolver.buffer = audioBuffers.reverb;
            audioReverbSend = audioContext.createGain();
            audioReverbSend.gain.value = 0.16;
            audioReverbWet = audioContext.createGain();
            audioReverbWet.gain.value = 0.45;
            audioSfxBus.connect(audioReverbSend);
            audioReverbSend.connect(convolver);
            audioMusicBus.connect(convolver);
            convolver.connect(audioReverbWet);
            audioReverbWet.connect(audioMaster);
          }

          initAmbienceNodes(audioContext);
        } catch (_) {
          audioContext = null;
          audioMaster = null;
          audioSfxBus = null;
          audioAmbienceBus = null;
          audioMusicBus = null;
          return null;
        }
      }
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
      return audioContext;
    }

    function getSoundMaterial(blockId) {
      if (!blockId) return 'default';
      if (isWaterBlock(blockId)) return 'water';
      if (blockId === 144) return 'lava';
      if (blockId === 1 || blockId === 123 || blockId === 155 || (blockId >= 136 && blockId <= 143) || (blockId >= 173 && blockId <= 180)) return 'grass';
      if (blockId === 2 || blockId === 67 || blockId === 171 || blockId === 172) return 'dirt';
      if (blockId === 5 || blockId === 33 || blockId === 66 || blockId === 128 || blockId === 130 || blockId === 150) return 'leaves';
      if (blockId === 6 || blockId === 197) return 'sand';
      if (blockId === 68) return 'gravel';
      if (blockId === 28) return 'snow';
      if (blockId === 31) return 'ice';
      if (blockId === 11) return 'glass';
      if ([4, 9, 17, 18, 19, 20, 21, 58, 61, 65, 98, 99, 100, 110, 127, 131, 132, 133, 154, 181].includes(blockId)) return 'wood';
      if ([13, 16, 27, 35, 37, 41, 42, 43, 44, 60, 63, 80, 83, 101, 102, 103, 106, 109, 114, 115, 153, 158, 161].includes(blockId)) return 'metal';
      if ([14, 15, 36, 69, 81, 82, 84, 85, 86, 92, 93, 145, 146, 147, 148, 149, 151, 152, 156, 157, 159].includes(blockId)) return 'crystal';
      if (blockId >= 45 && blockId <= 57) return 'cloth';
      if (blockId === 30) return 'plant';
      if ([3, 7, 8, 10, 29, 32, 34, 74, 75, 76, 77, 78, 79, 104, 105, 107, 108, 113, 125, 163, 164, 196, 198, 199].includes(blockId)) return 'stone';
      return 'default';
    }

    function createVoiceDestination(ctx, opts, baseGain = 1.0, bus = null) {
      const targetBus = bus || audioSfxBus || audioMaster;
      if (opts && Number.isFinite(opts.x) && Number.isFinite(opts.z)) {
        const dx = opts.x - player.x;
        const dy = (Number.isFinite(opts.y) ? opts.y : player.y) - (player.y + 1.5);
        const dz = opts.z - player.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 28) return null;
        const atten = clamp(1 / (1 + dist * 0.16), 0.06, 1.0);
        const rightDot = (dx * Math.cos(yaw) + dz * Math.sin(yaw)) / Math.max(1.2, dist);
        const panVal = clamp(rightDot * 0.85, -0.85, 0.85);
        const gainNode = ctx.createGain();
        gainNode.gain.value = baseGain * atten;
        if (typeof ctx.createStereoPanner === 'function') {
          const panner = ctx.createStereoPanner();
          panner.pan.value = panVal;
          gainNode.connect(panner);
          panner.connect(targetBus);
        } else {
          gainNode.connect(targetBus);
        }
        return gainNode;
      }
      if (Math.abs(baseGain - 1.0) > 0.01) {
        const gainNode = ctx.createGain();
        gainNode.gain.value = baseGain;
        gainNode.connect(targetBus);
        return gainNode;
      }
      return targetBus;
    }

    function spawnTone(ctx, dest, now, type, freqStart, freqEnd, dur, peakGain, delay = 0, attack = 0.005) {
      const t0 = now + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(24, freqStart), t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), t0 + Math.max(0.015, dur));
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.02, dur));
      osc.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }

    function spawnNoise(ctx, dest, now, bufferKey, filterType, freqStart, freqEnd, q, dur, peakGain, delay = 0, attack = 0.004) {
      if (!audioBuffers || !audioBuffers[bufferKey]) return;
      const t0 = now + delay;
      const buf = audioBuffers[bufferKey];
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const offset = Math.random() * Math.max(0.05, buf.duration - dur - 0.05);
      const flt = ctx.createBiquadFilter();
      flt.type = filterType;
      flt.frequency.setValueAtTime(Math.max(30, freqStart), t0);
      if (Math.abs(freqEnd - freqStart) > 5) {
        flt.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + Math.max(0.02, dur));
      }
      flt.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.02, dur));
      src.connect(flt);
      flt.connect(g);
      g.connect(dest);
      src.start(t0, offset, dur + 0.03);
      src.stop(t0 + dur + 0.04);
    }

    function playSound(kind, blockId = 0, opts = null) {
      const ctx = ensureAudio();
      if (!ctx || !audioMaster || !soundEnabled) return;
      const nowMs = global.performance && global.performance.now ? global.performance.now() : Date.now();
      const cooldownMs = kind === 'mining_hit' ? 140 : kind === 'eat' ? 160 : kind === 'creeper_fuse' ? 350 : kind === 'ui_click' ? 40 : 24;
      const prevTime = soundCooldowns.get(kind) || 0;
      if (nowMs - prevTime < cooldownMs) return;
      soundCooldowns.set(kind, nowMs);

      const now = ctx.currentTime;
      const mat = getSoundMaterial(blockId);
      const dest = createVoiceDestination(ctx, opts, 1.0);
      if (!dest) return;
      const v = 0.90 + Math.random() * 0.20;

      // Material acoustic profiles: [bodyFreq, bodyDur, bodyGain, noiseType, noiseFreq, noiseQ, noiseDur, noiseGain, bufKey]
      const matProfiles = {
        grass:   [118, 0.085, 0.24, 'bandpass', 1450, 0.9,  0.095, 0.24, 'pink'],
        dirt:    [104, 0.090, 0.30, 'lowpass',  760,  0.7,  0.105, 0.26, 'pink'],
        stone:   [228, 0.085, 0.30, 'bandpass', 1650, 1.2,  0.095, 0.28, 'white'],
        wood:    [176, 0.095, 0.34, 'bandpass', 920,  1.6,  0.085, 0.22, 'pink'],
        leaves:  [280, 0.065, 0.12, 'bandpass', 2500, 1.1,  0.120, 0.26, 'crackle'],
        sand:    [145, 0.075, 0.16, 'highpass', 1950, 0.7,  0.115, 0.26, 'pink'],
        gravel:  [158, 0.085, 0.24, 'bandpass', 1750, 1.0,  0.125, 0.30, 'crackle'],
        snow:    [110, 0.090, 0.18, 'lowpass',  950,  0.6,  0.110, 0.22, 'pink'],
        ice:     [720, 0.110, 0.26, 'highpass', 3400, 1.2,  0.115, 0.24, 'white'],
        glass:   [890, 0.125, 0.28, 'highpass', 3800, 1.4,  0.130, 0.28, 'white'],
        metal:   [385, 0.145, 0.30, 'bandpass', 2400, 2.2,  0.105, 0.24, 'white'],
        crystal: [640, 0.160, 0.28, 'highpass', 3200, 1.5,  0.120, 0.24, 'white'],
        cloth:   [130, 0.075, 0.22, 'lowpass',  680,  0.7,  0.090, 0.16, 'pink'],
        plant:   [250, 0.065, 0.14, 'bandpass', 2100, 1.0,  0.095, 0.20, 'crackle'],
        water:   [310, 0.115, 0.22, 'bandpass', 1350, 1.4,  0.150, 0.30, 'pink'],
        lava:    [98,  0.140, 0.24, 'lowpass',  680,  1.2,  0.180, 0.28, 'crackle'],
        default: [195, 0.085, 0.28, 'lowpass',  1200, 0.8,  0.095, 0.24, 'pink']
      };
      const p = matProfiles[mat] || matProfiles.default;

      if (kind === 'step' || kind === 'mining_hit') {
        const isMine = kind === 'mining_hit';
        const progressPitch = isMine ? (0.86 + clamp(Number(opts && opts.progress) || 0, 0, 1) * 0.38) : 1.0;
        const scale = isMine ? 0.82 : (opts && opts.volumeScale) ? opts.volumeScale : 0.78;
        if (mat === 'water') {
          spawnNoise(ctx, dest, now, 'pink', 'bandpass', 950 * v, 1750 * v, 1.4, 0.14, 0.22 * scale);
          spawnTone(ctx, dest, now, 'sine', 280 * v, 540 * v, 0.09, 0.14 * scale, 0.015);
          return;
        }
        spawnTone(ctx, dest, now, mat === 'metal' || mat === 'crystal' || mat === 'glass' ? 'sine' : 'triangle',
          p[0] * v * progressPitch * (isMine ? 1.05 : 0.78),
          Math.max(36, p[0] * 0.45 * progressPitch),
          p[1] * 0.85,
          p[2] * scale * 0.72);
        spawnNoise(ctx, dest, now, p[8], p[3], p[4] * v * progressPitch, p[4] * 0.78, p[5], p[6] * 0.8, p[7] * scale * 0.8);
        return;
      }

      if (kind === 'place') {
        spawnTone(ctx, dest, now, 'triangle', p[0] * v * 0.92, Math.max(40, p[0] * 0.56), p[1] * 1.05, p[2] * 1.05);
        spawnTone(ctx, dest, now, 'sine', Math.max(55, p[0] * 0.48), 44, 0.075, 0.20);
        spawnNoise(ctx, dest, now, p[8], p[3], p[4] * v * 1.1, p[4] * 0.75, p[5], p[6] * 0.9, p[7] * 0.92);
        return;
      }

      if (kind === 'break') {
        // Punchy fracture transient + deeper sub body + debris cascade
        spawnTone(ctx, dest, now, 'triangle', p[0] * v * 1.15, Math.max(32, p[0] * 0.36), p[1] * 1.35, p[2] * 1.25);
        spawnTone(ctx, dest, now, 'sine', 110 * v, 36, 0.11, 0.32);
        spawnNoise(ctx, dest, now, p[8], p[3], p[4] * v * 1.25, p[4] * 0.55, p[5], p[6] * 1.45, p[7] * 1.35);
        if (mat === 'glass' || mat === 'ice' || mat === 'crystal') {
          spawnTone(ctx, dest, now, 'sine', 1280 * v, 980 * v, 0.14, 0.20, 0.0);
          spawnTone(ctx, dest, now, 'sine', 1760 * v, 1420 * v, 0.13, 0.16, 0.028);
          spawnTone(ctx, dest, now, 'sine', 2280 * v, 1890 * v, 0.12, 0.13, 0.055);
        } else if (mat === 'metal') {
          spawnTone(ctx, dest, now, 'triangle', 540 * v, 490 * v, 0.22, 0.20, 0.0);
          spawnTone(ctx, dest, now, 'sine', 810 * v, 760 * v, 0.18, 0.14, 0.01);
        } else {
          // Debris rattle
          spawnNoise(ctx, dest, now, 'crackle', 'bandpass', p[4] * 0.85, p[4] * 0.55, 1.0, 0.14, 0.18, 0.045);
        }
        return;
      }

      if (kind === 'jump') {
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 420 * v, 1280 * v, 1.1, 0.12, 0.18);
        spawnTone(ctx, dest, now, 'sine', 135 * v, 240 * v, 0.09, 0.15);
        return;
      }

      if (kind === 'land') {
        const intensity = clamp(Number(opts && opts.intensity) || 0.75, 0.35, 1.4);
        if (mat === 'water') {
          spawnNoise(ctx, dest, now, 'pink', 'bandpass', 820 * v, 2100 * v, 1.1, 0.28, 0.42 * intensity);
          spawnTone(ctx, dest, now, 'sine', 190 * v, 460 * v, 0.16, 0.22 * intensity, 0.02);
          return;
        }
        spawnTone(ctx, dest, now, 'sine', 105 * v, 34, 0.14, 0.38 * intensity);
        spawnNoise(ctx, dest, now, p[8], p[3], p[4] * 0.85, p[4] * 0.45, 0.8, 0.14, 0.30 * intensity);
        return;
      }

      if (kind === 'swim') {
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 650 * v, 1850 * v, 1.2, 0.24, 0.34);
        spawnTone(ctx, dest, now, 'sine', 240 * v, 520 * v, 0.15, 0.18, 0.02);
        spawnTone(ctx, dest, now, 'sine', 380 * v, 680 * v, 0.12, 0.12, 0.07);
        return;
      }

      if (kind === 'swing') {
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 1650 * v, 360 * v, 1.6, 0.14, 0.26);
        spawnTone(ctx, dest, now, 'sine', 220 * v, 95, 0.10, 0.10);
        return;
      }

      if (kind === 'hit') {
        spawnTone(ctx, dest, now, 'sine', 148 * v, 42, 0.14, 0.48);
        spawnTone(ctx, dest, now, 'triangle', 260 * v, 88, 0.10, 0.28);
        spawnNoise(ctx, dest, now, 'white', 'bandpass', 1450 * v, 520, 1.1, 0.11, 0.34);
        return;
      }

      if (kind === 'hurt') {
        spawnTone(ctx, dest, now, 'sawtooth', 175 * v, 62, 0.18, 0.32);
        spawnTone(ctx, dest, now, 'sine', 110 * v, 38, 0.20, 0.44);
        spawnNoise(ctx, dest, now, 'white', 'bandpass', 1900, 680, 1.0, 0.13, 0.30);
        return;
      }

      if (kind === 'shield_block') {
        spawnTone(ctx, dest, now, 'triangle', 410 * v, 370 * v, 0.28, 0.34);
        spawnTone(ctx, dest, now, 'sine', 645 * v, 605 * v, 0.26, 0.26);
        spawnTone(ctx, dest, now, 'sine', 1020 * v, 960 * v, 0.20, 0.18);
        spawnNoise(ctx, dest, now, 'white', 'highpass', 2600, 1800, 1.2, 0.10, 0.26);
        return;
      }

      if (kind === 'pickup') {
        const pitchStep = 0.94 + Math.random() * 0.22;
        const f1 = 560 * pitchStep;
        spawnTone(ctx, dest, now, 'sine', f1, f1 * 1.42, 0.085, 0.26);
        spawnTone(ctx, dest, now, 'sine', f1 * 1.5, f1 * 1.98, 0.12, 0.22, 0.038);
        return;
      }

      if (kind === 'eat') {
        spawnNoise(ctx, dest, now, 'crackle', 'bandpass', 1400 * v, 900 * v, 1.3, 0.12, 0.30);
        spawnTone(ctx, dest, now, 'triangle', 150 * v, 85, 0.08, 0.18);
        return;
      }

      if (kind === 'eat_finish') {
        spawnTone(ctx, dest, now, 'sine', 240, 390, 0.12, 0.24);
        spawnTone(ctx, dest, now, 'sine', 520, 680, 0.15, 0.18, 0.05);
        return;
      }

      if (kind === 'bow_release') {
        const charge = clamp(Number(opts && opts.charge) || 0.7, 0.2, 1.0);
        spawnTone(ctx, dest, now, 'triangle', 220 + charge * 90, 95, 0.18, 0.30);
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 2200 + charge * 900, 750, 2.0, 0.16, 0.28);
        return;
      }

      if (kind === 'arrow_hit') {
        spawnTone(ctx, dest, now, 'triangle', 320 * v, 110, 0.08, 0.28);
        spawnNoise(ctx, dest, now, 'white', 'bandpass', 2400, 1100, 1.6, 0.07, 0.22);
        return;
      }

      if (kind === 'creeper_fuse') {
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 1800, 4200, 2.2, 0.42, 0.34);
        spawnTone(ctx, dest, now, 'sawtooth', 160, 310, 0.38, 0.08);
        return;
      }

      if (kind === 'explosion') {
        const boomDest = createVoiceDestination(ctx, opts, 1.0) || dest;
        spawnTone(ctx, boomDest, now, 'sine', 118, 24, 0.65, 0.75);
        spawnTone(ctx, boomDest, now, 'triangle', 84, 26, 0.55, 0.55);
        spawnNoise(ctx, boomDest, now, 'white', 'lowpass', 2800, 180, 0.8, 0.55, 0.68);
        spawnNoise(ctx, boomDest, now, 'pink', 'lowpass', 620, 95, 0.7, 1.35, 0.58, 0.04);
        spawnNoise(ctx, boomDest, now, 'crackle', 'bandpass', 1200, 480, 0.9, 0.85, 0.34, 0.08);
        return;
      }

      if (kind === 'thunder') {
        const pan = (Math.random() - 0.5) * 1.1;
        let tDest = dest;
        if (typeof ctx.createStereoPanner === 'function') {
          const panner = ctx.createStereoPanner();
          panner.pan.value = pan;
          panner.connect(audioSfxBus || audioMaster);
          tDest = panner;
        }
        spawnNoise(ctx, tDest, now, 'white', 'bandpass', 2600, 320, 0.8, 0.28, 0.45);
        spawnTone(ctx, tDest, now, 'sine', 85, 28, 0.9, 0.50, 0.05);
        spawnNoise(ctx, tDest, now, 'pink', 'lowpass', 380, 75, 0.9, 2.6, 0.60, 0.06, 0.08);
        return;
      }

      if (kind === 'lava_quench') {
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 2600 * v, 1100 * v, 1.5, 0.34, 0.32);
        spawnNoise(ctx, dest, now, 'crackle', 'highpass', 1800, 1200, 1.0, 0.28, 0.20, 0.04);
        return;
      }

      if (kind === 'door') {
        spawnTone(ctx, dest, now, 'triangle', 148 * v, 195 * v, 0.16, 0.28);
        spawnTone(ctx, dest, now, 'sine', 95, 58, 0.08, 0.26, 0.08);
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 900, 520, 1.8, 0.14, 0.20);
        return;
      }

      if (kind === 'lever') {
        spawnTone(ctx, dest, now, 'triangle', 420 * v, 260 * v, 0.06, 0.24);
        spawnNoise(ctx, dest, now, 'white', 'bandpass', 2200, 1400, 1.8, 0.045, 0.22);
        return;
      }

      if (kind === 'piston') {
        spawnTone(ctx, dest, now, 'sine', 120, 54, 0.20, 0.42);
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 720, 260, 1.1, 0.22, 0.34);
        return;
      }

      if (kind === 'chest') {
        spawnTone(ctx, dest, now, 'triangle', 170 * v, 235 * v, 0.18, 0.26);
        spawnTone(ctx, dest, now, 'sine', 780, 620, 0.09, 0.14, 0.03);
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 850, 480, 1.4, 0.16, 0.20);
        return;
      }

      if (kind === 'bell') {
        const bellFreq = 523.25 * (0.98 + Math.random() * 0.04);
        for (const [ratio, amp, dur] of [[1, 0.34, 2.2], [1.2, 0.22, 1.8], [1.5, 0.20, 1.6], [2.0, 0.16, 1.2], [2.52, 0.10, 0.8]]) {
          spawnTone(ctx, dest, now, 'sine', bellFreq * ratio, bellFreq * ratio * 0.996, dur, amp, 0, 0.003);
        }
        spawnNoise(ctx, dest, now, 'white', 'bandpass', 2800, 1600, 2.0, 0.04, 0.18);
        return;
      }

      if (kind === 'craft') {
        spawnTone(ctx, dest, now, 'triangle', 220, 140, 0.07, 0.26);
        spawnTone(ctx, dest, now, 'sine', 523.25, 523.25, 0.18, 0.22, 0.03);
        spawnTone(ctx, dest, now, 'sine', 659.25, 659.25, 0.22, 0.20, 0.08);
        return;
      }

      if (kind === 'smelt') {
        spawnTone(ctx, dest, now, 'sine', 587.33, 587.33, 0.20, 0.20);
        spawnTone(ctx, dest, now, 'sine', 880, 880, 0.28, 0.18, 0.06);
        spawnNoise(ctx, dest, now, 'crackle', 'highpass', 1800, 1200, 1.0, 0.12, 0.14);
        return;
      }

      if (kind === 'journey') {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, idx) => {
          spawnTone(ctx, dest, now, 'sine', f, f, 0.45, 0.22, idx * 0.075, 0.01);
          spawnTone(ctx, dest, now, 'triangle', f * 0.5, f * 0.5, 0.42, 0.10, idx * 0.075, 0.01);
        });
        return;
      }

      if (kind === 'ui_click') {
        spawnTone(ctx, dest, now, 'sine', 640 * v, 420 * v, 0.032, 0.12, 0, 0.002);
        return;
      }

      if (kind === 'level_up') {
        [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((f, idx) => {
          spawnTone(ctx, dest, now, 'sine', f, f * 1.01, 0.34, 0.22, idx * 0.06, 0.008);
          spawnTone(ctx, dest, now, 'triangle', f * 0.5, f * 0.5, 0.28, 0.08, idx * 0.06, 0.008);
        });
        return;
      }

      if (kind === 'geode_chime') {
        [987.77, 1318.51, 1975.53].forEach((f, idx) => {
          spawnTone(ctx, dest, now, 'sine', f * v, f * v * 0.996, 0.55, 0.18 - idx * 0.03, idx * 0.03, 0.004);
        });
        return;
      }

      if (kind === 'spyglass') {
        spawnTone(ctx, dest, now, 'triangle', 320, 620, 0.09, 0.16);
        spawnNoise(ctx, dest, now, 'white', 'bandpass', 2400, 1400, 1.5, 0.06, 0.14);
        return;
      }

      if (kind === 'glider_wind') {
        spawnNoise(ctx, dest, now, 'pink', 'bandpass', 420, 960, 0.85, 0.55, 0.22, 0, 0.08);
        return;
      }

      if (kind === 'tnt_ignite') {
        spawnNoise(ctx, dest, now, 'crackle', 'bandpass', 1900, 4200, 1.8, 0.55, 0.32);
        spawnTone(ctx, dest, now, 'sawtooth', 180, 390, 0.35, 0.09);
        return;
      }

      if (kind === 'mob') {
        const mob = (opts && opts.mob) || 'cow';
        const mood = (opts && opts.mood) || 'idle';
        const pitchMul = mood === 'hurt' ? 1.24 : mood === 'death' ? 0.72 : (0.92 + Math.random() * 0.16);
        if (mob === 'cow') {
          spawnTone(ctx, dest, now, 'sawtooth', 128 * pitchMul, 96 * pitchMul, 0.42, 0.16, 0, 0.03);
          spawnTone(ctx, dest, now, 'triangle', 192 * pitchMul, 145 * pitchMul, 0.40, 0.12, 0, 0.03);
        } else if (mob === 'pig') {
          spawnTone(ctx, dest, now, 'sawtooth', 240 * pitchMul, 310 * pitchMul, 0.11, 0.16, 0, 0.01);
          spawnTone(ctx, dest, now, 'sawtooth', 225 * pitchMul, 275 * pitchMul, 0.12, 0.14, 0.14, 0.01);
        } else if (mob === 'sheep') {
          spawnTone(ctx, dest, now, 'triangle', 265 * pitchMul, 238 * pitchMul, 0.34, 0.20, 0, 0.02);
          spawnTone(ctx, dest, now, 'sine', 530 * pitchMul, 480 * pitchMul, 0.30, 0.08, 0, 0.02);
        } else if (mob === 'chicken') {
          spawnTone(ctx, dest, now, 'triangle', 720 * pitchMul, 540 * pitchMul, 0.075, 0.16);
          spawnTone(ctx, dest, now, 'triangle', 790 * pitchMul, 620 * pitchMul, 0.075, 0.14, 0.10);
        } else if (mob === 'dog') {
          spawnTone(ctx, dest, now, 'sawtooth', 290 * pitchMul, 165 * pitchMul, 0.12, 0.20);
          spawnNoise(ctx, dest, now, 'pink', 'bandpass', 950, 480, 1.4, 0.10, 0.16);
        } else if (mob === 'cat') {
          spawnTone(ctx, dest, now, 'sine', 560 * pitchMul, 740 * pitchMul, 0.14, 0.18, 0, 0.02);
          spawnTone(ctx, dest, now, 'sine', 740 * pitchMul, 490 * pitchMul, 0.20, 0.16, 0.13, 0.01);
        } else if (mob === 'villager') {
          spawnTone(ctx, dest, now, 'sawtooth', 165 * pitchMul, 148 * pitchMul, 0.22, 0.14, 0, 0.02);
          spawnTone(ctx, dest, now, 'triangle', 248 * pitchMul, 220 * pitchMul, 0.20, 0.12, 0.02, 0.02);
        } else if (mob === 'zombie') {
          spawnTone(ctx, dest, now, 'sawtooth', 118 * pitchMul, 82 * pitchMul, 0.38, 0.20, 0, 0.03);
          spawnNoise(ctx, dest, now, 'pink', 'bandpass', 620, 380, 1.8, 0.32, 0.16);
        } else if (mob === 'skeleton') {
          spawnTone(ctx, dest, now, 'triangle', 580 * pitchMul, 420 * pitchMul, 0.06, 0.18);
          spawnTone(ctx, dest, now, 'triangle', 740 * pitchMul, 520 * pitchMul, 0.06, 0.16, 0.07);
          spawnNoise(ctx, dest, now, 'white', 'bandpass', 2400, 1400, 2.0, 0.08, 0.16, 0.02);
        } else if (mob === 'spider') {
          spawnNoise(ctx, dest, now, 'crackle', 'bandpass', 3200 * pitchMul, 1900, 2.0, 0.16, 0.24);
          spawnTone(ctx, dest, now, 'sawtooth', 620 * pitchMul, 480 * pitchMul, 0.10, 0.10);
        } else if (mob === 'slime') {
          spawnTone(ctx, dest, now, 'sine', 160 * pitchMul, 390 * pitchMul, 0.13, 0.24);
          spawnNoise(ctx, dest, now, 'pink', 'bandpass', 1100, 1900, 1.8, 0.14, 0.20);
        } else {
          spawnTone(ctx, dest, now, 'triangle', 340 * pitchMul, 260 * pitchMul, 0.16, 0.15);
        }
        return;
      }

      // Generic fallback material impact
      spawnTone(ctx, dest, now, 'triangle', p[0] * v, Math.max(36, p[0] * 0.5), p[1], p[2]);
      spawnNoise(ctx, dest, now, p[8], p[3], p[4] * v, p[4] * 0.7, p[5], p[6], p[7]);
    }

    const AMBIENT_MUSIC_PROGRESSION = [
      [261.63, 329.63, 392.00, 493.88, 587.33], // Cmaj9
      [220.00, 261.63, 329.63, 392.00, 493.88], // Am9
      [174.61, 220.00, 261.63, 329.63, 392.00], // Fmaj9
      [196.00, 246.94, 293.66, 392.00, 440.00]  // G6
    ];

    function updateAmbientMusic(dt, undergroundDepth) {
      if (!audioContext || !audioMusicBus || !soundEnabled || musicVolume <= 0.01) return;
      if (musicRestTimer > 0) {
        musicRestTimer -= dt;
        return;
      }
      musicStepTimer -= dt;
      if (musicStepTimer > 0) return;

      const ctx = audioContext;
      const now = ctx.currentTime;
      const chord = AMBIENT_MUSIC_PROGRESSION[musicPhraseIndex % AMBIENT_MUSIC_PROGRESSION.length];
      const transpose = undergroundDepth > 10 ? 0.75 : 1.0;

      if (musicNoteIndex === 0) {
        // Warm felt-pad root + fifth beneath the phrase
        const padFilter = ctx.createBiquadFilter();
        padFilter.type = 'lowpass';
        padFilter.frequency.value = undergroundDepth > 10 ? 520 : 880;
        padFilter.connect(audioMusicBus);
        for (const rootFreq of [chord[0] * 0.5 * transpose, chord[2] * 0.5 * transpose]) {
          spawnTone(ctx, padFilter, now, 'triangle', rootFreq, rootFreq, 4.8, 0.14, 0, 0.65);
        }
      }

      // Soft felt-piano melody note
      const notePick = chord[(musicNoteIndex * 2 + (Math.random() < 0.3 ? 1 : 0)) % chord.length] * transpose;
      const noteFilter = ctx.createBiquadFilter();
      noteFilter.type = 'lowpass';
      noteFilter.frequency.value = 1150;
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = (Math.random() - 0.5) * 0.55;
        noteFilter.connect(panner);
        panner.connect(audioMusicBus);
      } else {
        noteFilter.connect(audioMusicBus);
      }
      spawnTone(ctx, noteFilter, now, 'sine', notePick, notePick * 0.998, 2.8, 0.20, 0, 0.025);
      spawnTone(ctx, noteFilter, now, 'triangle', notePick * 2.0, notePick * 1.995, 1.9, 0.055, 0, 0.018);

      musicNoteIndex++;
      if (musicNoteIndex >= 4) {
        musicNoteIndex = 0;
        musicPhraseIndex++;
        if (musicPhraseIndex % 4 === 0) {
          musicRestTimer = 9.0 + Math.random() * 8.0; // Natural breathing space between movements
        } else {
          musicStepTimer = 2.2 + Math.random() * 1.2;
        }
      } else {
        musicStepTimer = 1.45 + Math.random() * 1.1;
      }
    }

    function updateAudioAmbience(dt) {
      if (!audioContext || !soundEnabled) return;
      if (audioContext.state === 'suspended') return;
      const px = Math.floor(player.x);
      const py = Math.floor(player.y + 1.5);
      const pz = Math.floor(player.z);
      const surfaceY = voidWorld ? 16 : heightAt(px, pz);
      const undergroundDepth = voidWorld ? 0 : Math.max(0, surfaceY - player.y);

      // Periodic lightweight scan for roof cover, nearby water, and lava/fire
      audioEnvScanTimer -= dt;
      if (audioEnvScanTimer <= 0) {
        audioEnvScanTimer = 0.40;
        let roofHits = 0;
        for (let oy = 1; oy <= 8; oy++) {
          const id = getLoadedBlock(px, Math.floor(player.y + 1.8) + oy, pz);
          if (id && id !== 0 && !isWaterBlock(id) && BLOCKS[id] && BLOCKS[id].solid) {
            roofHits = 1;
            break;
          }
        }
        audioRoofed = roofHits;

        let waterCount = 0;
        let fireCount = 0;
        for (let dz = -4; dz <= 4; dz += 2) {
          for (let dx = -4; dx <= 4; dx += 2) {
            for (let dy = -2; dy <= 2; dy += 2) {
              const id = getLoadedBlock(px + dx, py + dy, pz + dz);
              if (isWaterBlock(id)) waterCount++;
              else if (id === 144 || id === 198 || id === 34 || id === 12) fireCount += (id === 144 ? 2 : 0.35);
            }
          }
        }
        audioNearWater = clamp(waterCount / 10, 0, 1);
        audioNearFire = clamp(fireCount / 4, 0, 1);
      }

      // Dynamic cave reverb depth
      if (audioReverbSend) {
        const caveFactor = clamp((undergroundDepth - 3) / 14, 0, 1);
        setAudioGainSmooth(audioReverbSend.gain, 0.12 + caveFactor * 0.38, 0.25);
      }

      const nodes = audioAmbienceNodes;
      if (nodes) {
        const eyeSubmerged = isWaterBlock(getLoadedBlock(px, Math.floor(player.y + 1.62), pz));
        const rainShelter = audioRoofed ? 0.28 : 1.0;
        const rainActive = (weatherState.type === 'rain' || weatherState.type === 'storm') ? weatherState.intensity : 0;
        const rainTarget = eyeSubmerged ? 0.04 : rainActive * rainShelter * clamp(1 - undergroundDepth / 18, 0, 1);
        setAudioGainSmooth(nodes.rainGain.gain, rainTarget * 0.34, 0.25);
        setAudioGainSmooth(nodes.rainPatterGain.gain, rainTarget * (audioRoofed ? 0.08 : 0.24), 0.25);

        const biome = voidWorld ? 'plains' : biomeAtPlayer(player.x, player.y, player.z);
        const isWindyBiome = ['mountains', 'snowy', 'desert', 'volcanic', 'grove', 'taiga'].includes(biome);
        const altFactor = clamp((player.y - 16) / 28, 0, 1);
        const windLevel = eyeSubmerged ? 0.04 : undergroundDepth > 6
          ? 0.16
          : clamp(0.08 + (isWindyBiome ? 0.14 : 0.04) + altFactor * 0.14 + rainActive * 0.16, 0.06, 0.42);
        const windFreq = undergroundDepth > 6
          ? 125 + Math.sin(animalClock * 0.35) * 35
          : 290 + (isWindyBiome ? 150 : 60) + Math.sin(animalClock * 0.45) * 90;
        setAudioGainSmooth(nodes.windGain.gain, windLevel, 0.35);
        setAudioGainSmooth(nodes.windFilter.frequency, windFreq, 0.35);

        const waterTarget = eyeSubmerged ? 0.26 : audioNearWater * 0.24;
        setAudioGainSmooth(nodes.waterGain.gain, waterTarget, 0.25);
        setAudioGainSmooth(nodes.waterFilter.frequency, eyeSubmerged ? 260 : 660, 0.20);

        const fireTarget = (audioNearFire * 0.22) + (furnaceState.burnTime > 0 ? 0.12 : 0);
        setAudioGainSmooth(nodes.fireGain.gain, fireTarget, 0.25);
      }

      // Cave water drip plink
      if (undergroundDepth >= 8) {
        caveDripTimer -= dt;
        if (caveDripTimer <= 0) {
          caveDripTimer = 2.6 + Math.random() * 5.2;
          const ox = player.x + (Math.random() - 0.5) * 12;
          const oz = player.z + (Math.random() - 0.5) * 12;
          const dest = createVoiceDestination(audioContext, { x: ox, y: player.y + 2, z: oz }, 0.35, audioAmbienceBus);
          if (dest) {
            const dripF = 920 + Math.random() * 560;
            spawnTone(audioContext, dest, audioContext.currentTime, 'sine', dripF, dripF * 1.48, 0.12, 0.26);
          }
        }
      }

      // Surface birdsong by day / subtle cricket chirps by night
      if (!voidWorld && undergroundDepth < 3 && weatherState.intensity < 0.35) {
        const biome = biomeAtPlayer(player.x, player.y, player.z);
        if (!['desert', 'volcanic', 'snowy', 'badlands'].includes(biome)) {
          natureChirpTimer -= dt;
          if (natureChirpTimer <= 0) {
            const sunHeight = Math.sin(worldTime * Math.PI * 2);
            const ox = player.x + (Math.random() - 0.5) * 16;
            const oz = player.z + (Math.random() - 0.5) * 16;
            const dest = createVoiceDestination(audioContext, { x: ox, y: player.y + 4, z: oz }, 0.22, audioAmbienceBus);
            if (sunHeight > 0.05 && dest) {
              natureChirpTimer = 3.2 + Math.random() * 5.5;
              const t0 = audioContext.currentTime;
              const f = 1950 + Math.random() * 900;
              spawnTone(audioContext, dest, t0, 'sine', f, f * 1.28, 0.08, 0.18, 0, 0.01);
              spawnTone(audioContext, dest, t0, 'sine', f * 1.15, f * 0.92, 0.10, 0.15, 0.11, 0.01);
              if (Math.random() < 0.55) spawnTone(audioContext, dest, t0, 'sine', f * 1.32, f * 1.55, 0.09, 0.14, 0.25, 0.01);
            } else if (sunHeight < -0.15 && dest) {
              natureChirpTimer = 2.4 + Math.random() * 3.8;
              const t0 = audioContext.currentTime;
              const cf = 3650 + Math.random() * 300;
              for (let c = 0; c < 3; c++) {
                spawnTone(audioContext, dest, t0, 'sine', cf, cf * 0.96, 0.04, 0.09, c * 0.065, 0.005);
              }
            } else {
              natureChirpTimer = 3.5;
            }
          }
        }
      }

      // Natural ambient mob chatter from nearby creatures
      if (!voidWorld && animals.length > 0) {
        mobAmbientSoundTimer -= dt;
        if (mobAmbientSoundTimer <= 0) {
          mobAmbientSoundTimer = 3.6 + Math.random() * 4.4;
          const nearby = [];
          for (let i = 0; i < animals.length; i++) {
            const a = animals[i];
            const d = Math.hypot(a.x - player.x, a.z - player.z);
            if (d < 18 && a.type !== 'creeper' && a.type !== 'fox') nearby.push(a);
          }
          if (nearby.length) {
            const pick = nearby[Math.floor(Math.random() * nearby.length)];
            playSound('mob', 0, { mob: pick.type, mood: 'idle', x: pick.x, y: pick.y + 0.8, z: pick.z });
          }
        }
      }

      updateAmbientMusic(dt, undergroundDepth);
    }

    function updateFootsteps(dt, moved) {
      if (!moved || !onGround || paused || inventoryOpen || dead) {
        footstepTimer = Math.min(footstepTimer, 0.08);
        return;
      }
      footstepTimer -= dt;
      if (footstepTimer <= 0) {
        const feetId = getLoadedBlock(Math.floor(player.x), Math.floor(player.y + 0.12), Math.floor(player.z));
        const groundId = isWaterBlock(feetId)
          ? feetId
          : getLoadedBlock(Math.floor(player.x), Math.floor(player.y - 0.08), Math.floor(player.z));
        const sneaking = keys.has('shift');
        const sprinting = isSprinting() && !sneaking;
        playSound('step', groundId, { volumeScale: sneaking ? 0.48 : sprinting ? 1.05 : 0.78 });
        footstepTimer = sneaking ? 0.44 : sprinting ? 0.26 : 0.36;
      }
    }

    const MAX_ANIMALS = 26;
    const MAX_HOSTILES = 10;
    let animalSpawnTimer = 3.0;
    let hostileSpawnTimer = 4.0;
    let animalSpawnAnchorX = player.x;
    let animalSpawnAnchorZ = player.z;

    function isNearLightSource(x, y, z, minRadius = 8) {
      const rSq = minRadius * minRadius;
      const pcx = floorDiv(Math.floor(x), CHUNK_SIZE);
      const pcz = floorDiv(Math.floor(z), CHUNK_SIZE);
      for (let cz = pcz - 1; cz <= pcz + 1; cz++) {
        for (let cx = pcx - 1; cx <= pcx + 1; cx++) {
          const bucket = lightSourcesByChunk.get(key2(cx, cz));
          if (!bucket) continue;
          for (const source of bucket.values()) {
            const dx = source.x + 0.5 - x;
            const dy = source.y + 0.5 - y;
            const dz = source.z + 0.5 - z;
            if (dx * dx + dy * dy + dz * dz <= rSq) return true;
          }
        }
      }
      return false;
    }

    function isMobHazardousBlock(blockId) {
      return blockId === 144 || blockId === 198 || blockId === 30 || isWaterBlock(blockId);
    }

    function createAnimal(type, x, z, surface, variant = '') {
      const stats = {
        pig:      { speed: 0.72, health: 5 },
        cow:      { speed: 0.62, health: 8 },
        sheep:    { speed: 0.65, health: 6 },
        dog:      { speed: 1.05, health: 10 },
        cat:      { speed: 0.92, health: 6 },
        chicken:  { speed: 0.78, health: 3 },
        fox:      { speed: 1.15, health: 6 },
        zombie:   { speed: 1.48, health: 12 },
        skeleton: { speed: 1.32, health: 10 },
        spider:   { speed: 1.82, health: 9 },
        slime:    { speed: 1.18, health: 8 },
        creeper:  { speed: 1.36, health: 10 },
        villager: { speed: 0.44, health: 99 }
      };
      const cfg = stats[type] || stats.pig;
      return {
        uid: type + '-' + Math.random().toString(36).slice(2, 9),
        type,
        variant: String(variant || ''),
        profession: type === 'villager' ? 'farmer' : '',
        greet: false,
        x,
        z,
        y: surface,
        homeX: x,
        homeZ: z,
        targetX: x,
        targetZ: z,
        yaw: Math.random() * Math.PI * 2,
        headYaw: 0,
        headPitch: 0,
        walk: 0,
        timer: 1 + Math.random() * 3,
        aiState: 'wander',
        panicTimer: 0,
        attackCooldown: 0,
        burnTimer: 0,
        hopTimer: Math.random() * 1.1,
        fuseProgress: 0,
        provoked: false,
        knockX: 0,
        knockZ: 0,
        speed: cfg.speed,
        vy: 0,
        grounded: true,
        blockedTime: 0,
        pathTimer: Math.random() * 0.32,
        stepChoice: null,
        health: cfg.health,
        hurtTimer: 0
      };
    }

    function trySpawnAnimal(initial, centerX, centerZ) {
      if (animals.length >= MAX_ANIMALS) return false;
      const originX = Number.isFinite(centerX) ? centerX : player.x;
      const originZ = Number.isFinite(centerZ) ? centerZ : player.z;

      for (let attempt = 0; attempt < 32; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const distance = initial
          ? 9 + Math.random() * 18
          : 18 + Math.random() * 24;

        const x = Math.floor(originX + Math.cos(angle) * distance) + 0.5;
        const z = Math.floor(originZ + Math.sin(angle) * distance) + 0.5;
        const bx = Math.floor(x);
        const bz = Math.floor(z);
        if (!chunks.has(key2(floorDiv(bx, CHUNK_SIZE), floorDiv(bz, CHUNK_SIZE)))) continue;
        const top = heightAt(bx, bz);
        const ground = animalGroundY(x, z, top + 1);
        const biome = biomeAt(bx, bz, top);

        const groundBlock = getLoadedBlock(bx, ground - 1, bz);
        if (ground <= 12 || (groundBlock !== 1 && groundBlock !== 28 && groundBlock !== 67)) continue;
        if (!animalCanOccupy(x, z, ground)) continue;
        if (Math.hypot(x - player.x, z - player.z) < 8) continue;

        const crowded = animals.some(animal =>
          Math.hypot(animal.x - x, animal.z - z) < 2.8
        );
        if (crowded) continue;

        const typeRoll = Math.random();
        let type = 'pig';
        let variant = '';
        if (biome === 'snowy' || biome === 'taiga' || groundBlock === 28) {
          type = typeRoll < 0.28 ? 'fox' : typeRoll < 0.54 ? 'sheep' : typeRoll < 0.78 ? 'dog' : 'chicken';
          if (type === 'fox' && (biome === 'snowy' || groundBlock === 28)) variant = 'snow';
        } else if (biome === 'forest' || biome === 'cherry' || biome === 'jungle') {
          type = typeRoll < 0.22 ? 'fox' : typeRoll < 0.44 ? 'chicken' : typeRoll < 0.64 ? 'pig' : typeRoll < 0.82 ? 'cow' : typeRoll < 0.92 ? 'dog' : 'cat';
        } else {
          type = typeRoll < 0.18 ? 'pig' : typeRoll < 0.36 ? 'cow' : typeRoll < 0.54 ? 'sheep' : typeRoll < 0.72 ? 'chicken' : typeRoll < 0.86 ? 'dog' : typeRoll < 0.94 ? 'cat' : 'fox';
        }

        animals.push(createAnimal(type, x, z, ground, variant));
        return true;
      }

      return false;
    }

    function trySpawnHostileMob() {
      const hostileCount = animals.reduce((n, a) => n + (HOSTILE_MOBS.has(a.type) ? 1 : 0), 0);
      if (hostileCount >= MAX_HOSTILES || animals.length >= MAX_ANIMALS + MAX_HOSTILES) return false;

      const sunHeight = Math.sin(worldTime * Math.PI * 2);
      const isNight = sunHeight < -0.05;

      for (let attempt = 0; attempt < 24; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const distance = 15 + Math.random() * 22;
        const x = Math.floor(player.x + Math.cos(angle) * distance) + 0.5;
        const z = Math.floor(player.z + Math.sin(angle) * distance) + 0.5;
        const bx = Math.floor(x);
        const bz = Math.floor(z);
        if (!chunks.has(key2(floorDiv(bx, CHUNK_SIZE), floorDiv(bz, CHUNK_SIZE)))) continue;

        const surfY = heightAt(bx, bz);
        let spawnY = -999;
        let isCave = false;

        if (!isNight || Math.random() < 0.42) {
          // Probe dark cave shelves underground near player height
          const startY = Math.min(surfY - 3, Math.floor(player.y) + 8);
          const minScan = Math.max(WORLD_MIN_Y + 3, Math.floor(player.y) - 10);
          for (let y = startY; y >= minScan; y--) {
            const floorId = getLoadedBlock(bx, y - 1, bz);
            const body1 = getLoadedBlock(bx, y, bz);
            const body2 = getLoadedBlock(bx, y + 1, bz);
            if (floorId && BLOCKS[floorId] && BLOCKS[floorId].solid && !isMobHazardousBlock(floorId) &&
                (!body1 || !BLOCKS[body1]?.solid) && (!body2 || !BLOCKS[body2]?.solid)) {
              spawnY = y;
              isCave = true;
              break;
            }
          }
        }
        if (spawnY === -999 && isNight) {
          const topGround = animalGroundY(x, z, surfY + 1);
          const gBlock = getLoadedBlock(bx, topGround - 1, bz);
          if (gBlock && BLOCKS[gBlock]?.solid && !isMobHazardousBlock(gBlock) && !isWaterBiome(biomeAt(bx, bz, surfY))) {
            spawnY = topGround;
          }
        }
        if (spawnY === -999) continue;
        // Placed torches & lanterns protect a radius around player shelters and tunnels
        if (isNearLightSource(x, spawnY, z, 8.5)) continue;

        const biome = biomeAt(bx, bz, surfY);
        const r = Math.random();
        let type = 'zombie';
        if (isCave && r < 0.24) type = 'slime';
        else if (!isCave && biome === 'swamp' && r < 0.30) type = 'slime';
        else if (r < 0.34) type = 'zombie';
        else if (r < 0.60) type = 'skeleton';
        else if (r < 0.82) type = 'spider';
        else type = 'creeper';

        const candidate = createAnimal(type, x, z, spawnY);
        if (!animalCanOccupy(x, z, spawnY, candidate)) continue;
        animals.push(candidate);
        return true;
      }
      return false;
    }

    function spawnAnimals() {
      // Keep deterministic village villagers generated with their terrain chunks.
      for (let i = animals.length - 1; i >= 0; i--) if (animals[i].type !== 'villager') animals.splice(i, 1);
      projectiles.length = 0;
      animalSpawnAnchorX = player.x;
      animalSpawnAnchorZ = player.z;

      // Start with a small herd. The periodic spawn system fills in other
      // grassy areas as the player explores.
      const startingCount = 7 + Math.floor(Math.random() * 3);
      for (let i = 0; i < startingCount; i++) {
        trySpawnAnimal(true, player.x, player.z);
      }

      animalSpawnTimer = 4 + Math.random() * 4;
      hostileSpawnTimer = 5.0;
    }

    function spawnModEntitiesNearby() {
      if(voidWorld||!activeModEntities.length||animals.length>=MAX_ANIMALS) return 0;
      let spawned=0;
      const nearbyChunks=Array.from(chunks.values()).filter(chunk=>
        Math.hypot(chunk.cx*CHUNK_SIZE+8-player.x,chunk.cz*CHUNK_SIZE+8-player.z)<=38
      );
      for(const entity of activeModEntities) {
        for(const chunk of nearbyChunks) {
          if(animals.length>=MAX_ANIMALS) return spawned;
          const spawnKey=entity.id+'@'+chunk.cx+','+chunk.cz;
          if(animals.some(animal=>animal.spawnKey===spawnKey)) continue;
          const rule=entity.spawn;
          if(hash2(chunk.cx,chunk.cz,seed^entity.seedSalt^0x7e11)>rule.chance) continue;
          const groupSize=rule.groupMin+Math.floor(hash2(chunk.cx,chunk.cz,seed^entity.seedSalt^0x7e12)*(rule.groupMax-rule.groupMin+1));
          let inGroup=0;
          for(let index=0;index<groupSize&&animals.length<MAX_ANIMALS;index++) {
            const x=chunk.cx*CHUNK_SIZE+Math.floor(hash2(chunk.cx+index,chunk.cz,seed^entity.seedSalt^0x7e13)*CHUNK_SIZE)+0.5;
            const z=chunk.cz*CHUNK_SIZE+Math.floor(hash2(chunk.cz-index,chunk.cx,seed^entity.seedSalt^0x7e14)*CHUNK_SIZE)+0.5;
            const bx=Math.floor(x),bz=Math.floor(z),top=heightAt(bx,bz),biome=biomeAt(bx,bz,top);
            if(rule.biomes.length&&!rule.biomes.includes(biome)) continue;
            if(top<rule.minY||top>rule.maxY||isWaterBiome(biome)) continue;
            const ground=animalGroundY(x,z,top+1);
            const groundBlock=getLoadedBlock(bx,ground-1,bz);
            if(!groundBlock||!BLOCKS[groundBlock]||!BLOCKS[groundBlock].solid||isWaterBlock(groundBlock)) continue;
            if(Math.hypot(x-player.x,z-player.z)<7||!animalCanOccupy(x,z,ground,entity)) continue;
            const animal=createAnimal('mod_entity',x,z,ground);
            Object.assign(animal,{
              modEntity:true,modEntityId:entity.id,displayName:entity.name,
              behaviour:entity.behaviour,model:entity.model,color:entity.color,
              scale:entity.scale,radius:entity.radius,height:entity.height,
              health:entity.health,speed:entity.speed,spawnKey,
              id:spawnKey+':'+index,homeX:x,homeZ:z,targetX:x,targetZ:z
            });
            animals.push(animal);
            emitModEvent('entity.spawned',{entityId:entity.id,name:entity.name,x,y:ground,z,spawnKey});
            inGroup++;spawned++;
          }
          if(inGroup) break;
        }
      }
      return spawned;
    }

    function updateAnimalSpawning(dt) {
      animalSpawnTimer -= dt;
      hostileSpawnTimer -= dt;

      const exploredDistance = Math.hypot(
        player.x - animalSpawnAnchorX,
        player.z - animalSpawnAnchorZ
      );

      if (exploredDistance > 24) {
        animalSpawnAnchorX = player.x;
        animalSpawnAnchorZ = player.z;
        animalSpawnTimer = Math.min(animalSpawnTimer, 1.2);
        hostileSpawnTimer = Math.min(hostileSpawnTimer, 1.6);
      }

      if (animalSpawnTimer <= 0 && animals.length < MAX_ANIMALS) {
        const groupSize = 2 + Math.floor(Math.random() * 2);
        let spawned = 0;
        for (let i = 0; i < groupSize && animals.length < MAX_ANIMALS; i++) {
          if (trySpawnAnimal(false, player.x, player.z)) spawned++;
        }
        spawned += spawnModEntitiesNearby();
        animalSpawnTimer = spawned > 0 ? 9 + Math.random() * 7 : 4 + Math.random() * 4;
      }

      if (hostileSpawnTimer <= 0) {
        trySpawnHostileMob();
        hostileSpawnTimer = 4.5 + Math.random() * 3.5;
      }

      for (let i = animals.length - 1; i >= 0; i--) {
        const animal = animals[i];
        const distance = Math.hypot(
          animal.x - player.x,
          animal.z - player.z
        );
        if (distance > 58) {
          if (animal.modEntity) emitModEvent('entity.despawned', { entityId: animal.modEntityId, x: animal.x, y: animal.y, z: animal.z, reason: 'distance' });
          animals.splice(i, 1);
        }
      }
    }

    function chooseAnimalTarget(animal, avoidAngle) {
      if(animal.modEntity) {
        const dx=player.x-animal.x,dz=player.z-animal.z,distance=Math.hypot(dx,dz)||1;
        if(animal.behaviour==='stationary') {
          animal.targetX=animal.x;animal.targetZ=animal.z;animal.timer=3.0;return;
        }
        if(animal.behaviour==='follow_player') {
          const angle=Math.atan2(dz,dx);
          if(distance>2.2) {
            animal.targetX=player.x-Math.cos(angle)*1.65;
            animal.targetZ=player.z-Math.sin(angle)*1.65;
          } else { animal.targetX=animal.x;animal.targetZ=animal.z; }
          animal.timer=0.55;return;
        }
        if(animal.behaviour==='avoid_player'&&distance<15) {
          const angle=Math.atan2(-dz,-dx);
          animal.targetX=animal.x+Math.cos(angle)*5;
          animal.targetZ=animal.z+Math.sin(angle)*5;
          animal.timer=1.1;return;
        }
        if(animal.behaviour==='guard'&&Math.hypot(animal.x-animal.homeX,animal.z-animal.homeZ)>4) {
          animal.targetX=animal.homeX;animal.targetZ=animal.homeZ;animal.timer=1.2;return;
        }
        const angle=(Number.isFinite(avoidAngle)?avoidAngle:hash2(Math.floor(animal.x*7),Math.floor(animal.z*9),seed^animal.modEntityId.length)*Math.PI*2);
        const distanceToWalk=animal.behaviour==='guard'?1.5:2.5;
        animal.targetX=animal.behaviour==='guard'
          ? animal.homeX+Math.cos(angle)*distanceToWalk
          : animal.x+Math.cos(angle)*distanceToWalk;
        animal.targetZ=animal.behaviour==='guard'
          ? animal.homeZ+Math.sin(angle)*distanceToWalk
          : animal.z+Math.sin(angle)*distanceToWalk;
        animal.timer=animal.behaviour==='guard'?2.4:2.0;
        return;
      }

      if (animal.panicTimer > 0) {
        const awayAngle = Math.atan2(animal.z - player.z, animal.x - player.x) + (Math.random() - 0.5) * 0.7;
        animal.aiState = 'flee';
        animal.targetX = animal.x + Math.cos(awayAngle) * 6.0;
        animal.targetZ = animal.z + Math.sin(awayAngle) * 6.0;
        animal.timer = 1.2 + Math.random() * 0.8;
        return;
      }

      // Villagers stay near home at night and flee hostiles
      if (animal.type === 'villager') {
        const sunHeight = Math.sin(worldTime * Math.PI * 2);
        if (sunHeight < -0.06 && Math.hypot(animal.homeX - animal.x, animal.homeZ - animal.z) > 2.5) {
          animal.aiState = 'return_home';
          animal.targetX = animal.homeX;
          animal.targetZ = animal.homeZ;
          animal.timer = 2.0;
          return;
        }
      }

      // Passive & wildlife state machine: idle, graze, herd cohesion, or explore
      const stateRoll = Math.random();
      if (!HOSTILE_MOBS.has(animal.type) && !Number.isFinite(avoidAngle)) {
        if (stateRoll < 0.24) {
          animal.aiState = 'idle';
          animal.targetX = animal.x;
          animal.targetZ = animal.z;
          animal.timer = 1.6 + Math.random() * 2.2;
          return;
        }
        if ((animal.type === 'cow' || animal.type === 'sheep' || animal.type === 'pig' || animal.type === 'chicken') && stateRoll < 0.48) {
          animal.aiState = 'graze';
          animal.targetX = animal.x;
          animal.targetZ = animal.z;
          animal.timer = 2.2 + Math.random() * 2.4;
          return;
        }
        // Herd cohesion: drift gently toward nearest same-species companion if spread out
        if (stateRoll < 0.72) {
          let sumX = 0, sumZ = 0, peers = 0;
          for (const other of animals) {
            if (other === animal || other.type !== animal.type) continue;
            const d = Math.hypot(other.x - animal.x, other.z - animal.z);
            if (d > 2.8 && d < 14) { sumX += other.x; sumZ += other.z; peers++; }
          }
          if (peers > 0) {
            animal.aiState = 'herd';
            animal.targetX = sumX / peers + (Math.random() - 0.5) * 1.6;
            animal.targetZ = sumZ / peers + (Math.random() - 0.5) * 1.6;
            animal.timer = 2.6 + Math.random() * 1.8;
            return;
          }
        }
      }

      animal.aiState = 'wander';
      const randomAngle = Math.random() * Math.PI * 2;
      const angle = Number.isFinite(avoidAngle)
        ? avoidAngle + (Math.random() - 0.5) * 1.1
        : randomAngle;
      const distance = 2.4 + Math.random() * 4.5;
      animal.targetX = animal.x + Math.cos(angle) * distance;
      animal.targetZ = animal.z + Math.sin(angle) * distance;
      animal.timer = 2.5 + Math.random() * 3.0;
    }

    function chooseAnimalStep(animal, desiredAngle) {
      const offsets = [0, Math.PI / 5, -Math.PI / 5, Math.PI * 0.42, -Math.PI * 0.42, Math.PI * 0.72, -Math.PI * 0.72, Math.PI];
      let best = null;
      let bestScore = -Infinity;

      for (const offset of offsets) {
        const angle = desiredAngle + offset;
        const distance = 0.48;
        const nx = animal.x + Math.cos(angle) * distance;
        const nz = animal.z + Math.sin(angle) * distance;
        const groundY = animalGroundY(nx, nz, animal.y + 0.5);
        const rise = groundY - animal.y;
        const drop = animal.y - groundY;

        if (rise > 1.12 || drop > 2.2) continue;
        const floorId = getLoadedBlock(Math.floor(nx), Math.floor(groundY - 1), Math.floor(nz));
        const feetId = getLoadedBlock(Math.floor(nx), Math.floor(groundY), Math.floor(nz));
        if (isMobHazardousBlock(floorId) || isMobHazardousBlock(feetId)) continue;

        const testY = rise > 0.12 ? groundY : animal.y;
        if (!animalCanOccupy(nx, nz, testY, animal)) continue;

        const alignment = Math.cos(offset);
        const score = alignment - Math.abs(rise) * 0.30 - Math.max(0, drop - 0.8) * 0.25;

        if (score > bestScore) {
          bestScore = score;
          best = { x: nx, z: nz, y: groundY, angle, rise };
        }
      }

      return best;
    }

    function spawnProjectile(shooter, targetX, targetY, targetZ) {
      const dx = targetX - shooter.x;
      const dz = targetZ - shooter.z;
      const dist = Math.hypot(dx, dz) || 1;
      const speed = 15.5;
      const flightTime = dist / speed;
      const dy = (targetY + 1.05) - (shooter.y + 1.35);
      const vy = dy / flightTime + 0.5 * 9.8 * flightTime;
      projectiles.push({
        x: shooter.x + (dx / dist) * 0.45,
        y: shooter.y + 1.35,
        z: shooter.z + (dz / dist) * 0.45,
        vx: (dx / dist) * speed,
        vy,
        vz: (dz / dist) * speed,
        damage: 2.5,
        age: 0,
        owner: shooter
      });
    }

    function updateProjectiles(dt) {
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.age += dt;
        p.vy -= 9.8 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.age > 4.5) { projectiles.splice(i, 1); continue; }
        const hitBlock = getLoadedBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
        if (hitBlock && BLOCKS[hitBlock] && BLOCKS[hitBlock].solid) {
          playSound('arrow_hit', hitBlock, { x: p.x, y: p.y, z: p.z });
          projectiles.splice(i, 1);
          continue;
        }
        if (p.owner === 'player') {
          let hitEntity = false;
          for (let a = animals.length - 1; a >= 0; a--) {
            const animal = animals[a];
            const hitbox = getAnimalHitbox(animal);
            if (Math.abs(p.x - animal.x) <= hitbox.radius + 0.18 &&
                Math.abs(p.z - animal.z) <= hitbox.radius + 0.18 &&
                p.y >= animal.y && p.y <= animal.y + hitbox.height) {
              animal.health = Math.max(0, animal.health - p.damage);
              animal.hurtTimer = 0.25;
              animal.provoked = true;
              const spd = Math.hypot(p.vx, p.vz) || 1;
              animal.knockX = (p.vx / spd) * 4.2;
              animal.knockZ = (p.vz / spd) * 4.2;
              if (animal.grounded) { animal.vy = 2.4; animal.grounded = false; }
              if (HOSTILE_MOBS.has(animal.type)) {
                animal.aiState = 'attack';
                animal.targetX = player.x;
                animal.targetZ = player.z;
              } else if (animal.type !== 'dog' && animal.type !== 'cat' && animal.type !== 'villager') {
                animal.aiState = 'flee';
                animal.panicTimer = 4.0;
              }
              playSound('arrow_hit', 0, { x: animal.x, y: animal.y + 0.7, z: animal.z });
              if (animal.health <= 0) {
                animals.splice(a, 1);
                const drops = {
                  pig: 22, cow: 23, sheep: 24, chicken: 22, fox: 24,
                  zombie: Math.random() < 0.25 ? 35 : 38, skeleton: 18, spider: 70, slime: 123, creeper: 8
                };
                if (drops[animal.type]) spawnItemDrop(drops[animal.type], 1, animal.x, animal.y + 0.5, animal.z);
                playSound('mob', 0, { mob: animal.type, mood: 'death', x: animal.x, y: animal.y + 0.8, z: animal.z });
                addXp(HOSTILE_MOBS.has(animal.type) ? 5 : 2);
                showMessage(animal.type.charAt(0).toUpperCase() + animal.type.slice(1) + ' defeated by arrow');
              } else {
                playSound('mob', 0, { mob: animal.type, mood: 'hurt', x: animal.x, y: animal.y + 0.8, z: animal.z });
                showMessage(animal.type.charAt(0).toUpperCase() + animal.type.slice(1) + ' hit · ' + Math.ceil(animal.health) + ' HP left');
              }
              projectiles.splice(i, 1);
              hitEntity = true;
              break;
            }
          }
          if (hitEntity) continue;
          if (options.playerCombat) {
            for (const entry of remotePlayers.values()) {
              if (entry.dead) continue;
              if (Math.abs(p.x - entry.x) <= PLAYER_HITBOX.radius + 0.16 &&
                  Math.abs(p.z - entry.z) <= PLAYER_HITBOX.radius + 0.16 &&
                  p.y >= entry.y && p.y <= entry.y + 1.95) {
                if (typeof options.onPlayerAttack === 'function') {
                  try { options.onPlayerAttack({ id: entry.id, name: entry.name, damage: p.damage, weapon: 190 }); } catch (_) {}
                }
                playSound('arrow_hit', 0, { x: entry.x, y: entry.y + 1.0, z: entry.z });
                projectiles.splice(i, 1);
                break;
              }
            }
          }
          continue;
        }
        if (!dead && mode === 'survival' &&
            Math.abs(p.x - player.x) < player.radius + 0.16 &&
            Math.abs(p.z - player.z) < player.radius + 0.16 &&
            p.y >= player.y && p.y <= player.y + player.height) {
          damage(p.damage, p.owner || { x: p.x - p.vx * 0.25, z: p.z - p.vz * 0.25 });
          showMessage('Hit by Skeleton arrow!');
          playSound('arrow_hit', 0);
          projectiles.splice(i, 1);
        }
      }
    }

    function renderProjectiles() {
      if (!threeRenderer) return;
      if (!projectiles.length) {
        threeRenderer.setGeometryLayer('projectiles', [], [], []);
        return;
      }
      const pos = [], col = [], uv = [];
      for (const p of projectiles) {
        const ang = Math.atan2(p.vx, p.vz);
        appendRemoteBox([p.x, p.y, p.z, 0.08, 0.08, 0.52, ang], [0.85, 0.78, 0.62], pos, col, uv);
        appendRemoteBox([p.x, p.y, p.z, 0.12, 0.12, 0.12, ang], [0.95, 0.95, 0.95], pos, col, uv);
      }
      threeRenderer.setGeometryLayer('projectiles', pos, col, uv);
    }

    function triggerCreeperExplosion(creeper) {
      const idx = animals.indexOf(creeper);
      if (idx >= 0) animals.splice(idx, 1);
      playSound('explosion', 0, { x: creeper.x, y: creeper.y + 0.8, z: creeper.z });
      const cx = Math.floor(creeper.x), cy = Math.floor(creeper.y), cz = Math.floor(creeper.z);
      for (let oy = -1; oy <= 2; oy++) {
        for (let oz = -2; oz <= 2; oz++) {
          for (let ox = -2; ox <= 2; ox++) {
            const d = ox * ox + oy * oy + oz * oz;
            if (d > 5) continue;
            const id = getLoadedBlock(cx + ox, cy + oy, cz + oz);
            if (id && id !== 7 && BLOCKS[id] && !BLOCKS[id].liquid) {
              setBlock(cx + ox, cy + oy, cz + oz, AIR, true);
            }
          }
        }
      }
      const dist = Math.hypot(player.x - creeper.x, player.y - creeper.y, player.z - creeper.z);
      if (dist < 5.5 && mode === 'survival' && !dead) {
        const dmg = Math.max(1.5, 9 * (1 - dist / 5.5));
        damage(dmg);
        verticalVelocity = Math.max(verticalVelocity, 5.2);
        showMessage('Creeper blast!');
      }
    }

    function updateAnimals(dt) {
      animalClock += dt;
      let pathBudget = 3;
      const sunHeight = Math.sin(worldTime * Math.PI * 2);
      const brightDay = sunHeight > 0.25;
      const survivalActive = mode === 'survival' && !dead;

      for (let i = animals.length - 1; i >= 0; i--) {
        const animal = animals[i];
        const simDx = animal.x - player.x, simDz = animal.z - player.z;
        const simDistanceSq = simDx * simDx + simDz * simDz;
        const simFarSq = (CHUNK_SIZE * 8) * (CHUNK_SIZE * 8);
        if (simDistanceSq > simFarSq) continue;
        if (simDistanceSq > (CHUNK_SIZE * 4) * (CHUNK_SIZE * 4)) {
          animal.simulationLodTimer = (animal.simulationLodTimer || 0) - dt;
          if (animal.simulationLodTimer > 0) continue;
          animal.simulationLodTimer = 0.25;
        }

        if (animal.type === 'villager' && animal.tradeCooldown > 0) animal.tradeCooldown = Math.max(0, animal.tradeCooldown - dt);
        animal.timer -= dt;
        animal.hurtTimer = Math.max(0, (animal.hurtTimer || 0) - dt);
        animal.panicTimer = Math.max(0, (animal.panicTimer || 0) - dt);
        animal.attackCooldown = Math.max(0, (animal.attackCooldown || 0) - dt);

        // Apply decaying knockback velocity & water current drift
        if (Math.abs(animal.knockX || 0) > 0.05 || Math.abs(animal.knockZ || 0) > 0.05) {
          const kx = animal.x + animal.knockX * dt;
          const kz = animal.z + animal.knockZ * dt;
          if (animalCanOccupy(kx, kz, animal.y, animal)) {
            animal.x = kx;
            animal.z = kz;
          }
          animal.knockX *= Math.max(0, 1 - dt * 8);
          animal.knockZ *= Math.max(0, 1 - dt * 8);
        }
        const mobFlow = getWaterFlowAt(animal.x, animal.y + 0.15, animal.z);
        if (mobFlow.inWater && (Math.abs(mobFlow.fx) > 0.05 || Math.abs(mobFlow.fz) > 0.05)) {
          const mx = animal.x + mobFlow.fx * 1.45 * dt;
          const mz = animal.z + mobFlow.fz * 1.45 * dt;
          if (animalCanOccupy(mx, animal.z, animal.y, animal)) animal.x = mx;
          if (animalCanOccupy(animal.x, mz, animal.y, animal)) animal.z = mz;
        }

        // Sunlight burn for exposed undead mobs (zombie & skeleton)
        if ((animal.type === 'zombie' || animal.type === 'skeleton') && brightDay) {
          const bx = Math.floor(animal.x), bz = Math.floor(animal.z);
          const surf = heightAt(bx, bz);
          if (animal.y >= surf - 0.5) {
            animal.burnTimer = (animal.burnTimer || 0) + dt;
            if (animal.burnTimer >= 1.2) {
              animal.burnTimer = 0;
              animal.health -= 2;
              animal.hurtTimer = 0.20;
              if (animal.health <= 0) {
                animals.splice(i, 1);
                continue;
              }
            }
          }
        }

        const playerDist = Math.hypot(player.x - animal.x, player.z - animal.z);
        const verticalDiff = Math.abs(player.y - animal.y);

        // Species-specific high-level AI decisions
        let activeSpeed = animal.speed;
        if (animal.panicTimer > 0) {
          activeSpeed *= 1.65;
          if (animal.timer <= 0) chooseAnimalTarget(animal);
        } else if (animal.type === 'villager') {
          let scared = false;
          for (const h of animals) {
            if (HOSTILE_MOBS.has(h.type) && Math.hypot(h.x - animal.x, h.z - animal.z) < 7.5) {
              animal.aiState = 'flee';
              const a = Math.atan2(animal.z - h.z, animal.x - h.x);
              animal.targetX = animal.x + Math.cos(a) * 6;
              animal.targetZ = animal.z + Math.sin(a) * 6;
              activeSpeed = 0.95;
              scared = true;
              break;
            }
          }
          if (!scared) {
            animal.greet = playerDist < 5.2;
            if (animal.greet) {
              animal.aiState = 'idle';
              animal.targetX = animal.x;
              animal.targetZ = animal.z;
              animal.timer = Math.max(animal.timer, 0.45);
              const desiredYaw = Math.atan2(player.x - animal.x, player.z - animal.z);
              const yawDelta = Math.atan2(Math.sin(desiredYaw - animal.yaw), Math.cos(desiredYaw - animal.yaw));
              animal.yaw += clamp(yawDelta, -dt * 4.5, dt * 4.5);
            } else if (animal.timer <= 0) {
              chooseAnimalTarget(animal);
            }
          }
        } else if (animal.type === 'dog') {
          // Friendly hound: protects player from nearby hostiles or greets/follows player
          let foe = null;
          let foeDist = 11;
          for (const other of animals) {
            if (!HOSTILE_MOBS.has(other.type) || other.type === 'creeper') continue;
            const d = Math.hypot(other.x - animal.x, other.z - animal.z);
            if (d < foeDist) { foeDist = d; foe = other; }
          }
          if (foe) {
            animal.aiState = 'attack';
            animal.greet = false;
            animal.targetX = foe.x;
            animal.targetZ = foe.z;
            activeSpeed = 1.65;
            if (foeDist < 1.35 && animal.attackCooldown <= 0) {
              animal.attackCooldown = 1.05;
              foe.health -= 2.5;
              foe.hurtTimer = 0.22;
              playSound('hit', 0, { x: foe.x, y: foe.y + 0.7, z: foe.z });
              playSound('mob', 0, { mob: 'dog', mood: 'attack', x: animal.x, y: animal.y + 0.6, z: animal.z });
              if (foe.health <= 0) {
                const fi = animals.indexOf(foe);
                if (fi >= 0) animals.splice(fi, 1);
              }
            }
          } else if (playerDist < 4.5) {
            animal.greet = true;
            animal.aiState = 'idle';
            animal.targetX = animal.x;
            animal.targetZ = animal.z;
            const desiredYaw = Math.atan2(player.x - animal.x, player.z - animal.z);
            const yawDelta = Math.atan2(Math.sin(desiredYaw - animal.yaw), Math.cos(desiredYaw - animal.yaw));
            animal.yaw += clamp(yawDelta, -dt * 5.0, dt * 5.0);
          } else {
            animal.greet = false;
            if (animal.timer <= 0) chooseAnimalTarget(animal);
          }
        } else if (animal.type === 'fox') {
          // Shy woodland hunter: keeps distance from approaching player, stalks nearby chickens
          if (playerDist < 5.5) {
            const away = Math.atan2(animal.z - player.z, animal.x - player.x);
            animal.aiState = 'flee';
            animal.targetX = animal.x + Math.cos(away) * 6.5;
            animal.targetZ = animal.z + Math.sin(away) * 6.5;
            activeSpeed = 1.72;
          } else {
            let prey = null;
            let preyDist = 9;
            for (const other of animals) {
              if (other.type !== 'chicken') continue;
              const d = Math.hypot(other.x - animal.x, other.z - animal.z);
              if (d < preyDist) { preyDist = d; prey = other; }
            }
            if (prey) {
              animal.aiState = 'stalk';
              animal.targetX = prey.x;
              animal.targetZ = prey.z;
              activeSpeed = 1.45;
              if (preyDist < 1.1 && animal.grounded) {
                animal.vy = 4.2;
                animal.grounded = false;
              }
            } else if (animal.timer <= 0) {
              chooseAnimalTarget(animal);
            }
          }
        } else if (HOSTILE_MOBS.has(animal.type)) {
          // Creeper actively flees from any nearby Cat
          let nearCat = null;
          if (animal.type === 'creeper') {
            for (const other of animals) {
              if (other.type === 'cat' && Math.hypot(other.x - animal.x, other.z - animal.z) < 6.0) {
                nearCat = other;
                break;
              }
            }
          }
          if (nearCat) {
            const away = Math.atan2(animal.z - nearCat.z, animal.x - nearCat.x);
            animal.aiState = 'flee';
            animal.fuseProgress = Math.max(0, animal.fuseProgress - dt * 2.0);
            animal.targetX = animal.x + Math.cos(away) * 7;
            animal.targetZ = animal.z + Math.sin(away) * 7;
            activeSpeed *= 1.35;
          } else if (survivalActive && playerDist < 18 && verticalDiff < 8 &&
              (animal.type !== 'spider' || !brightDay || animal.provoked)) {
            if (animal.type === 'creeper') {
              if (playerDist < 2.95) {
                if ((animal.fuseProgress || 0) <= 0.05) {
                  playSound('creeper_fuse', 0, { x: animal.x, y: animal.y + 0.8, z: animal.z });
                }
                animal.aiState = 'attack';
                animal.targetX = animal.x;
                animal.targetZ = animal.z;
                animal.fuseProgress = Math.min(1, animal.fuseProgress + dt / 1.5);
                if (animal.fuseProgress >= 1) {
                  triggerCreeperExplosion(animal);
                  continue;
                }
              } else {
                animal.fuseProgress = Math.max(0, animal.fuseProgress - dt * 1.4);
                animal.aiState = 'stalk';
                animal.targetX = player.x;
                animal.targetZ = player.z;
              }
            } else if (animal.type === 'skeleton') {
              const desiredYaw = Math.atan2(player.x - animal.x, player.z - animal.z);
              const yawDelta = Math.atan2(Math.sin(desiredYaw - animal.yaw), Math.cos(desiredYaw - animal.yaw));
              animal.yaw += clamp(yawDelta, -dt * 6.0, dt * 6.0);
              if (playerDist > 10.5) {
                animal.aiState = 'attack';
                animal.targetX = player.x;
                animal.targetZ = player.z;
              } else if (playerDist < 5.0) {
                const backAngle = Math.atan2(animal.z - player.z, animal.x - player.x);
                animal.aiState = 'strafe';
                animal.targetX = animal.x + Math.cos(backAngle) * 3.5;
                animal.targetZ = animal.z + Math.sin(backAngle) * 3.5;
              } else {
                // Strafe around target while loosing arrows
                const perp = Math.atan2(player.z - animal.z, player.x - animal.x) + Math.PI * 0.5;
                animal.aiState = 'strafe';
                animal.targetX = animal.x + Math.cos(perp) * 2.5;
                animal.targetZ = animal.z + Math.sin(perp) * 2.5;
              }
              if (playerDist < 14 && animal.attackCooldown <= 0) {
                animal.attackCooldown = 2.1;
                spawnProjectile(animal, player.x, player.y, player.z);
                playSound('bow_release', 0, { charge: 0.75, x: animal.x, y: animal.y + 1.2, z: animal.z });
              }
            } else {
              // Zombie, Spider, Slime close-quarters chase
              animal.aiState = 'attack';
              animal.targetX = player.x;
              animal.targetZ = player.z;
              if (animal.type === 'spider' && playerDist < 4.5 && playerDist > 1.8 && animal.grounded && animal.attackCooldown <= 0) {
                animal.vy = 4.6;
                animal.grounded = false;
                activeSpeed *= 1.45;
              }
              if (animal.type === 'slime') {
                animal.hopTimer -= dt;
                if (animal.hopTimer <= 0 && animal.grounded) {
                  animal.vy = 5.2;
                  animal.grounded = false;
                  animal.hopTimer = 0.95 + Math.random() * 0.35;
                }
                activeSpeed = animal.grounded ? 0.25 : 1.95;
              }
              if (playerDist < 1.45 && Math.abs(player.y - animal.y) < 1.5 && animal.attackCooldown <= 0) {
                animal.attackCooldown = animal.type === 'spider' ? 1.0 : 1.25;
                const dmg = animal.type === 'zombie' ? 3 : animal.type === 'slime' ? 2 : 2.5;
                damage(dmg);
                showMessage('Attacked by ' + animal.type.charAt(0).toUpperCase() + animal.type.slice(1) + '!');
                playSound('mob', 0, { mob: animal.type, mood: 'attack', x: animal.x, y: animal.y + 0.8, z: animal.z });
              }
            }
          } else {
            if (animal.type === 'creeper') animal.fuseProgress = Math.max(0, animal.fuseProgress - dt * 1.5);
            if (animal.timer <= 0) chooseAnimalTarget(animal);
          }
        } else {
          if (animal.timer <= 0) chooseAnimalTarget(animal);
        }

        // Gravity and landing: feet are kept cleanly on solid surfaces
        if (!animal.grounded) {
          animal.vy -= 14.0 * dt;
          animal.y += animal.vy * dt;
          const ground = animalGroundY(animal.x, animal.z, animal.y + 0.7);
          if (animal.y <= ground && animal.vy <= 0) {
            animal.y = ground;
            animal.vy = 0;
            animal.grounded = true;
          }
        } else {
          animal.y = animalGroundY(animal.x, animal.z, animal.y + 0.25);
        }

        // Expressive head glance animation while idle or grazing
        if (animal.aiState === 'idle' || animal.aiState === 'graze') {
          animal.headYaw = Math.sin(animalClock * 1.6 + (animal.homeX || 0)) * 0.22;
        } else {
          animal.headYaw *= Math.max(0, 1 - dt * 6);
        }

        const dx = animal.targetX - animal.x;
        const dz = animal.targetZ - animal.z;
        const distance = Math.hypot(dx, dz);

        if (distance > 0.22) {
          const desiredAngle = Math.atan2(dz, dx);
          animal.pathTimer -= dt;

          if (animal.pathTimer <= 0 && pathBudget > 0) {
            animal.stepChoice = chooseAnimalStep(animal, desiredAngle);
            animal.pathTimer = 0.28 + Math.random() * 0.12;
            pathBudget--;
          }

          const step = animal.stepChoice;

          if (step) {
            if (step.rise > 0.12 && animal.grounded) {
              animal.vy = 5.5;
              animal.grounded = false;
            }

            if (step.rise <= 0.12 || animal.y >= step.y - 0.04) {
              const travel = Math.min(distance, activeSpeed * dt);
              const moveX = Math.cos(step.angle) * travel;
              const moveZ = Math.sin(step.angle) * travel;
              const nx = animal.x + moveX;
              const nz = animal.z + moveZ;

              if (animalCanOccupy(nx, nz, animal.y, animal)) {
                animal.x = nx;
                animal.z = nz;
                // Proper Three.js forward yaw (+Z forward -> atan2(moveX, moveZ)) with smooth turn
                if (animal.type !== 'skeleton' || animal.aiState !== 'strafe') {
                  const targetYaw = Math.atan2(moveX, moveZ);
                  const yawDiff = Math.atan2(Math.sin(targetYaw - animal.yaw), Math.cos(targetYaw - animal.yaw));
                  animal.yaw += clamp(yawDiff, -dt * 8.5, dt * 8.5);
                }
                animal.blockedTime = 0;
                animal.walk += dt * (4.5 + activeSpeed * 4.2);
              } else {
                animal.blockedTime += dt;
                animal.stepChoice = null;
              }
            } else {
              animal.blockedTime += dt;
            }
          } else {
            animal.blockedTime += dt;
          }

          if (animal.blockedTime > 0.55) {
            chooseAnimalTarget(animal, desiredAngle + Math.PI);
            animal.stepChoice = null;
            animal.pathTimer = 0;
            animal.blockedTime = 0;
          }
        } else {
          animal.stepChoice = null;
          animal.walk *= Math.max(0, 1 - dt * 5);
        }
      }
    }

    function setRemotePlayers(list) {
      const incoming = new Set();
      for (const raw of Array.isArray(list) ? list : []) {
        if (!raw || raw.id == null || String(raw.id) === String(options.localPlayerId || '')) continue;
        const id = String(raw.id);
        const x = Number(raw.x), y = Number(raw.y), z = Number(raw.z);
        if (![x,y,z].every(Number.isFinite)) continue;
        incoming.add(id);
        let entry = remotePlayers.get(id);
        if (!entry) {
          entry = { id, name: String(raw.name || 'Player').slice(0,16), x, y, z, tx:x, ty:y, tz:z,
            yaw:Number(raw.yaw)||0, tyaw:Number(raw.yaw)||0, pitch:Number(raw.pitch)||0,
            health:20, hunger:20, dead:false, held:0, tag:null, walk:0, moving:false, lastX:x, lastZ:z, swing:0,
            samples:[{t:performance.now(),x,y,z,yaw:Number(raw.yaw)||0}], velocity:0, verticalVelocity:0, walkPhase:0 };
          entry.tag = document.createElement('div');
          entry.tag.textContent = entry.name;
          entry.tag.style.cssText = 'position:absolute;transform:translate(-50%,-100%);white-space:nowrap;padding:2px 6px;border-radius:5px;background:rgba(8,15,12,.72);border:1px solid rgba(255,255,255,.18);color:#fff;font:600 12px Arial,sans-serif;text-shadow:0 1px 2px #000;';
          nameTagLayer.appendChild(entry.tag);
          remotePlayers.set(id, entry);
        }
        entry.name = String(raw.name || entry.name || 'Player').slice(0,16);
        entry.health = clamp(Number(raw.health ?? entry.health), 0, 20);
        entry.hunger = clamp(Number(raw.hunger ?? entry.hunger), 0, 20);
        entry.dead = !!raw.dead;
        entry.held = clamp(Number(raw.held ?? entry.held), 0, 287);
        entry.offhand = clamp(Number(raw.offhand ?? entry.offhand), 0, 287);
        const skinPalettes = {
          classic: { skin:[0.82,0.62,0.46], shirt:[0.20,0.48,0.72] },
          forest: { skin:[0.69,0.49,0.34], shirt:[0.23,0.43,0.25] },
          ember: { skin:[0.84,0.63,0.49], shirt:[0.68,0.23,0.19] },
          ocean: { skin:[0.75,0.62,0.49], shirt:[0.18,0.39,0.65] },
          violet: { skin:[0.77,0.66,0.82], shirt:[0.42,0.27,0.61] },
          monochrome: { skin:[0.72,0.72,0.72], shirt:[0.31,0.33,0.35] }
        };
        const palette = skinPalettes[String(raw.skin || 'classic')] || skinPalettes.classic;
        entry.skin = palette.skin;
        entry.shirt = palette.shirt;
        entry.team = Number.isFinite(Number(raw.team)) ? Number(raw.team) : -1;
        entry.tag.textContent = entry.dead ? entry.name + ' · OUT' : entry.name + ' · ♥ ' + Math.ceil(entry.health);
        entry.tx = x; entry.ty = y; entry.tz = z;
        entry.tyaw = Number(raw.yaw) || 0;
        entry.pitch = Number(raw.pitch) || 0;
        const stamp = performance.now();
        const samples = entry.samples || (entry.samples = []);
        const previous = samples[samples.length - 1];
        if (!previous || stamp - previous.t > 35) {
          samples.push({t:stamp,x,y,z,yaw:entry.tyaw});
          while (samples.length > 5 || (samples.length > 2 && stamp - samples[0].t > 700)) samples.shift();
        }
      }
      for (const [id, entry] of remotePlayers) {
        if (!incoming.has(id)) {
          if (entry.tag && entry.tag.parentNode) entry.tag.parentNode.removeChild(entry.tag);
          remotePlayers.delete(id);
        }
      }
    }

    function removeRemotePlayer(id) {
      const entry = remotePlayers.get(String(id));
      if (entry && entry.tag && entry.tag.parentNode) entry.tag.parentNode.removeChild(entry.tag);
      remotePlayers.delete(String(id));
    }

    function itemTileUV(id) {
      const tile=Math.max(0,Math.min(286,Number(id)-1)),col=tile%8,row=Math.floor(tile/8);
      return {u0:(col*32+8.5)/256,u1:(col*32+23.5)/256,
        v0:1-(row*32+23.5)/1152,v1:1-(row*32+8.5)/1152};
    }
    function appendDropBlockBox(pos,id,outP,outC,outUV) {
      const [cx,cy,cz,sx,sy,sz,angle]=pos,hx=sx*.5,hy=sy*.5,hz=sz*.5,tile=itemTileUV(id);
      const faces=[
        [[hx,-hy,-hz],[hx,hy,-hz],[hx,hy,hz],[hx,-hy,hz],.84],
        [[-hx,-hy,hz],[-hx,hy,hz],[-hx,hy,-hz],[-hx,-hy,-hz],.74],
        [[-hx,hy,hz],[hx,hy,hz],[hx,hy,-hz],[-hx,hy,-hz],1],
        [[-hx,-hy,-hz],[hx,-hy,-hz],[hx,-hy,hz],[-hx,-hy,hz],.56],
        [[hx,-hy,hz],[hx,hy,hz],[-hx,hy,hz],[-hx,-hy,hz],.90],
        [[-hx,-hy,-hz],[-hx,hy,-hz],[hx,hy,-hz],[hx,-hy,-hz],.78]
      ];
      const uv=[[tile.u0,tile.v0],[tile.u0,tile.v1],[tile.u1,tile.v1],[tile.u1,tile.v0]],tri=[0,1,2,0,2,3],ca=Math.cos(angle),sa=Math.sin(angle);
      for(const face of faces)for(const vi of tri){const v=face[vi],t=uv[vi];outP.push(cx+v[0]*ca+v[2]*sa,cy+v[1],cz-v[0]*sa+v[2]*ca);outC.push(face[4],face[4],face[4]);outUV.push(t[0],t[1]);}
    }
    function appendDropSprite(x,y,z,id,angle,outP,outC,outUV) {
      const tile=itemTileUV(id),w=.17,h=.28,uv=[[tile.u0,tile.v0],[tile.u0,tile.v1],[tile.u1,tile.v1],[tile.u1,tile.v0]],tri=[0,1,2,0,2,3];
      for(const a of [angle,angle+Math.PI*.5]){
        const dx=Math.cos(a)*w,dz=Math.sin(a)*w,v=[[x-dx,y+.015,z-dz],[x-dx,y+h,z-dz],[x+dx,y+h,z+dz],[x+dx,y+.015,z+dz]];
        for(const i of tri){outP.push(...v[i]);outC.push(.96,.96,.96);outUV.push(...uv[i]);}
      }
    }

    function appendRemoteBox(pos, color, outP, outC, outUV) {
      const [cx,cy,cz,sx,sy,sz,angle] = pos;
      const hx=sx*.5, hy=sy*.5, hz=sz*.5;
      const faces = [
        [[hx,-hy,-hz],[hx,hy,-hz],[hx,hy,hz],[hx,-hy,hz],.82],
        [[-hx,-hy,hz],[-hx,hy,hz],[-hx,hy,-hz],[-hx,-hy,-hz],.72],
        [[-hx,hy,hz],[hx,hy,hz],[hx,hy,-hz],[-hx,hy,-hz],1],
        [[-hx,-hy,-hz],[hx,-hy,-hz],[hx,-hy,hz],[-hx,-hy,hz],.52],
        [[hx,-hy,hz],[hx,hy,hz],[-hx,hy,hz],[-hx,-hy,hz],.88],
        [[-hx,-hy,-hz],[-hx,hy,-hz],[hx,hy,-hz],[hx,-hy,-hz],.76]
      ];
      const ca=Math.cos(angle), sa=Math.sin(angle);
      for (const face of faces) {
        const shade=face[4];
        const verts=[face[0],face[1],face[2],face[0],face[2],face[3]];
        for (const v of verts) {
          const wx=cx + v[0]*ca + v[2]*sa;
          const wz=cz - v[0]*sa + v[2]*ca;
          outP.push(wx,cy+v[1],wz);
          outC.push(color[0]*shade,color[1]*shade,color[2]*shade);
          outUV.push(.5,.5);
        }
      }
    }

    function getNearbyLocalLights() {
      const moved = !Number.isFinite(lastLightScanX) ||
        (player.x - lastLightScanX) * (player.x - lastLightScanX) +
        (player.z - lastLightScanZ) * (player.z - lastLightScanZ) >= 4;
      // Light source discovery is throttled to every six frames unless the
      // player moves or a block edit changes the local light index.
      if (!localLightCacheDirty && !moved && frameCounter - localLightCacheFrame < 6) {
        return localLightCache;
      }
      lastLightScanX = player.x;
      lastLightScanZ = player.z;
      localLightCacheFrame = frameCounter;
      localLightCacheDirty = false;
      const pcx = floorDiv(Math.floor(player.x), CHUNK_SIZE);
      const pcz = floorDiv(Math.floor(player.z), CHUNK_SIZE);
      const nearby = [];
      // A 5x5 chunk window is enough for all configured light radii. Only
      // indexed light blocks are visited; no full-world voxel scan is performed.
      for (let cz = pcz - 2; cz <= pcz + 2; cz++) {
        for (let cx = pcx - 2; cx <= pcx + 2; cx++) {
          const bucket = lightSourcesByChunk.get(key2(cx, cz));
          if (!bucket) continue;
          for (const source of bucket.values()) {
            let color = 0xffb45c;
            let intensity = 34;
            let range = 11;
            let xOffset = 0.5;
            let yOffset = 0.84;
            let zOffset = 0.5;
            if (source.id === 12) {
              const solid = blockId => !!(BLOCKS[blockId] && BLOCKS[blockId].solid);
              if (!solid(getLoadedBlock(source.x, source.y - 1, source.z))) {
                if (solid(getLoadedBlock(source.x + 1, source.y, source.z))) { xOffset = 0.60; yOffset = 0.84; }
                else if (solid(getLoadedBlock(source.x - 1, source.y, source.z))) { xOffset = 0.40; yOffset = 0.84; }
                else if (solid(getLoadedBlock(source.x, source.y, source.z + 1))) { zOffset = 0.60; yOffset = 0.84; }
                else if (solid(getLoadedBlock(source.x, source.y, source.z - 1))) { zOffset = 0.40; yOffset = 0.84; }
              }
            } else if (source.id === 102) {
              color = 0xffc16c; intensity = 42; range = 14; yOffset = 0.62;
            } else if (source.id === 114) {
              color = 0xffad52; intensity = 46; range = 15; yOffset = 0.50;
            } else if (source.id === 93) {
              color = 0xb9eaff; intensity = 38; range = 14; yOffset = 0.50;
            } else if (source.id === 124) {
              color = 0xffbd55; intensity = 22; range = 9; yOffset = 0.55;
            } else if (source.id === 144) {
              color = 0xff5a12; intensity = 32; range = 10; yOffset = 0.42;
            } else if (source.id === 151) {
              color = 0xb47aff; intensity = 18; range = 8; yOffset = 0.50;
            } else if (source.id === 154) {
              color = 0xff8b36; intensity = 46; range = 15; yOffset = 0.58;
            } else if (source.id === 159) {
              color = 0xd69cff; intensity = 42; range = 14; yOffset = 0.50;
            }
            const x = source.x + xOffset;
            const y = source.y + yOffset;
            const z = source.z + zOffset;
            const dx = x - player.x;
            const dy = y - (player.y + 1.0);
            const dz = z - player.z;
            const distanceSq = dx * dx + dy * dy + dz * dz;
            if (distanceSq <= (range + 2) * (range + 2)) {
              nearby.push({ x, y, z, color, intensity, range, id: source.id, distanceSq });
            }
          }
        }
      }
      nearby.sort((a, b) => a.distanceSq - b.distanceSq);
      localLightCache = nearby.slice(0, MAX_LOCAL_LIGHTS)
        .map(({ distanceSq, ...light }) => light);
      return localLightCache;
    }

    function renderWorldLightDecorations(localLights) {
      const positions = [], colors = [], uvs = [];
      const t = frameCounter * 0.0167;
      for (const light of localLights) {
        const x = light.x;
        const y = light.y;
        const z = light.z;
        if (light.id === 12) {
          if (light.held) continue;
          // Multi-layered swaying torch flame + rising glowing sparks.
          const phase = x * 2.7 + z * 3.9;
          const swayX = Math.sin(t * 7.2 + phase) * 0.014;
          const swayZ = Math.cos(t * 6.4 + phase * 1.3) * 0.014;
          const pulse = 0.92 + Math.sin(t * 11.5 + phase) * 0.10;
          appendRemoteBox([x + swayX * 0.4, y + 0.02, z + swayZ * 0.4, 0.115 * pulse, 0.145 * pulse, 0.115 * pulse, t * 0.8 + phase],
            [1.0, 0.38, 0.06], positions, colors, uvs);
          appendRemoteBox([x + swayX * 0.8, y + 0.055, z + swayZ * 0.8, 0.072 * pulse, 0.125 * pulse, 0.072 * pulse, -t * 0.6 + phase],
            [1.0, 0.68, 0.14], positions, colors, uvs);
          appendRemoteBox([x + swayX, y + 0.065, z + swayZ, 0.042, 0.088 * pulse, 0.042, 0],
            [1.0, 0.94, 0.56], positions, colors, uvs);
          for (let s = 0; s < 2; s++) {
            const life = (t * 0.95 + phase * 0.25 + s * 0.5) % 1;
            const sparkX = x + Math.sin(life * 6.2 + phase + s * 3) * 0.048;
            const sparkZ = z + Math.cos(life * 5.4 + phase - s * 2) * 0.048;
            const sparkY = y + 0.11 + life * 0.28;
            const sz = 0.024 * (1 - life * 0.55);
            appendRemoteBox([sparkX, sparkY, sparkZ, sz, sz, sz, life * 3],
              s === 0 ? [1.0, 0.72, 0.22] : [1.0, 0.42, 0.08], positions, colors, uvs);
          }
        } else if (light.id === 154) {
          // Animated roaring campfire flame tongues & rising hearth sparks
          const phase = x * 1.9 + z * 2.7;
          const swayX = Math.sin(t * 6.4 + phase) * 0.032;
          const swayZ = Math.cos(t * 5.8 + phase) * 0.032;
          const pulse = 0.90 + Math.sin(t * 10.2 + phase) * 0.14;
          appendRemoteBox([x + swayX * 0.5, y - 0.06, z + swayZ * 0.5, 0.24 * pulse, 0.34 * pulse, 0.24 * pulse, t * 1.1 + phase],
            [1.0, 0.34, 0.05], positions, colors, uvs);
          appendRemoteBox([x + swayX * 0.9, y + 0.02, z + swayZ * 0.9, 0.15 * pulse, 0.28 * pulse, 0.15 * pulse, -t * 0.9 + phase],
            [1.0, 0.72, 0.16], positions, colors, uvs);
          appendRemoteBox([x + swayX, y + 0.06, z + swayZ, 0.08, 0.18 * pulse, 0.08, 0],
            [1.0, 0.94, 0.58], positions, colors, uvs);
          for (let s = 0; s < 3; s++) {
            const life = (t * 0.75 + phase * 0.2 + s * 0.33) % 1;
            const sx = x + Math.sin(life * 5.5 + phase + s * 2.1) * 0.12;
            const sz = z + Math.cos(life * 4.8 + phase - s * 1.7) * 0.12;
            const sy = y + 0.14 + life * 0.65;
            const szBox = 0.03 * (1 - life * 0.6);
            appendRemoteBox([sx, sy, sz, szBox, szBox, szBox, life * 4],
              s === 0 ? [1.0, 0.78, 0.25] : [1.0, 0.44, 0.09], positions, colors, uvs);
          }
        } else if (light.id === 144) {
          // Small hot flicker over each nearby lava source; actual light falloff
          // is supplied by the capped point-light pool in the WebGPU renderer.
          const flicker = 0.92 + Math.sin(frameCounter * 0.31 + x * 1.7 + z * 2.1) * 0.08;
          appendRemoteBox([x, y + 0.44, z, 0.12 * flicker, 0.035, 0.12 * flicker, 0],
            [1.0, 0.31, 0.035], positions, colors, uvs);
          appendRemoteBox([x + 0.04, y + 0.47, z - 0.02, 0.045, 0.025, 0.045, 0],
            [1.0, 0.83, 0.22], positions, colors, uvs);
        } else if (light.id === 102) {
          // Lantern cage and the warm glass core; the point light illuminates nearby blocks.
          const iron = [0.20, 0.24, 0.28];
          appendRemoteBox([x, y + 0.12, z, 0.38, 0.045, 0.38, 0], iron, positions, colors, uvs);
          appendRemoteBox([x, y - 0.28, z, 0.38, 0.045, 0.38, 0], iron, positions, colors, uvs);
          for (const ox of [-0.16, 0.16]) for (const oz of [-0.16, 0.16]) {
            appendRemoteBox([x + ox, y - 0.08, z + oz, 0.035, 0.36, 0.035, 0], iron, positions, colors, uvs);
          }
          appendRemoteBox([x, y - 0.08, z, 0.20, 0.28, 0.20, 0],
            [1.0, 0.62, 0.24], positions, colors, uvs);
        }
      }
      threeRenderer.setGeometryLayer('worldLights', positions, colors, uvs);
    }

    function appendHeldTool(entry, outP, outC, outUV, overrideId = null, side = 0) {
      const id = overrideId == null ? (Number(entry.held) || 0) : (Number(overrideId) || 0);
      if (!id) return;
      const a = entry.yaw;
      const handX = entry.x + .43*Math.cos(a) + .08 + side * .34;
      const handY = entry.y + .91;
      const handZ = entry.z - .43*Math.sin(a);
      const wood = [0.48,0.29,0.13];
      const requestedMaterial = String(entry.material || '').toLowerCase();
      const materialPalette = {
        wood:[0.62,0.40,0.21], stone:[0.55,0.57,0.59], iron:[0.80,0.83,0.87],
        gold:[1.00,0.73,0.16], diamond:[0.20,0.88,0.83]
      };
      const materialName = requestedMaterial || (id===19||id===25||id===58||id===61 ? 'wood' :
        id===20||id===26||id===59||id===62 ? 'stone' :
        id===21||id===27||id===60||id===63 ? 'iron' : 'wood');
      const metal = materialPalette[materialName] || materialPalette.iron;
      const sword = id>=25 && id<=27;
      const pick = id>=19 && id<=21;
      const axe = id>=58 && id<=60;
      const shovel = id>=61 && id<=63;
      const toolAngle = a + .58;
      // Handle / grip: visible as a narrow wooden shaft.
      appendRemoteBox([handX,handY+.02,handZ,.075,.62,.075,toolAngle],wood,outP,outC,outUV);
      if (sword) {
        appendRemoteBox([handX,handY+.43,handZ,.105,.48,.10,toolAngle],metal,outP,outC,outUV);
        appendRemoteBox([handX,handY+.17,handZ,.30,.075,.12,toolAngle],wood,outP,outC,outUV);
      } else if (pick) {
        appendRemoteBox([handX,handY+.34,handZ,.48,.11,.12,toolAngle],metal,outP,outC,outUV);
        appendRemoteBox([handX-.19*Math.cos(toolAngle),handY+.28,handZ+.19*Math.sin(toolAngle),.10,.18,.12,toolAngle],metal,outP,outC,outUV);
        appendRemoteBox([handX+.19*Math.cos(toolAngle),handY+.28,handZ-.19*Math.sin(toolAngle),.10,.18,.12,toolAngle],metal,outP,outC,outUV);
      } else if (axe) {
        appendRemoteBox([handX+.10*Math.cos(toolAngle),handY+.32,handZ-.10*Math.sin(toolAngle),.28,.25,.13,toolAngle],metal,outP,outC,outUV);
      } else if (shovel) {
        appendRemoteBox([handX,handY+.38,handZ,.20,.25,.13,toolAngle],metal,outP,outC,outUV);
      } else if (BLOCKS[id]) {
        appendRemoteBox([handX,handY+.18,handZ,.22,.22,.22,toolAngle],BLOCKS[id].color||[.7,.7,.7],outP,outC,outUV);
      }
    }

    function renderRemotePlayers() {
      if (!remotePlayers.size && !itemDrops.length) {
        nameTagLayer.style.display='none';
        if (threeRenderer) {
          threeRenderer.setGeometryLayer('remotePlayers', [], [], []);
          threeRenderer.setPlayerActorLayer('remote', []);
          threeRenderer.setItemDropLayer([], [], []);
        }
        return;
      }
      nameTagLayer.style.display=remotePlayers.size ? 'block' : 'none';
      const positions=[],colors=[],uvs=[],actors=[],itemPositions=[],itemColors=[],itemUVs=[];
      for(const d of itemDrops){
        const bob=Math.sin(performance.now()*.006+d.age*3)*.045,definition=BLOCKS[d.id],angle=d.age*1.3;
        if(definition&&definition.solid)appendDropBlockBox([d.x,d.y+bob,d.z,.24,.24,.24,angle],d.id,itemPositions,itemColors,itemUVs);
        else appendDropSprite(d.x,d.y+bob-.10,d.z,d.id,angle,itemPositions,itemColors,itemUVs);
      }
      const now = performance.now() * .001;
      for (const [playerKey,entry] of remotePlayers.entries()) {
        const skin = entry.skin || [.82,.62,.46];
        const shirt = entry.shirt || [.20,.48,.72];
        const x=entry.x, y=entry.y, z=entry.z, a=entry.yaw;
        const rawSpeed = Math.max(0, Number(entry.velocity) || 0);
        const animDt = entry.lastAnimTime ? Math.max(0, Math.min(.05, now-entry.lastAnimTime)) : 0;
        entry.lastAnimTime=now;
        const speedBlend = 1 - Math.exp(-animDt * 8);
        entry.animSpeed = Number.isFinite(entry.animSpeed)
          ? entry.animSpeed + (rawSpeed - entry.animSpeed) * speedBlend
          : rawSpeed;
        const movingTarget = entry.animSpeed > .07 ? 1 : 0;
        entry.walkBlend = (entry.walkBlend || 0) + (movingTarget - (entry.walkBlend || 0)) * (1 - Math.exp(-animDt * 12));
        entry.walkPhase=(entry.walkPhase||0)+Math.min(7,entry.animSpeed)*animDt*1.7;
        const stride=Math.sin(entry.walkPhase)*.16*entry.walkBlend;
        const armSwing=Math.sin(entry.walkPhase+Math.PI)*.10*entry.walkBlend;
        const bob=Math.abs(Math.sin(entry.walkPhase))*.012*entry.walkBlend;
        const skinKey = String(entry.skinName || 'classic');
        actors.push({
          id:playerKey,x,y,z,yaw:a,skin:skinKey,skinColor:skin,stride,armSwing,bob,
          shirtColor:entry.shirtColor||shirt,pantsColor:entry.pantsColor||null,
          held:Number(entry.held)||0,offhand:Number(entry.offhand)||0,
          mainMaterial:String(entry.material||''),offhandMaterial:String(entry.offhandMaterial||''),
          mainIsBlock:!!(BLOCKS[Number(entry.held)]&&BLOCKS[Number(entry.held)].solid),
          offhandIsBlock:!!(BLOCKS[Number(entry.offhand)]&&BLOCKS[Number(entry.offhand)].solid)
        });
        const clipX=currentMVP[0]*x+currentMVP[4]*(y+2.05)+currentMVP[8]*z+currentMVP[12];
        const clipY=currentMVP[1]*x+currentMVP[5]*(y+2.05)+currentMVP[9]*z+currentMVP[13];
        const clipW=currentMVP[3]*x+currentMVP[7]*(y+2.05)+currentMVP[11]*z+currentMVP[15];
        if (clipW>.08) {
          const sx=(clipX/clipW*.5+.5)*(canvas.clientWidth||canvas.width);
          const sy=(.5-clipY/clipW*.5)*(canvas.clientHeight||canvas.height);
          entry.tag.style.display=(sx>=-80&&sx<=(canvas.clientWidth||canvas.width)+80&&sy>=-40&&sy<=(canvas.clientHeight||canvas.height)+20)?'block':'none';
          entry.tag.style.left=sx+'px'; entry.tag.style.top=sy+'px';
        } else entry.tag.style.display='none';
      }
      if (threeRenderer) {
        threeRenderer.setGeometryLayer('remotePlayers',positions,colors,uvs);
        threeRenderer.setPlayerActorLayer('remote',actors);
        threeRenderer.setItemDropLayer(itemPositions,itemColors,itemUVs);
      }
    }
    let localAvatarLastPosition = null;
    let localAvatarWalkPhase = 0;
    let localAvatarLastFrameTime = 0;
    let localAvatarSpeed = 0;
    let localAvatarMovementBlend = 0;
    let localAvatarSprintBlend = 0;
    let localAvatarCrouchBlend = 0;
    let localAvatarPose = { walkBlend:0, walkPhase:0, sprint:0, crouch:0, jump:0, attack:0, stride:0, armSwing:0, bob:0, bodyLean:0, actionSwing:0 };
    function renderLocalAvatar() {
      // Travel distance controls cadence; pose channels are shared with the
      // first-person arms so both camera modes use the same movement feel.
      const currentPosition = { x: player.x, z: player.z };
      const now = performance.now();
      const animDt = localAvatarLastFrameTime
        ? clamp((now - localAvatarLastFrameTime) * 0.001, 0, 0.12)
        : 0;
      localAvatarLastFrameTime = now;
      let movedDistance = 0;
      if (localAvatarLastPosition) {
        movedDistance = Math.hypot(
          currentPosition.x - localAvatarLastPosition.x,
          currentPosition.z - localAvatarLastPosition.z
        );
      }
      localAvatarLastPosition = currentPosition;
      const plausibleTravel = movedDistance <= Math.max(0.85, animDt * 10);
      const measuredSpeed = plausibleTravel && animDt > 0.001
        ? clamp(movedDistance / animDt, 0, 9.5)
        : 0;
      localAvatarSpeed += (measuredSpeed - localAvatarSpeed) * (1 - Math.exp(-animDt * 9));
      localAvatarWalkPhase += localAvatarSpeed * animDt * 1.45;
      const movingTarget = localAvatarSpeed > 0.16 ? 1 : 0;
      localAvatarMovementBlend += (movingTarget - localAvatarMovementBlend) * (1 - Math.exp(-animDt * 11));
      const sprintTarget = isSprinting() && !keys.has('shift') && localAvatarMovementBlend > 0.04 ? 1 : 0;
      localAvatarSprintBlend += (sprintTarget - localAvatarSprintBlend) * (1 - Math.exp(-animDt * 9));
      const crouchTarget = keys.has('shift') && !(fly && mode === 'creative') ? 1 : 0;
      localAvatarCrouchBlend += (crouchTarget - localAvatarCrouchBlend) * (1 - Math.exp(-animDt * 12));
      const jump = fly && mode === 'creative'
        ? Math.max(-1, Math.min(1, ((keys.has(' ') ? 1 : 0) - (keys.has('shift') ? 1 : 0)) * 0.45))
        : Math.max(-1, Math.min(1, verticalVelocity / 7.1));
      const stride = Math.sin(localAvatarWalkPhase) * (.29 + .05 * localAvatarSprintBlend) * localAvatarMovementBlend;
      const armSwing = Math.sin(localAvatarWalkPhase + Math.PI) * (.23 + .05 * localAvatarSprintBlend) * localAvatarMovementBlend;
      const bob = Math.abs(Math.sin(localAvatarWalkPhase * 2)) * (.012 + .004 * localAvatarSprintBlend) * localAvatarMovementBlend + Math.max(0, jump) * .014;
      const attackAge = playerAttackStartedAt ? (now - playerAttackStartedAt) / 340 : 1;
      const attackProgress = playerAttackStartedAt && attackAge >= 0 && attackAge < 1 ? attackAge : 0;
      if (playerAttackStartedAt && attackAge >= 1) playerAttackStartedAt = 0;
      const attackPulse = Math.sin(attackProgress * Math.PI);
      const actionSwing = breakHeld ? (-.20 + Math.sin(now * .014) * .12) : eatState ? -.14 : attackPulse * .72;
      const bodyLean = .018 * localAvatarMovementBlend + .045 * localAvatarSprintBlend + Math.max(0, jump) * .025;
      localAvatarPose = {
        walkBlend:localAvatarMovementBlend, walkPhase:localAvatarWalkPhase,
        sprint:localAvatarSprintBlend, crouch:localAvatarCrouchBlend, jump,
        attack:attackProgress, stride, armSwing, bob, bodyLean, actionSwing
      };
      if (!threeRenderer || cameraViewMode === 0) {
        if (threeRenderer) threeRenderer.setPlayerActorLayer('local', []);
        return;
      }
      const mainHeldId = inventory[selectedSlot] && inventory[selectedSlot].count > 0
        ? Number(inventory[selectedSlot].id) || 0 : 0;
      const offHeldId = Number(offhandSlot.id) || 0;
      threeRenderer.setPlayerActorLayer('local', [{
        id:'local', x:player.x, y:player.y, z:player.z, yaw, pitch,
        skin:String(options.playerSkin || 'classic'), stride, armSwing, bob,
        bodyLean, jump, crouch:localAvatarCrouchBlend, actionSwing,
        gliding: !!glidingActive, swimming: playerIsInWater(),
        shielding: !!shieldGuarding, bowCharge: bowDrawn ? clamp(bowDrawTime / 1.0, 0.05, 1) : 0,
        hasGlider: inventory.some(s => s && s.id === 160 && s.count > 0) || mode === 'creative',
        held:mainHeldId,offhand:offHeldId,
        mainMaterial:BLOCKS[mainHeldId]&&BLOCKS[mainHeldId].material||'',
        offhandMaterial:BLOCKS[offHeldId]&&BLOCKS[offHeldId].material||'',
        mainIsBlock:!!(BLOCKS[mainHeldId]&&BLOCKS[mainHeldId].solid),
        offhandIsBlock:!!(BLOCKS[offHeldId]&&BLOCKS[offHeldId].solid)
      }]);
    }
    function renderLocalHeldItem() {
      // The WebGPU view model renders both hands and held items as 3D meshes.
    }

    function updateRemotePlayers(dt) {
      // Render remote clients slightly behind real time and interpolate between
      // timestamped network snapshots. This avoids the visible 8-10 Hz stepping.
      const now = performance.now();
      const renderAt = now - 135;
      for (const entry of remotePlayers.values()) {
        const samples = entry.samples || [];
        if (samples.length >= 2) {
          let a = samples[0], b = samples[1];
          for (let i = 0; i < samples.length - 1; i++) {
            if (samples[i].t <= renderAt && samples[i + 1].t >= renderAt) { a = samples[i]; b = samples[i + 1]; break; }
            if (samples[i + 1].t < renderAt) { a = samples[i + 1]; b = samples[Math.min(i + 2, samples.length - 1)]; }
          }
          const span = Math.max(1, b.t - a.t);
          const f = Math.max(0, Math.min(1, (renderAt - a.t) / span));
          const nx = a.x + (b.x - a.x) * f;
          const ny = a.y + (b.y - a.y) * f;
          const nz = a.z + (b.z - a.z) * f;
          const deltaYaw = ((b.yaw - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          const targetYaw = a.yaw + deltaYaw * f;
          const distance = Math.hypot(b.x - a.x, b.z - a.z);
          const sampleSpeed = distance / (span / 1000);
          const verticalSpeed = (b.y - a.y) / (span / 1000);
          entry.velocity = (entry.velocity || 0) * 0.72 + Math.min(7, sampleSpeed) * 0.28;
          entry.verticalVelocity = (Number(entry.verticalVelocity) || 0) * 0.62 + Math.max(-28, Math.min(8, verticalSpeed)) * 0.38;
          entry.x = nx; entry.y = ny; entry.z = nz; entry.yaw = targetYaw;
        } else {
          const blend = 1 - Math.exp(-Math.min(.1, dt) * 10);
          entry.verticalVelocity *= 0.82;
          entry.x += (entry.tx - entry.x) * blend;
          entry.y += (entry.ty - entry.y) * blend;
          entry.z += (entry.tz - entry.z) * blend;
          let delta = ((entry.tyaw - entry.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          entry.yaw += delta * blend;
          entry.velocity *= 0.85;
        }
        while (samples.length > 2 && samples[1].t < renderAt - 250) samples.shift();
      }
    }

    function applyRemoteBlock(x,y,z,id) {
      applyingRemoteBlock=true;
      try { return setBlock(x,y,z,id,true); }
      finally { applyingRemoteBlock=false; }
    }

    function renderAnimals() {
      if (!threeRenderer || !threeRenderer.setAnimalModels) return;
      threeRenderer.setAnimalModels(animals.map((animal,index)=>({
        uid: animal.id || animal.uid || (animal.type + '-' + index),
        type: animal.modEntity ? 'mod_entity' : animal.type,
        variant: animal.variant || '',
        model: animal.model || '', color: animal.color || null, scale: animal.scale || 1,
        profession: animal.profession || 'farmer', greet: !!animal.greet, animTime: animalClock,
        hurt: (animal.hurtTimer || 0) > 0,
        fuse: animal.fuseProgress || 0,
        grazing: animal.aiState === 'graze',
        headYaw: animal.headYaw || 0,
        headPitch: animal.headPitch || 0,
        grounded: !!animal.grounded,
        x: animal.x, y: animal.y, z: animal.z, yaw: animal.yaw || 0, walk: animal.walk || 0
      })));
    }

    const CRACK_PATHS = [
      [[0.50,0.50],[0.36,0.38],[0.43,0.22],[0.28,0.08]],
      [[0.50,0.50],[0.65,0.39],[0.58,0.25],[0.76,0.12]],
      [[0.50,0.50],[0.43,0.66],[0.27,0.73],[0.18,0.93]],
      [[0.50,0.50],[0.62,0.62],[0.73,0.70],[0.86,0.88]],
      [[0.36,0.38],[0.22,0.34],[0.10,0.42]],
      [[0.65,0.39],[0.80,0.42],[0.92,0.35]],
      [[0.43,0.66],[0.40,0.83],[0.48,0.96]],
      [[0.62,0.62],[0.64,0.82],[0.57,0.94]]
    ];

    function renderBreakingCracks() {
      if (!breakTarget || !breakHeld || breakProgress <= 0) {
        if (threeRenderer) threeRenderer.setLineLayer('breakingCracks', []);
        return;
      }
      const hit = breakTarget;
      const normal = [hit.nx, hit.ny, hit.nz];
      const paths = CRACK_PATHS;
      const visiblePaths = Math.max(1, Math.ceil((breakProgress / currentBreakDuration) * paths.length));
      const positions = [];
      for (let p = 0; p < visiblePaths; p++) {
        const path = paths[p];
        for (let i = 0; i < path.length - 1; i++) {
          for (let j = 0; j < 2; j++) {
            const point = path[i + j];
            let x, y, z;
            if (normal[0] !== 0) {
              x = hit.x + (normal[0] > 0 ? 1.003 : -0.003);
              y = hit.y + point[1]; z = hit.z + point[0];
            } else if (normal[1] !== 0) {
              x = hit.x + point[0];
              y = hit.y + (normal[1] > 0 ? 1.003 : -0.003); z = hit.z + point[1];
            } else {
              x = hit.x + point[0]; y = hit.y + point[1];
              z = hit.z + (normal[2] > 0 ? 1.003 : -0.003);
            }
            positions.push(x, y, z);
          }
        }
      }
      if (threeRenderer) threeRenderer.setLineLayer('breakingCracks', positions);
    }

    function respawn() {
      health = 20;
      hunger = 20;
      dead = false;
      player.x = 0.5;
      player.z = 0.5;
      player.y = voidWorld ? 20 : heightAt(0, 0) + 2;
      verticalVelocity = 0;
      liftPlayerOutOfBlocks();
      showMessage('You respawned');
      updateUI();
    }

    function damage(amount, source) {
      if (mode === 'creative' || dead) return;
      if (shieldGuarding && source) {
        const dir = getDirection();
        const toSourceX = (source.x !== undefined ? source.x : player.x) - player.x;
        const toSourceZ = (source.z !== undefined ? source.z : player.z) - player.z;
        const len = Math.hypot(toSourceX, toSourceZ) || 1;
        const dot = (dir[0] * (toSourceX / len)) + (dir[2] * (toSourceZ / len));
        if (dot > -0.2) {
          amount *= 0.15;
          spawnSparkParticles(player.x + dir[0] * 0.7, player.y + 1.2, player.z + dir[2] * 0.7, 10);
          playSound('shield_block', 35);
          showMessage('Shield blocked attack!');
          if (source.x !== undefined && source.z !== undefined) {
            source.x -= dir[0] * 0.7;
            source.z -= dir[2] * 0.7;
          }
        }
      }
      const mitigation = Math.min(0.56, armorPoints() * 0.08);
      const reduced = Math.max(0.1, amount * (1 - mitigation));
      health = Math.max(0, health - reduced);
      playSound('hurt', 0);
      if (health <= 0) {
        dead = true;
        showMessage('You fainted — press R to respawn');
      }
      updateUI();
    }

    function updateSurvival(dt) {
      if (mode !== 'survival' || dead) return;
      lastHungerTick += dt;
      if (lastHungerTick > 12) {
        lastHungerTick = 0;
        hunger = Math.max(0, hunger - 1);
        if (hunger === 0) damage(1);
        else if (hunger > 16 && health < 20) health = Math.min(20, health + 1);
        updateUI();
      }

      // Oxygen breath & drowning mechanics
      const eyeBlock = getLoadedBlock(Math.floor(player.x), Math.floor(player.y + 1.62), Math.floor(player.z));
      const submerged = isWaterBlock(eyeBlock);
      if (submerged) {
        air = Math.max(0, air - dt * 0.75);
        if (air <= 0) {
          drownTimer += dt;
          if (drownTimer >= 1.2) {
            drownTimer = 0;
            damage(2);
            showMessage('Drowning!');
            playSound('swim', 64);
          }
        } else {
          drownTimer = 0;
        }
      } else {
        air = Math.min(10, air + dt * 3.5);
        drownTimer = 0;
      }
    }

    function updateWeather(dt) {
      weatherState.timer -= dt;
      if (weatherState.timer <= 0) {
        const types = ['clear', 'clear', 'rain', 'storm', 'clear'];
        const currentBiome = biomeAtPlayer(player.x, player.y, player.z);
        const isCold = currentBiome === 'snowy' || currentBiome === 'taiga' || currentBiome === 'grove';
        const next = types[Math.floor(Math.random() * types.length)];
        weatherState.type = (next === 'rain' && isCold) ? 'snow' : next;
        weatherState.targetIntensity = (weatherState.type === 'clear') ? 0.0 : 1.0;
        weatherState.timer = 150 + Math.random() * 200;
        if (weatherState.type !== 'clear') {
          showMessage('Weather: ' + weatherState.type.toUpperCase());
        }
      }
      weatherState.intensity += (weatherState.targetIntensity - weatherState.intensity) * Math.min(1, dt * 0.25);
      if (weatherState.type === 'storm') {
        weatherState.lightningTimer -= dt;
        if (weatherState.lightningTimer <= 0) {
          weatherState.lightningTimer = 9 + Math.random() * 15;
          weatherState.lightningFlash = 0.22;
          playSound('thunder', 0);
        }
      }
      if (weatherState.lightningFlash > 0) {
        weatherState.lightningFlash = Math.max(0, weatherState.lightningFlash - dt);
      }
    }

    let cropTickTimer = 0;
    function updateCrops(dt) {
      cropTickTimer += dt;
      if (cropTickTimer < 2.5) return;
      cropTickTimer = 0;
      const px = Math.floor(player.x);
      const pz = Math.floor(player.z);
      for (let i = 0; i < 14; i++) {
        const rx = px + Math.floor((Math.random() - 0.5) * 44);
        const rz = pz + Math.floor((Math.random() - 0.5) * 44);
        const ry = heightAt(rx, rz);
        const id = getLoadedBlock(rx, ry, rz);
        if (id === 171 || id === 172) {
          let hydrated = weatherState.intensity > 0.25;
          if (!hydrated) {
            for (let dx = -4; dx <= 4 && !hydrated; dx++) {
              for (let dz = -4; dz <= 4 && !hydrated; dz++) {
                if (isWaterBlock(getLoadedBlock(rx + dx, ry, rz + dz))) hydrated = true;
              }
            }
          }
          if (hydrated && id === 171) setBlock(rx, ry, rz, 172, true);
          else if (!hydrated && id === 172 && Math.random() < 0.2) setBlock(rx, ry, rz, 171, true);

          const aboveId = getLoadedBlock(rx, ry + 1, rz);
          if ((aboveId >= 173 && aboveId <= 175) || (aboveId >= 177 && aboveId <= 179)) {
            const chance = hydrated ? 0.45 : 0.18;
            if (Math.random() < chance) {
              setBlock(rx, ry + 1, rz, aboveId + 1, true);
            }
          }
        }
      }
    }

    const MAX_PARTICLES = 320;
    const particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      r: 1, g: 1, b: 1, a: 1, size: 0.08, life: 0, maxLife: 1, gravity: 9.8
    }));

    function spawnParticle(p) {
      let slot = particles.find(pt => !pt.active);
      if (!slot) slot = particles[Math.floor(Math.random() * MAX_PARTICLES)];
      slot.active = true;
      slot.x = p.x; slot.y = p.y; slot.z = p.z;
      slot.vx = p.vx || 0; slot.vy = p.vy || 0; slot.vz = p.vz || 0;
      slot.r = p.r !== undefined ? p.r : 1;
      slot.g = p.g !== undefined ? p.g : 1;
      slot.b = p.b !== undefined ? p.b : 1;
      slot.a = p.a !== undefined ? p.a : 1;
      slot.size = p.size || 0.08;
      slot.life = 0;
      slot.maxLife = p.maxLife || 0.8;
      slot.gravity = p.gravity !== undefined ? p.gravity : 9.8;
    }

    function spawnBlockBreakParticles(x, y, z, blockId) {
      const def = BLOCKS[blockId] || {};
      const baseCol = def.color || [0.6, 0.6, 0.6];
      let col = baseCol;
      const foliageWeight = blockId === 1 || blockId === 136 || blockId === 137 ? 0.85 : (BIOME_FOLIAGE_WEIGHTS[blockId] || 0);
      if (foliageWeight > 0) {
        const { tint } = biomeGrassProfileAt(Math.floor(x), Math.floor(z));
        const bw = 1 - foliageWeight;
        col = [
          clamp(baseCol[0] * (bw + foliageWeight * tint[0]), 0.05, 1.0),
          clamp(baseCol[1] * (bw + foliageWeight * tint[1]), 0.05, 1.0),
          clamp(baseCol[2] * (bw + foliageWeight * tint[2]), 0.05, 1.0)
        ];
      }
      for (let i = 0; i < 14; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.0 + Math.random() * 2.5;
        const shade = 0.8 + Math.random() * 0.4;
        spawnParticle({
          x: x + (Math.random() - 0.5) * 0.4,
          y: y + (Math.random() - 0.5) * 0.4,
          z: z + (Math.random() - 0.5) * 0.4,
          vx: Math.cos(ang) * spd,
          vy: 1.5 + Math.random() * 3.0,
          vz: Math.sin(ang) * spd,
          r: col[0] * shade, g: col[1] * shade, b: col[2] * shade,
          size: 0.08 + Math.random() * 0.06,
          maxLife: 0.6 + Math.random() * 0.4,
          gravity: 12.0
        });
      }
    }

    function spawnWaterSplashParticles(x, y, z) {
      for (let i = 0; i < 8; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 0.8 + Math.random() * 1.5;
        spawnParticle({
          x: x + (Math.random() - 0.5) * 0.4,
          y: y + 0.1,
          z: z + (Math.random() - 0.5) * 0.4,
          vx: Math.cos(ang) * spd,
          vy: 1.8 + Math.random() * 2.2,
          vz: Math.sin(ang) * spd,
          r: 0.75, g: 0.90, b: 1.0,
          size: 0.07 + Math.random() * 0.05,
          maxLife: 0.5 + Math.random() * 0.3,
          gravity: 9.8
        });
      }
    }

    function spawnSparkParticles(x, y, z, count = 8) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.5 + Math.random() * 3.0;
        spawnParticle({
          x, y, z,
          vx: Math.cos(ang) * spd,
          vy: 1.0 + (Math.random() - 0.2) * 3.0,
          vz: Math.sin(ang) * spd,
          r: 1.0, g: 0.85 + Math.random() * 0.15, b: 0.2,
          size: 0.06 + Math.random() * 0.04,
          maxLife: 0.35 + Math.random() * 0.25,
          gravity: 7.0
        });
      }
    }

    function spawnBoneMealParticles(x, y, z) {
      for (let i = 0; i < 12; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 0.5 + Math.random() * 1.2;
        spawnParticle({
          x: x + (Math.random() - 0.5) * 0.5,
          y: y + Math.random() * 0.5,
          z: z + (Math.random() - 0.5) * 0.5,
          vx: Math.cos(ang) * spd,
          vy: 0.8 + Math.random() * 1.5,
          vz: Math.sin(ang) * spd,
          r: 0.25 + Math.random() * 0.2,
          g: 0.85 + Math.random() * 0.15,
          b: 0.35 + Math.random() * 0.2,
          size: 0.07 + Math.random() * 0.05,
          maxLife: 0.7 + Math.random() * 0.4,
          gravity: 2.0
        });
      }
    }

    function updateParticles(dt) {
      if (!voidWorld && biomeAtPlayer(player.x, player.y, player.z) === 'volcanic') {
        for (let a = 0; a < 2; a++) {
          if (Math.random() > 0.65) continue;
          const isEmber = Math.random() > 0.72;
          spawnParticle({
            x: player.x + (Math.random() - 0.5) * 20,
            y: player.y + (isEmber ? Math.random() * 4 : 2 + Math.random() * 8),
            z: player.z + (Math.random() - 0.5) * 20,
            vx: (Math.random() - 0.5) * 0.9,
            vy: isEmber ? 0.9 + Math.random() * 1.4 : -(0.35 + Math.random() * 0.45),
            vz: (Math.random() - 0.5) * 0.9,
            r: isEmber ? 1.0 : 0.34,
            g: isEmber ? 0.42 + Math.random() * 0.3 : 0.33,
            b: isEmber ? 0.08 : 0.36,
            size: isEmber ? 0.055 : 0.048,
            maxLife: 1.6 + Math.random() * 1.2,
            gravity: 0
          });
        }
      }
      if (!voidWorld) {
        const sunSin = Math.sin(worldTime * Math.PI * 2);
        const curBiome = biomeAtPlayer(player.x, player.y, player.z);
        if (sunSin < 0.08 && ['plains', 'forest', 'flower_forest', 'meadow', 'birch_forest', 'swamp', 'cherry_grove', 'autumn_woods', 'jungle'].includes(curBiome)) {
          fireflyTimer -= dt;
          if (fireflyTimer <= 0) {
            fireflyTimer = 0.18 + Math.random() * 0.18;
            const fx = player.x + (Math.random() - 0.5) * 22;
            const fz = player.z + (Math.random() - 0.5) * 22;
            const fy = Math.max(WATER_LEVEL + 1, heightAt(Math.floor(fx), Math.floor(fz)) + 1.2 + Math.random() * 2.4);
            spawnParticle({
              x: fx, y: fy, z: fz,
              vx: (Math.random() - 0.5) * 0.75,
              vy: (Math.random() - 0.5) * 0.32,
              vz: (Math.random() - 0.5) * 0.75,
              r: 0.76, g: 0.98, b: 0.34,
              size: 0.055, maxLife: 2.2 + Math.random() * 1.4, gravity: 0
            });
          }
        }
      }
      if (weatherState.intensity > 0.05 && !voidWorld) {
        const drops = Math.floor(weatherState.intensity * 4);
        const isSnow = weatherState.type === 'snow';
        for (let d = 0; d < drops; d++) {
          const rx = player.x + (Math.random() - 0.5) * 28;
          const rz = player.z + (Math.random() - 0.5) * 28;
          const top = heightAt(Math.floor(rx), Math.floor(rz));
          const ry = Math.max(top + 1, player.y + 4 + Math.random() * 14);
          spawnParticle({
            x: rx, y: ry, z: rz,
            vx: -1.2 + (Math.random() - 0.5) * 0.5,
            vy: isSnow ? -(1.8 + Math.random() * 1.2) : -(14.0 + Math.random() * 4.0),
            vz: 0.5 + (Math.random() - 0.5) * 0.5,
            r: isSnow ? 0.98 : 0.65,
            g: isSnow ? 0.98 : 0.78,
            b: isSnow ? 1.00 : 0.95,
            size: isSnow ? 0.08 : 0.05,
            maxLife: 1.2,
            gravity: 0
          });
        }
      }

      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = particles[i];
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) { p.active = false; continue; }
        p.vy -= p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      }
    }

    function renderParticles() {
      if (!threeRenderer || !threeRenderer.setGeometryLayer) return;
      const pos = [], col = [], uv = [];
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = particles[i];
        if (!p.active) continue;
        const s = p.size;
        appendRemoteBox([p.x, p.y, p.z, s * 2, s * 2, s * 2, 0], [p.r, p.g, p.b], pos, col, uv);
      }
      threeRenderer.setGeometryLayer('particles', pos, col, uv);
    }

    function hasArrows() {
      if (mode === 'creative') return true;
      if (offhandSlot && offhandSlot.id === 191 && offhandSlot.count > 0) return true;
      return countItems(191) > 0;
    }

    function consumeOneArrow() {
      if (mode === 'creative') return true;
      if (offhandSlot && offhandSlot.id === 191 && offhandSlot.count > 0) {
        offhandSlot.count--;
        if (offhandSlot.count <= 0) { offhandSlot.id = 0; offhandSlot.count = 0; }
        updateUI();
        return true;
      }
      return removeItems(191, 1);
    }

    let spyglassMouseZoom = false;
    function releaseRightClick() {
      placeHeld = false;
      if (shieldGuarding) {
        shieldGuarding = false;
        updateUI();
      }
      if (spyglassMouseZoom) {
        spyglassMouseZoom = false;
        spyglassActive = false;
      }
      if (bowDrawn) {
        bowDrawn = false;
        const charge = Math.min(1.0, bowDrawTime / 1.0);
        if (charge >= 0.15 && hasArrows()) {
          consumeOneArrow();
          const speed = 10 + charge * 22;
          const dmg = 3 + Math.round(charge * 7);
          const dir = getDirection();
          projectiles.push({
            x: camera.x,
            y: camera.y - 0.1,
            z: camera.z,
            vx: dir[0] * speed,
            vy: dir[1] * speed,
            vz: dir[2] * speed,
            damage: dmg,
            age: 0,
            owner: 'player'
          });
          playSound('bow_release', 0, { charge });
          showMessage(charge >= 0.9 ? 'Fired powerful arrow!' : 'Fired arrow');
        }
        bowDrawTime = 0;
      }
    }

    function updateCactusContact(dt) {
      if (mode !== 'survival' || dead) return;
      cactusDamageTimer = Math.max(0, cactusDamageTimer - dt);
      if (cactusDamageTimer > 0) return;
      const feetBlock = getLoadedBlock(Math.floor(player.x), Math.floor(player.y - 0.12), Math.floor(player.z));
      const bodyBlock = getLoadedBlock(Math.floor(player.x), Math.floor(player.y + 0.2), Math.floor(player.z));
      if (bodyBlock === 144 || feetBlock === 144) {
        cactusDamageTimer = 0.65;
        damage(3);
        showMessage('Burning in lava!');
        return;
      }
      if (feetBlock === 198 && !keys.has('shift')) {
        cactusDamageTimer = 0.85;
        damage(1);
        showMessage('Hot magma! Hold Shift to sneak');
        return;
      }
      const minX = Math.floor(player.x - player.radius - 0.16);
      const maxX = Math.floor(player.x + player.radius + 0.16);
      const minZ = Math.floor(player.z - player.radius - 0.16);
      const maxZ = Math.floor(player.z + player.radius + 0.16);
      const minY = Math.floor(player.y + 0.08);
      const maxY = Math.floor(player.y + player.height - 0.08);
      for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
          for (let x = minX; x <= maxX; x++) {
            if (getLoadedBlock(x, y, z) !== 30) continue;
            const nearestX = clamp(player.x, x, x + 1);
            const nearestZ = clamp(player.z, z, z + 1);
            const dx = player.x - nearestX;
            const dz = player.z - nearestZ;
            if (dx * dx + dz * dz <= (player.radius + 0.12) ** 2) {
              cactusDamageTimer = 1.0;
              damage(1);
              showMessage('Ouch! Cactus needles');
              return;
            }
          }
        }
      }
    }

    function playerIsInWater() {
      const bx = Math.floor(player.x);
      const bz = Math.floor(player.z);
      const samples = [player.y + 0.18, player.y + 0.72, player.y + 1.28];
      return samples.some(sampleY => isWaterBlock(getLoadedBlock(bx, Math.floor(sampleY), bz)));
    }

    function updatePlayer(dt) {
      if (paused || inventoryOpen || dead) return;
      const beforeX = player.x;
      const beforeZ = player.z;
      const inWater = playerIsInWater();
      if (inWater !== wasInWater) {
        if (inWater && lastFallSpeed > 2.2) {
          playSound('land', 64, { intensity: clamp(lastFallSpeed / 10, 0.5, 1.3) });
        } else if (inWater) {
          playSound('swim', 64);
        }
        wasInWater = inWater;
      }
      const forwardKey = keys.has('w') || keys.has('arrowup');
      const backKey = keys.has('s') || keys.has('arrowdown');
      const leftKey = keys.has('a') || keys.has('arrowleft');
      const rightKey = keys.has('d') || keys.has('arrowright');
      let forward = (forwardKey ? 1 : 0) - (backKey ? 1 : 0) - joystickVector.y;
      let side = (rightKey ? 1 : 0) - (leftKey ? 1 : 0) + joystickVector.x;
      const magnitude = Math.hypot(forward, side);
      if (magnitude > 1) { forward /= magnitude; side /= magnitude; }
      const sneaking = keys.has('shift') && !(fly && mode === 'creative');
      const sprinting = isSprinting() && !sneaking;
      const speed = moveSpeed * (sprinting ? 1.45 : 1) * (sneaking ? 0.48 : 1) * (inWater && !(fly && mode === 'creative') ? 0.62 : 1);
      const dx = (Math.sin(yaw) * forward + Math.cos(yaw) * side) * speed * dt;
      const dz = (-Math.cos(yaw) * forward + Math.sin(yaw) * side) * speed * dt;

      if (fly && mode === 'creative') {
        glidingActive = false;
        const vertical = (keys.has(' ') ? 1 : 0) - (keys.has('shift') ? 1 : 0);
        player.x += dx;
        player.z += dz;
        player.y += vertical * speed * dt;
        player.y = clamp(player.y, WORLD_MIN_Y + 2, WORLD_MAX_Y - 2);
      } else {
        const flow = inWater ? getWaterFlowAt(player.x, player.y + 0.25, player.z) : null;
        const flowDX = flow && flow.inWater ? flow.fx * 1.95 * dt : 0;
        const flowDZ = flow && flow.inWater ? flow.fz * 1.95 * dt : 0;
        const heldGliderId = inventory[selectedSlot] && inventory[selectedSlot].count > 0 ? inventory[selectedSlot].id : 0;
        const offGliderId = offhandSlot && offhandSlot.count > 0 ? offhandSlot.id : 0;
        const hasGlider = heldGliderId === 160 || offGliderId === 160;
        const wasGliding = glidingActive;
        glidingActive = !!(hasGlider && !onGround && !inWater && verticalVelocity < -1.1 && keys.has(' '));
        const glideBoostX = glidingActive ? Math.sin(yaw) * 9.2 * dt : 0;
        const glideBoostZ = glidingActive ? -Math.cos(yaw) * 9.2 * dt : 0;
        const nextX = player.x + dx + flowDX + glideBoostX;
        let blockedX = collidesAt(nextX, player.y, player.z);
        if (!blockedX && sneaking && onGround && !inWater && !(fly && mode === 'creative')) {
          if (!hasGroundSupport(nextX, player.y, player.z)) {
            blockedX = true;
          }
        }
        if (!blockedX) player.x = nextX;
        const nextZ = player.z + dz + flowDZ + glideBoostZ;
        let blockedZ = collidesAt(player.x, player.y, nextZ);
        if (!blockedZ && sneaking && onGround && !inWater && !(fly && mode === 'creative')) {
          if (!hasGroundSupport(player.x, player.y, nextZ)) {
            blockedZ = true;
          }
        }
        if (!blockedZ) player.z = nextZ;

        if (autoJumpEnabled && !sneaking && !inWater && onGround && (blockedX || blockedZ)) {
          const stepCheckX = blockedX ? nextX : player.x;
          const stepCheckZ = blockedZ ? nextZ : player.z;
          if (!collidesAt(stepCheckX, player.y + 1.05, stepCheckZ) &&
              !collidesAt(player.x, player.y + 1.05, player.z)) {
            verticalVelocity = 6.95;
            onGround = false;
            playSound('jump', 0);
          }
        }

        if (inWater) {
          glidingActive = false;
          // Gentle buoyancy, water currents, and slower movement make rivers traversable
          if (keys.has(' ')) verticalVelocity = Math.min(3.4, verticalVelocity + 15.5 * dt);
          else verticalVelocity = Math.max(-2.6, verticalVelocity + ((flow && flow.fy ? flow.fy * 4.5 : 0) - 4.2) * dt);
          onGround = false;
        } else {
          if (keys.has(' ') && onGround) {
            verticalVelocity = 7.1;
            onGround = false;
            playSound('jump', 0);
          }
          // A terminal fall speed plus short collision substeps prevents the
          // player tunnelling through the floor after a long fall.
          verticalVelocity = Math.max(-28, verticalVelocity - 19 * dt);
          if (glidingActive) {
            verticalVelocity = Math.max(-2.6, verticalVelocity);
            lastFallSpeed = 0;
            gliderAudioCooldown -= dt;
            if (gliderAudioCooldown <= 0) {
              gliderAudioCooldown = 0.55;
              playSound('glider_wind', 160);
            }
          } else {
            gliderAudioCooldown = 0;
          }
        }
        if (wasGliding !== glidingActive) updateUI();
        if (verticalVelocity < -0.5) lastFallSpeed = Math.max(lastFallSpeed, -verticalVelocity);
        const verticalDelta = verticalVelocity * dt;
        const verticalSteps = Math.max(1, Math.ceil(Math.abs(verticalDelta) / 0.25));
        let verticalCollision = false;
        for (let step = 0; step < verticalSteps; step++) {
          const previousY = player.y;
          const candidateY = previousY + verticalDelta / verticalSteps;
          if (!collidesAt(player.x, candidateY, player.z)) {
            player.y = candidateY;
            continue;
          }

          verticalCollision = true;
          if (verticalVelocity < 0) {
            // Only a top face crossed during this downward step can ground the
            // player. Side-wall overlap must not snap feet onto another block.
            const landingY = findLandingSurface(player.x, player.z, previousY, candidateY);
            if (landingY !== null && !collidesAt(player.x, landingY, player.z)) {
              player.y = landingY;
              if (!wasOnGround && lastFallSpeed > 3.2) {
                const landBlock = getLoadedBlock(Math.floor(player.x), Math.floor(player.y - 0.08), Math.floor(player.z));
                playSound('land', landBlock, { intensity: clamp(lastFallSpeed / 12, 0.45, 1.35) });
              }
              lastFallSpeed = 0;
              onGround = true;
            } else {
              player.y = previousY;
              onGround = false;
            }
          } else {
            // Ceiling collision: stop at the last clear position.
            player.y = previousY;
            onGround = false;
          }
          verticalVelocity = 0;
          break;
        }
        if (!verticalCollision) onGround = false;
        if (onGround) lastFallSpeed = 0;
      }
      wasOnGround = onGround;
      if (player.y < WORLD_MIN_Y + 1 && !dead) {
        // The void is lethal in every mode, including Creative; ordinary damage
        // is intentionally disabled there, so set the death state directly.
        health = 0;
        dead = true;
        showMessage('You fell into the void');
        updateUI();
      }
      const moved = Math.hypot(player.x - beforeX, player.z - beforeZ) > 0.001;
      updateFootsteps(dt, moved);
      const travelX = player.x - beforeX;
      const travelZ = player.z - beforeZ;
      const travelLength = Math.hypot(travelX, travelZ);
      if (travelLength > 0.0005) {
        const targetX = travelX / travelLength;
        const targetZ = travelZ / travelLength;
        const directionBlend = 1 - Math.exp(-dt * 9);
        chunkTravelX += (targetX - chunkTravelX) * directionBlend;
        chunkTravelZ += (targetZ - chunkTravelZ) * directionBlend;
        const directionLength = Math.hypot(chunkTravelX, chunkTravelZ) || 1;
        chunkTravelX /= directionLength;
        chunkTravelZ /= directionLength;
      }
      camera.x = player.x;
      camera.y = player.y + 1.62;
      camera.z = player.z;
    }

    function update(dt) {
      if (!running || paused) return;
      // Run collision/movement on a fixed 60 Hz simulation step. Rendering
      // can run at a variable refresh rate without feeding jitter into physics.
      playerStepAccumulator = Math.min(0.10, playerStepAccumulator + dt);
      const playerStep = 1 / 60;
      let playerSteps = 0;
      while (playerStepAccumulator >= playerStep && playerSteps < 3) {
        updatePlayer(playerStep);
        playerStepAccumulator -= playerStep;
        playerSteps++;
      }
      if (playerSteps === 3 && playerStepAccumulator > playerStep * 3) {
        playerStepAccumulator = playerStep * 3;
      }
      updateSurvival(dt);
      updateJourneyDiscovery(dt);
      updateCactusContact(dt);
      updateBreaking(dt);
      updatePlacement(dt);
      if (bowDrawn) {
        bowDrawTime = Math.min(1.2, bowDrawTime + dt);
      }
      const bowMeter = uiRoot && uiRoot.querySelector('#pc-bow-meter');
      const bowFill = uiRoot && uiRoot.querySelector('#pc-bow-meter-fill');
      if (bowMeter && bowFill) {
        bowMeter.style.display = bowDrawn ? 'block' : 'none';
        if (bowDrawn) bowFill.style.width = Math.round(clamp(bowDrawTime / 1.0, 0, 1) * 100) + '%';
      }
      if (!voidWorld) {
        updateAnimals(dt);
        updateAnimalSpawning(dt);
        updateProjectiles(dt);
        updateWeather(dt);
        updateCrops(dt);
      }
      updateTntEntities(dt);
      updateParticles(dt);
      updateFurnace(dt);
      updateEating(dt);
      updateNearbyWaterSeedScan();
      simulateWater(dt);
      updateRemotePlayers(dt);
      updateItemDrops(dt);
      updateAudioAmbience(dt);
      worldTime = (worldTime + dt / 960) % 1;
      // Terrain and mesh work both advance in bounded slices every frame.
      processChunkGeneration();
      prepareChunkMeshes();
      chunkPrepareTimer += dt;
      if (chunkPrepareTimer >= 0.11) {
        chunkPrepareTimer %= 0.11;
        prepareVisibleChunks();
      }
    }

    function calculateFogRange() {
      const distance = renderDistance * CHUNK_SIZE;
      if (fogMode === 'off') return [100000, 100001];
      if (fogMode === 'light') return [Math.max(8, distance * 0.72), Math.max(18, distance * 1.18)];
      if (fogMode === 'dense') return [Math.max(4, distance * 0.28), Math.max(12, distance * 0.78)];
      return [Math.max(7, distance * 0.48), Math.max(16, distance * 0.98)];
    }

    function render() {
      if (!threeRendererActive || !threeRenderer) return;
      const width = Math.max(1, canvas.clientWidth || canvas.width || 1);
      const height = Math.max(1, canvas.clientHeight || canvas.height || 1);
      const dpr = Math.min(Math.min(global.devicePixelRatio || 1, 1.6) * renderScale, 1.8);
      const pixelWidth = Math.floor(width * dpr);
      const pixelHeight = Math.floor(height * dpr);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      const sunHeight = Math.sin(worldTime * Math.PI * 2);
      const daylightPosition = clamp((sunHeight + 0.18) / 0.46, 0, 1);
      const daylightSmooth = daylightPosition * daylightPosition * (3 - 2 * daylightPosition);
      const daylight = 0.11 + daylightSmooth * 0.89;
      const twilightPosition = clamp(1 - Math.abs(sunHeight) / 0.40, 0, 1);
      const twilight = twilightPosition * twilightPosition * (3 - 2 * twilightPosition);
      // Brighter moonlit night sky with crisp dawn/dusk warmth
      const skyNight = [0.085, 0.135, 0.265];
      const skyDay = [0.48, 0.76, 1.00];
      const skyDawn = [0.98, 0.50, 0.30];
      const skyMix = skyNight.map((v, i) =>
        v + (skyDay[i] - v) * daylightSmooth + (skyDawn[i] - skyNight[i]) * twilight * 0.30
      );
      activeFogColor = skyMix;
      const fogRange = calculateFogRange();
      activeFogStart = fogRange[0];
      activeFogEnd = fogRange[1];
      const direction = getDirection();
      if (cameraViewMode === 0) {
        renderCamera.x = camera.x;
        renderCamera.y = camera.y;
        renderCamera.z = camera.z;
      } else {
        const target = { x: player.x, y: player.y + 1.30, z: player.z };
        const distance = 4.4;
        const sign = cameraViewMode === 1 ? -1 : 1;
        const desired = {
          x: target.x + Math.sin(yaw) * distance * sign,
          y: target.y + 1.0,
          z: target.z - Math.cos(yaw) * distance * sign
        };
        let safeT = 1;
        for (let step = 1; step <= 9; step++) {
          const t = step / 9;
          const sx = target.x + (desired.x - target.x) * t;
          const sy = target.y + (desired.y - target.y) * t;
          const sz = target.z + (desired.z - target.z) * t;
          const block = getLoadedBlock(Math.floor(sx), Math.floor(sy), Math.floor(sz));
          if (block && BLOCKS[block] && BLOCKS[block].solid) {
            safeT = Math.max(0.18, t - 0.10);
            break;
          }
        }
        renderCamera.x = target.x + (desired.x - target.x) * safeT;
        renderCamera.y = target.y + (desired.y - target.y) * safeT;
        renderCamera.z = target.z + (desired.z - target.z) * safeT;
      }
      activeRenderCamera = renderCamera;
      const targetPoint = cameraViewMode === 1
        ? [player.x + direction[0] * 2.4, player.y + 1.20 + direction[1] * 1.6, player.z + direction[2] * 2.4]
        : cameraViewMode === 2
          ? [player.x, player.y + 1.28, player.z]
          : [camera.x + direction[0], camera.y + direction[1], camera.z + direction[2]];
      const targetFov = spyglassActive ? 22 : glidingActive ? fieldOfView + 4 : isSprinting() ? fieldOfView + 5 : fieldOfView;
      activeFov += (targetFov - activeFov) * 0.18;
      const view = mat4LookAt([renderCamera.x, renderCamera.y, renderCamera.z], targetPoint, [0, 1, 0]);
      const projection = mat4Perspective(activeFov * Math.PI / 180, canvas.width / canvas.height, 0.08, 190);
      currentMVP = mat4Multiply(projection, view);

      const spyglassOverlay = uiRoot && uiRoot.querySelector('#pc-spyglass-overlay');
      if (spyglassOverlay) spyglassOverlay.style.display = spyglassActive && !inventoryOpen && !paused ? 'block' : 'none';

      renderLocalAvatar();
      renderRemotePlayers();
      renderAnimals(yaw);
      renderProjectiles();
      renderArmedTnt();
      renderParticles();
      renderBreakingCracks();
      renderLocalHeldItem();
      updateCompassAndMinimap();

      // A held torch is a real local light, including when it occupies the
      // offhand. Keep one slot free so it is not displaced by placed lights.
      const mainHeldId = inventory[selectedSlot] && inventory[selectedSlot].count > 0
        ? Number(inventory[selectedSlot].id) || 0 : 0;
      const offHeldId = Number(offhandSlot.id) || 0;
      const handTorch = mainHeldId === 12 || offHeldId === 12;
      const localLights = voidWorld ? [] : getNearbyLocalLights().slice(
        0, handTorch ? MAX_LOCAL_LIGHTS - 1 : MAX_LOCAL_LIGHTS
      );
      if (handTorch && cameraViewMode === 0 && !voidWorld) {
        localLights.unshift({
          x: renderCamera.x + direction[0] * 0.42,
          y: renderCamera.y + direction[1] * 0.42 - 0.04,
          z: renderCamera.z + direction[2] * 0.42,
          color: 0xffb45c, intensity: 30, range: 9, id: 12, held: true
        });
      }

      // Determine whether opaque blocks cover the player's sky column. This
      // keeps open shafts bright but makes sealed caves depend on local lights.
      const playerBlockX = Math.floor(player.x), playerBlockZ = Math.floor(player.z);
      const eyeY = player.y + 1.62;
      const surfaceY = heightAt(playerBlockX, playerBlockZ);
      let underground = false;
      if (!voidWorld && eyeY < surfaceY - 1.0) {
        const scanTop = Math.min(WORLD_MAX_Y, Math.ceil(surfaceY));
        for (let scanY = Math.floor(eyeY) + 1; scanY <= scanTop; scanY++) {
          const coverId = getLoadedBlock(playerBlockX, scanY, playerBlockZ);
          if (coverId && !isWaterBlock(coverId) && isOpaque(coverId)) {
            underground = true;
            break;
          }
        }
      }

      renderWorldLightDecorations(localLights);
      if (threeRenderer && typeof threeRenderer.setLineLayer === 'function') {
        const activeSel = inventory[selectedSlot];
        const activeBId = activeSel && activeSel.id > 0 && activeSel.count > 0 ? activeSel.id : 0;
        if (activeBId && BLOCKS[activeBId] && BLOCKS[activeBId].solid && !eatState && !inventoryOpen && !paused) {
          const directHit = raycast(MAX_RAY_DISTANCE);
          let previewHit = null;
          if (directHit) {
            previewHit = directHit;
          } else {
            previewHit = getBridgingHit(activeBId);
          }
          if (previewHit && previewHit.isBridge) {
            const wire = makeBoxWireframe(previewHit.px, previewHit.py, previewHit.pz);
            threeRenderer.setLineLayer('bridgePreview', wire);
          } else {
            threeRenderer.setLineLayer('bridgePreview', []);
          }
        } else {
          threeRenderer.setLineLayer('bridgePreview', []);
        }
      }
      threeRenderer.renderFrame({
        width: canvas.width, height: canvas.height, fov: activeFov,
        camPos: renderCamera, targetPos: targetPoint, playerPos: player,
        skyMix, fogColor: activeFogColor, fogStart: activeFogStart,
        fogEnd: activeFogEnd, worldTime, daylight, brightnessMode, underground,
        colorProfile, shaderTime: frameCounter / 60, fogEnabled: fogMode !== 'off',
        renderDistance, chunkSize: CHUNK_SIZE,
        localLights,
        heldItems: {
          mainId: mainHeldId,
          offhandId: offHeldId,
          mainMaterial: BLOCKS[mainHeldId] && BLOCKS[mainHeldId].material || '',
          offhandMaterial: BLOCKS[offHeldId] && BLOCKS[offHeldId].material || '',
          mainIsBlock: !!(BLOCKS[mainHeldId] && BLOCKS[mainHeldId].solid),
          offhandIsBlock: !!(BLOCKS[offHeldId] && BLOCKS[offHeldId].solid),
          firstPerson: cameraViewMode === 0,
          action: eatState ? 'eat' : breakHeld ? 'mine' : placeHeld ? 'place' : localAvatarPose.attack > 0 ? 'attack' : 'idle',
          actionProgress: eatState ? clamp(eatState.elapsed / eatState.duration,0,1) : localAvatarPose.attack,
          walkBlend: localAvatarPose.walkBlend, walkPhase: localAvatarPose.walkPhase,
          sprint: localAvatarPose.sprint, crouch: localAvatarPose.crouch, jump: localAvatarPose.jump,
          shielding: !!shieldGuarding, bowCharge: bowDrawn ? clamp(bowDrawTime / 1.0, 0.05, 1) : 0,
          spyglass: !!spyglassActive, skin: String(options.playerSkin || 'classic')
        },
        breakTarget: breakHeld ? breakTarget : null
      });
    }

    function reportEngineError(stage, error) {
      engineErrorCount++;
      const message = error && error.message ? String(error.message) : String(error);
      const stack = error && error.stack ? String(error.stack) : message;
      lastEngineError = { stage, message: message.slice(0, 240), stack: stack.slice(0, 1200), at: Date.now() };
      const now = Date.now();
      if (now - lastErrorLogAt > 1200) {
        lastErrorLogAt = now;
        try { console.error('[BoxCraft] ' + stage + ' failed:', error); } catch (_) {}
      }
    }

    function setDiagnosticsVisible(value) {
      diagnosticsVisible = !!value;
      if (debugOverlayElement) debugOverlayElement.hidden = !diagnosticsVisible;
      if (diagnosticsVisible) updateDebugOverlay(true);
      return diagnosticsVisible;
    }

    function toggleDiagnostics() {
      return setDiagnosticsVisible(!diagnosticsVisible);
    }

    function cycleCameraView() {
      cameraViewMode = (cameraViewMode + 1) % 3;
      const labels = ['First person', 'Third person (rear)', 'Third person (front)'];
      showMessage('Camera: ' + labels[cameraViewMode]);
      return cameraViewMode;
    }

    function runLocalDiagnostics() {
      const results = [];
      const check = (name, ok, detail = '') => results.push({ name, ok: !!ok, detail });
      check('Player and camera positions are finite',
        [player.x, player.y, player.z, camera.x, camera.y, camera.z].every(Number.isFinite));
      check('Camera view mode is valid', cameraViewMode >= 0 && cameraViewMode <= 2);
      check('Water level IDs round-trip',
        Array.from({ length: 8 }, (_, level) => waterLevelOf(waterBlockForLevel(level)) === level).every(Boolean));
      check('Water frontier stays within its cap', waterFrontier.size <= MAX_WATER_FRONTIER);

      const savedFrontier = Array.from(waterFrontier);
      let priorityStressPassed = false;
      try {
        waterFrontier.clear();
        const px = Math.floor(player.x), pz = Math.floor(player.z), py = Math.floor(player.y);
        let added = 0;
        for (let dx = -WATER_ACTIVE_DISTANCE; dx <= WATER_ACTIVE_DISTANCE && added < MAX_WATER_FRONTIER; dx++) {
          for (let dz = -WATER_ACTIVE_DISTANCE; dz <= WATER_ACTIVE_DISTANCE && added < MAX_WATER_FRONTIER; dz++) {
            if (queueWaterCell(px + dx, py, pz + dz)) added++;
          }
        }
        const nearKey = key3(px, py, pz);
        queueWaterCell(px, py, pz);
        priorityStressPassed = waterFrontier.size <= MAX_WATER_FRONTIER && waterFrontier.has(nearKey);
      } catch (_) {
        priorityStressPassed = false;
      } finally {
        waterFrontier.clear();
        for (const key of savedFrontier) waterFrontier.add(key);
      }
      check('Water queue prioritises nearby sources under load', priorityStressPassed);

      const expectedChunkLength = CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE;
      const chunksValid = Array.from(chunks.values()).every(chunk =>
        chunk.blocks && chunk.blocks.length === expectedChunkLength
      );
      check('Loaded chunk storage is valid', chunksValid);
      return results;
    }

    function updateDebugOverlay(force = false) {
      if (!diagnosticsVisible || !debugOverlayElement) return;
      const now = Date.now();
      if (!force && now - lastDebugRefresh < 500) return;
      lastDebugRefresh = now;
      let pendingMeshes = 0;
      for (const chunk of chunks.values()) if (chunk.generationComplete && (chunk.needsMesh || chunk.meshBuild)) pendingMeshes++;
      const cx = floorDiv(Math.floor(player.x), CHUNK_SIZE);
      const cz = floorDiv(Math.floor(player.z), CHUNK_SIZE);
      const scanProgress = waterSeedChunks.length
        ? (waterSeedChunkIndex * CHUNK_SIZE * CHUNK_SIZE + waterSeedColumnIndex) + '/' + (waterSeedChunks.length * CHUNK_SIZE * CHUNK_SIZE)
        : 'idle';
      const lines = [
        'FPS: ' + fps + '   Frame: ' + lastFrameMs.toFixed(1) + ' ms',
        'Position: ' + player.x.toFixed(2) + ', ' + player.y.toFixed(2) + ', ' + player.z.toFixed(2),
        'Chunk: ' + cx + ', ' + cz + '   Loaded: ' + chunks.size,
        'Generation queue: ' + chunkGenerationQueue.length + ' pending',
        'Mesh rebuilds: ' + pendingMeshes,
        'Water queue: ' + waterFrontier.size + '/' + MAX_WATER_FRONTIER + '   Scan: ' + scanProgress,
        'Entities: animals ' + animals.length + ' · remote ' + remotePlayers.size + ' · drops ' + itemDrops.length,
        'Renderer: ' + renderingBackend,
        'Errors: ' + engineErrorCount + (lastEngineError ? '   Last: ' + lastEngineError.stage + ' — ' + lastEngineError.message : '')
      ];
      debugOverlayElement.querySelector('#pc-debug-data').textContent = lines.join('\n');
    }

    function frame(time) {
      if (!running) return;
      try {
        const rawFrameMs = lastFrame ? Math.max(0, time - lastFrame) : 16;
        const dt = Math.min(0.05, rawFrameMs / 1000);
        lastFrame = time;
        lastFrameMs = rawFrameMs;
        chunkWorkScale = rawFrameMs > 34 ? 0.35 : rawFrameMs > 24 ? 0.60 : rawFrameMs > 18 ? 0.85 : 1;
        frameCounter++;
        fpsFrames++;
        fpsTime += dt;
        if (fpsTime >= 0.5) {
          fps = Math.round(fpsFrames / fpsTime);
          fpsFrames = 0;
          fpsTime = 0;
        }
        try { update(dt); } catch (error) { reportEngineError('update', error); }
        try { render(); } catch (error) { reportEngineError('render', error); }
        if (frameCounter % 15 === 0) {
          try { updateUI(); } catch (error) { reportEngineError('ui', error); }
        }
        if (diagnosticsVisible) updateDebugOverlay();
      } catch (error) {
        reportEngineError('frame', error);
      } finally {
        if (running) {
          try { animationFrame = global.requestAnimationFrame(frame); }
          catch (error) { reportEngineError('scheduler', error); }
        }
      }
    }

    function tradeWithNearbyVillager() {
      if (paused || inventoryOpen || dead) return false;
      const villager = animals.filter(a => a.type === 'villager')
        .sort((a,b) => Math.hypot(a.x-player.x,a.z-player.z) - Math.hypot(b.x-player.x,b.z-player.z))[0];
      if (!villager || Math.hypot(villager.x-player.x, villager.z-player.z) > 4.2) return false;
      const offers = {
        farmer: { cost: 9, amount: 8, reward: 69, rewardAmount: 1, label: '8 wheat for 1 emerald' },
        librarian: { cost: 69, amount: 1, reward: 98, rewardAmount: 1, label: '1 emerald for 1 bookshelf' },
        toolsmith: { cost: 35, amount: 3, reward: 20, rewardAmount: 1, label: '3 iron ingots for a stone pickaxe' },
        builder: { cost: 10, amount: 16, reward: 9, rewardAmount: 24, label: '16 cobblestone for 24 planks' }
      };
      const offer = offers[villager.profession] || offers.farmer;
      const profession = villager.profession.charAt(0).toUpperCase() + villager.profession.slice(1);
      if (villager.tradeCooldown > 0) { showMessage(profession + ' is restocking.'); return true; }
      if (mode !== 'creative' && countItems(offer.cost) < offer.amount) {
        showMessage(profession + ' offers ' + offer.label + ' — not enough items.'); return true;
      }
      if (mode !== 'creative' && !canAddItem(offer.reward, offer.rewardAmount)) { showMessage('Inventory full.'); return true; }
      if (mode !== 'creative') removeItems(offer.cost, offer.amount);
      addItem(offer.reward, offer.rewardAmount);
      villager.tradeCooldown = 12;
      playSound('pickup', offer.reward);
      showMessage(profession + ' trade complete: ' + offer.label);
      advanceJourneyTrack('village');
      return true;
    }

    function interactEngineeringBlock() {
      if (paused || inventoryOpen || dead) return false;
      const hit = raycast(5);
      if (!hit) return tradeWithNearbyVillager();
      if (hit.id === 110 || hit.id === 131 || hit.id === 132 || hit.id === 133) {
        const lowerY=(hit.id===131 || hit.id===133)?hit.y-1:hit.y;
        const lower=getLoadedBlock(hit.x,lowerY,hit.z);
        const upper=getLoadedBlock(hit.x,lowerY+1,hit.z);
        if (![110,132].includes(lower) || ![131,133].includes(upper)) { showMessage('Door is missing a half'); return true; }
        const opening=lower===110;
        setBlock(hit.x,lowerY,hit.z,opening?132:110);
        setBlock(hit.x,lowerY+1,hit.z,opening?133:131);
        playSound('door', 110, { x: hit.x + 0.5, y: lowerY + 1, z: hit.z + 0.5 });
        showMessage(opening?'Door opened':'Door closed');
        return true;
      }
      if (hit.id === 181) return openChest(hit);
      if (hit.id === 155) return igniteTnt(hit.x, hit.y, hit.z);
      if (hit.id === 154) {
        const held = inventory[selectedSlot];
        const cookedMap = { 22: 38, 23: 39, 24: 40 };
        if (held && held.count > 0 && cookedMap[held.id]) {
          const outId = cookedMap[held.id];
          removeSelectedItem();
          addItem(outId, 1);
          playSound('smelt', outId, { x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 });
          addXp(1);
          showMessage('Campfire cooked ' + (BLOCKS[outId]?.name || 'meat'));
          return true;
        }
      }
      if (hit.id === 104 || hit.id === 113 || hit.id === 105) {
        const next = hit.id === 113 ? 104 : (hit.id === 104 ? 113 : 105);
        setBlock(hit.x, hit.y, hit.z, next);
        // A powered lever can toggle nearby copper lamps or ignite adjacent TNT.
        for (const [dx,dy,dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) {
          const bx=hit.x+dx, by=hit.y+dy, bz=hit.z+dz;
          if (!chunks.has(key2(floorDiv(bx, CHUNK_SIZE), floorDiv(bz, CHUNK_SIZE)))) continue;
          const id=getLoadedBlock(bx,by,bz);
          if (id===109 || id===114) setBlock(bx,by,bz,id===109?114:109);
          if (id===155) igniteTnt(bx,by,bz);
        }
        playSound('lever', hit.id, { x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 });
        showMessage(next === 113 ? 'Lever switched ON' : 'Lever switched OFF');
        return true;
      }
      if (hit.id === 107 || hit.id === 108 || hit.id === 115) {
        const dx = Math.abs(Math.sin(yaw)) > Math.abs(Math.cos(yaw)) ? (Math.sin(yaw)>0?1:-1) : 0;
        const dz = dx === 0 ? (Math.cos(yaw)>0?1:-1) : 0;
        const tx=hit.x+dx, ty=hit.y, tz=hit.z+dz;
        const targetChunkLoaded = chunks.has(key2(floorDiv(tx, CHUNK_SIZE), floorDiv(tz, CHUNK_SIZE)));
        const destChunkLoaded = chunks.has(key2(floorDiv(tx+dx, CHUNK_SIZE), floorDiv(tz+dz, CHUNK_SIZE)));
        if (!targetChunkLoaded || !destChunkLoaded) { showMessage('Area is still loading'); return true; }
        const pushed=getLoadedBlock(tx,ty,tz), dest=getLoadedBlock(tx+dx,ty,tz+dz);
        if (pushed && BLOCKS[pushed]?.solid && dest===0 && pushed!==7) {
          setBlock(tx,ty,tz,0); setBlock(tx+dx,ty,tz+dz,pushed);
          setBlock(hit.x,hit.y,hit.z,115);
          showMessage('Piston extended · block moved');
        } else {
          setBlock(hit.x,hit.y,hit.z, hit.id===115 ? (hit.id===108?108:107) : 115);
          showMessage('Piston activated');
        }
        playSound('piston', hit.id, { x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 });
        return true;
      }
      if (hit.id === 101) { playSound('bell', 101, { x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 }); showMessage('Village bell ringing!'); return true; }
      return tradeWithNearbyVillager();
    }

    function hasSpyglass() {
      if (offhandSlot && offhandSlot.id === 153 && offhandSlot.count > 0) return true;
      return inventory.some(s => s && s.id === 153 && s.count > 0);
    }

    function onKeyDown(event) {
      const target = event.target;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || ''))) return;
      const key = event.key.toLowerCase();
      if (key === 'f5' && event.cancelable) event.preventDefault();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
      if (key === ' ' || key === 'w' || key === 'a' || key === 's' || key === 'd') ensureAudio();
      if (key === 'q') {
        if (sprintMode === 'toggle') { if (!event.repeat) pressSprint(); }
        else keys.add('q');
      } else {
        keys.add(key);
      }
      if (/^[1-9]$/.test(key)) selectSlot(Number(key) - 1);
      if (!event.repeat && key === 'h' && !inventoryOpen) {
        const hidden = uiRoot && uiRoot.classList.toggle('pc-hud-hidden');
        showMessage(hidden ? 'HUD hidden · press H to show' : 'HUD visible');
      }
      if (!event.repeat && key === 'm' && !inventoryOpen) {
        minimapOpen = !minimapOpen;
        updateUI();
        showMessage(minimapOpen ? 'Minimap enabled' : 'Minimap hidden · press M to show');
      }
      if (!event.repeat && key === 'z' && !inventoryOpen) {
        if (!hasSpyglass() && mode !== 'creative') {
          showMessage('Craft a Spyglass to zoom (or use Creative)');
        } else {
          spyglassActive = !spyglassActive;
          spyglassMouseZoom = false;
          playSound('spyglass', 153);
          showMessage(spyglassActive ? 'Spyglass zoom active' : 'Spyglass zoom closed');
        }
      }
      if (!event.repeat && (key === 'f5' || key === 'c')) cycleCameraView();
      if (!event.repeat && key === 'f3') toggleDiagnostics();
      if (!event.repeat && (key === 'e' || key === 'i')) toggleInventory();
      if (!event.repeat && key === 'r') { if (dead) respawn(); else if (!tradeWithNearbyVillager()) showMessage('No villager nearby.'); }
      if (!event.repeat && key === 'v') interactEngineeringBlock();
      if (!event.repeat && key === 'x' && !inventoryOpen) dropSelectedItem(!!event.shiftKey);
      if (!event.repeat && key === 'f' && mode === 'creative') toggleCreativeFlight();
      if (!event.repeat && key === 'g' && !inventoryOpen) { const selected = inventory[selectedSlot]; inventory[selectedSlot] = { ...offhandSlot }; offhandSlot = { ...selected }; updateUI(); scheduleSave(); showMessage('Offhand swapped'); }
      if (!event.repeat && key === 'j' && !inventoryOpen) toggleAutoJump();
      if (key === ' ') ensureAudio();

      if (key === 'escape' && inventoryOpen) toggleInventory(false);
    }

    function onKeyUp(event) {
      const key = event.key.toLowerCase();
      if (key === 'q') { if (sprintMode === 'hold') releaseSprint(); return; }
      keys.delete(key);
    }

    function onMouseMove(event) {
      if (!pointerLocked || paused || inventoryOpen) return;
      yaw += event.movementX * (lookSensitivity * 0.55);
      pitch = clamp(pitch - event.movementY * (lookSensitivity * 0.55), -1.50, 1.50);
    }

    function tryAttackRemotePlayer() {
      if (!options.playerCombat || paused || inventoryOpen || dead) return false;
      const dir = getDirection();
      const origin = { x:camera.x, y:camera.y, z:camera.z };
      let nearest = null;
      let nearestAlong = 4.35;
      for (const entry of remotePlayers.values()) {
        if (entry.dead) continue;
        const hit = rayAabbHit(origin, dir,
          { x:entry.x-PLAYER_HITBOX.radius, y:entry.y+0.02, z:entry.z-PLAYER_HITBOX.radius },
          { x:entry.x+PLAYER_HITBOX.radius, y:entry.y+1.95, z:entry.z+PLAYER_HITBOX.radius });
        if (!hit || hit.distance < 0.15 || hit.distance > nearestAlong) continue;
        nearest = entry;
        nearestAlong = hit.distance;
      }
      if (!nearest) return false;
      const now = global.performance && global.performance.now ? global.performance.now() : Date.now();
      if (now - lastPlayerAttack < 420) return true;
      lastPlayerAttack = now;
      playerAttackStartedAt = now;
      playSound('swing', 0);
      const heldId = inventory[selectedSlot] && inventory[selectedSlot].count > 0 ? inventory[selectedSlot].id : 0;
      const damageByWeapon = { 25: 4, 26: 5, 27: 7, 58: 3, 59: 4, 60: 5, 147: 9, 148: 6 };
      const damageAmount = damageByWeapon[heldId] || 1;
      if (typeof options.onPlayerAttack === 'function') {
        try { options.onPlayerAttack({ id: nearest.id, name: nearest.name, damage: damageAmount, weapon: heldId }); }
        catch (error) { console.warn('[BoxCraft] Player attack callback failed.', error); }
      }
      showMessage('Hit ' + (nearest.name || 'player'));
      return true;
    }

    function handleRightClickUse(shiftDown) {
      const hit = raycast(5);
      if (hit && hit.id === 17) { openCraftingTable(); return; }
      if (hit && hit.id === 34) { openFurnace(); return; }
      if (hit && hit.id === 181 && !shiftDown) { openChest(hit); return; }
      if (hit && hit.id === 155 && !shiftDown) { igniteTnt(hit.x, hit.y, hit.z); return; }
      if (hit && hit.id === 154 && !shiftDown) {
        const held = inventory[selectedSlot];
        const cookedMap = { 22: 38, 23: 39, 24: 40 };
        if (held && held.count > 0 && cookedMap[held.id]) {
          const outId = cookedMap[held.id];
          removeSelectedItem();
          addItem(outId, 1);
          playSound('smelt', outId, { x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 });
          addXp(1);
          showMessage('Campfire cooked ' + (BLOCKS[outId]?.name || 'meat'));
          return;
        }
      }
      if (hit && !shiftDown &&
          [101, 104, 105, 110, 113, 131, 132, 133].includes(hit.id) &&
          interactEngineeringBlock()) return;
      const heldId = inventory[selectedSlot] && inventory[selectedSlot].count > 0 ? inventory[selectedSlot].id : 0;
      const offId = offhandSlot && offhandSlot.count > 0 ? offhandSlot.id : 0;
      if (heldId === 161 || offId === 161) {
        homeBeacon = { x: Math.floor(player.x), y: Math.floor(player.y), z: Math.floor(player.z) };
        scheduleSave();
        playSound('ui_click', 161);
        showMessage('Wayfinder pinned Home Beacon at ' + homeBeacon.x + ', ' + homeBeacon.y + ', ' + homeBeacon.z);
        return;
      }
      if (heldId === 153 || offId === 153) {
        spyglassMouseZoom = true;
        spyglassActive = true;
        playSound('spyglass', 153);
        showMessage('Spyglass zoom active');
        return;
      }
      if (heldId === 190) {
        if (!hasArrows()) { showMessage('Need Arrows to draw Bow'); return; }
        bowDrawn = true;
        bowDrawTime = 0;
        return;
      }
      if (heldId === 192 || offId === 192) {
        shieldGuarding = true;
        updateUI();
        return;
      }
      if (eatSelectedFood()) return;
      placeHeld = true;
      requestPlaceBlock();
    }

    function onMouseDown(event) {
      if (paused || inventoryOpen || dead) return;
      // Middle-click picks the looked-at block: in Survival it selects or
      // swaps an owned stack into the hotbar; in Creative it also spawns a stack.
      if (event.button === 1) {
        event.preventDefault();
        const hit = raycast(MAX_RAY_DISTANCE);
        if (!hit || !BLOCKS[hit.id]) { showMessage('No block to pick'); return; }
        let existing = inventory.findIndex((slot, index) => index < 9 && slot.id === hit.id && slot.count > 0);
        if (existing >= 0) {
          selectSlot(existing);
          showMessage('Picked ' + BLOCKS[hit.id].name);
          return;
        }
        existing = inventory.findIndex(slot => slot.id === hit.id && slot.count > 0);
        if (existing >= 9) {
          handleSlotDrop({ type: 'inventory', index: existing }, { type: 'inventory', index: selectedSlot });
          showMessage('Picked ' + BLOCKS[hit.id].name);
          return;
        }
        if (mode === 'creative') addCreativeItem(hit.id);
        else showMessage('No ' + BLOCKS[hit.id].name + ' in inventory');
        return;
      }
      if (!pointerLocked && !touchMode) {
        if (canvas.requestPointerLock) canvas.requestPointerLock();
        return;
      }
      ensureAudio();
      if (event.button === 0) {
        if (!tryAttackRemotePlayer()) beginBreaking();
      }
      if (event.button === 2) {
        handleRightClickUse(!!event.shiftKey || keys.has('shift'));
      }
    }

    function onMouseUp(event) {
      if (event.button === 0) stopBreaking();
      if (event.button === 2) releaseRightClick();
    }

    function onWheel(event) {
      if (inventoryOpen) return;
      selectSlot(selectedSlot + (event.deltaY > 0 ? 1 : -1));
    }

    function onPointerLockChange() { pointerLocked = document.pointerLockElement === canvas; }

    function onTouchLookStart(event) {
      if (touchMode) ensureAudio();
      if (!touchMode || event.target !== canvas || canvas.dataset.touchId != null) return;
      const touch = event.changedTouches && event.changedTouches[0];
      if (!touch) return;
      canvas.dataset.touchId = String(touch.identifier);
      canvas.dataset.touchX = String(touch.clientX);
      canvas.dataset.touchY = String(touch.clientY);
    }

    function onTouchLookMove(event) {
      if (!touchMode || canvas.dataset.touchX == null || inventoryOpen || paused) return;
      const id = Number(canvas.dataset.touchId);
      let touch = null;
      for (let i = 0; i < event.touches.length; i++) {
        if (event.touches[i].identifier === id) { touch = event.touches[i]; break; }
      }
      if (!touch) return;
      event.preventDefault();
      const oldX = Number(canvas.dataset.touchX), oldY = Number(canvas.dataset.touchY);
      yaw += (touch.clientX - oldX) * lookSensitivity;
      pitch = clamp(pitch - (touch.clientY - oldY) * lookSensitivity, -1.50, 1.50);
      canvas.dataset.touchX = String(touch.clientX);
      canvas.dataset.touchY = String(touch.clientY);
    }

    function onTouchLookEnd(event) {
      if (canvas.dataset.touchId == null) return;
      const id = Number(canvas.dataset.touchId);
      for (let i = 0; i < event.changedTouches.length; i++) {
        if (event.changedTouches[i].identifier === id) {
          delete canvas.dataset.touchId;
          delete canvas.dataset.touchX;
          delete canvas.dataset.touchY;
          break;
        }
      }
    }

    function bindEvents() {
      const offhandSlotElement = uiRoot && uiRoot.querySelector('#pc-offhand-slot');
      if (offhandSlotElement) listen(offhandSlotElement, 'click', () => {
        const selected = inventory[selectedSlot];
        inventory[selectedSlot] = { ...offhandSlot };
        offhandSlot = { ...selected };
        updateUI(); scheduleSave(); showMessage('Offhand swapped');
      });
      listen(global, 'keydown', onKeyDown);
      listen(global, 'keyup', onKeyUp);
      listen(canvas, 'mousemove', onMouseMove);
      listen(canvas, 'mousedown', onMouseDown);
      listen(global, 'mouseup', onMouseUp);
      listen(canvas, 'wheel', onWheel, { passive: true });
      listen(canvas, 'contextmenu', event => event.preventDefault());
      listen(document, 'pointerlockchange', onPointerLockChange);
      listen(canvas, 'touchstart', onTouchLookStart, { passive: true });
      listen(canvas, 'touchmove', onTouchLookMove, { passive: false });
      listen(canvas, 'touchend', onTouchLookEnd, { passive: true });
      listen(canvas, 'touchcancel', onTouchLookEnd, { passive: true });
      listen(global, 'pointerup', event => { const release = activeActionPointers.get(event.pointerId); if (release) release(event); });
      listen(global, 'pointercancel', event => { const release = activeActionPointers.get(event.pointerId); if (release) release(event); });
      listen(global, 'blur', () => { activeActionPointers.clear(); activeActionCounts.clear(); keys.clear(); sprintToggled = false; updateSprintButton(); stopBreaking(); placeHeld = false; placeQueued = false; placeRequestHit = null; placeDelayRemaining = 0; });
      listen(document, 'visibilitychange', () => {
        if (document.hidden) {
          activeActionPointers.clear(); activeActionCounts.clear(); keys.clear();
          sprintToggled = false; updateSprintButton();
          stopBreaking(); placeHeld = false; placeQueued = false;
          placeRequestHit = null; placeDelayRemaining = 0;
        }
        applyAudioBusGains();
      });
      listen(global, 'resize', () => { canvas.width = 0; });
    }

    function scheduleSave() {
      if (voidWorld) return;
      worldDirty = true;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { saveTimer = 0; save().catch(() => {}); }, 1800);
    }

    function getSaveData() {
      furnaceStates.set(activeFurnaceKey, furnaceState);
      return {
        version: VERSION,
        worldId: persistentWorldId,
        seed,
        seedDisplay,
        worldName: String(options.worldName || ("World " + seed)).slice(0,24),
        mode,
        savedAt: Date.now(),
        player: { x: player.x, y: player.y, z: player.z, yaw, pitch },
        health,
        hunger,
        xp,
        level,
        homeBeacon,
        worldTime,
        journey: { tracks: Object.fromEntries(Object.entries(journey.tracks).map(([key, track]) => [key, { ...track }])), visitedBiomes: journey.visitedBiomes.slice() },
        inventory,
        offhand: { ...offhandSlot },
        craftingGrid,
        equippedArmor,
        furnaceState,
        activeFurnaceKey,
        furnaces: Array.from(furnaceStates.entries()),
        chests: Array.from(chestStates.entries()),
        edits: Array.from(edits.entries())
      };
    }

    function openDatabase() {
      return new Promise(resolve => {
        if (!('indexedDB' in global)) return resolve(null);
        let request;
        try { request = global.indexedDB.open('PicoCraftWorlds', 1); }
        catch (_) { return resolve(null); }
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains('worlds')) db.createObjectStore('worlds', { keyPath: 'key' });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      });
    }

    const databasePromise = openDatabase();

    async function save() {
      if (voidWorld) { worldDirty = false; return true; }
      const data = getSaveData();
      let stored = false;

      // Write the small localStorage snapshot before yielding to IndexedDB.
      // This means pagehide/visibility saves still get a synchronous best-effort
      // write even if Brave closes or reloads the tab immediately afterwards.
      try {
        global.localStorage.setItem(worldStorageKey, JSON.stringify(data));
        stored = true;
      } catch (error) {
        // IndexedDB below may still have enough room to save the world.
      }

      try {
        const db = await databasePromise;
        if (db) {
          await new Promise((resolve, reject) => {
            const tx = db.transaction('worlds', 'readwrite');
            tx.objectStore('worlds').put({ key: databaseWorldKey, data });
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
            tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
          });
          stored = true;
        }
      } catch (error) {
        // The localStorage snapshot remains available as a fallback.
      }
      if (!stored) throw new Error('Could not save this world. Browser storage may be full or disabled.');
      // Maintain a lightweight index so the menus can list saved worlds.
      try {
        const indexKey = 'picocraft_saved_world_index_v1';
        const list = JSON.parse(global.localStorage.getItem(indexKey) || '[]');
        const indexId = persistentWorldId || ('legacy:' + seed);
        const worlds = Array.isArray(list)
          ? list.filter(w => String(w.id || ('legacy:' + w.seed)) !== indexId)
          : [];
        worlds.unshift({
          id: indexId,
          seed: String(seed),
          seedDisplay,
          name: data.worldName || ('World ' + seed),
          mode,
          updated: data.savedAt || Date.now()
        });
        global.localStorage.setItem(indexKey, JSON.stringify(worlds.slice(0, 40)));
      } catch (_) {}
      worldDirty = false;
      return true;
    }

    async function load() {
      if (voidWorld) return false;
      let data = null;
      try {
        const db = await databasePromise;
        if (db) {
          data = await new Promise(resolve => {
            const tx = db.transaction('worlds', 'readonly');
            const request = tx.objectStore('worlds').get(databaseWorldKey);
            request.onsuccess = () => resolve(request.result ? request.result.data : null);
            request.onerror = () => resolve(null);
          });
        }
      } catch (_) { data = null; }
      if (!data) {
        try {
          const raw = global.localStorage.getItem(worldStorageKey);
          if (raw) data = JSON.parse(raw);
        } catch (_) { data = null; }
      }
      if (!data || Number(data.seed) !== seed) return false;
      if (persistentWorldId && data.worldId !== persistentWorldId) return false;
      if (data.journey && typeof data.journey === 'object') {
        if (data.journey.tracks && typeof data.journey.tracks === 'object') {
          for (const key of Object.keys(JOURNEY_TRACK_DEFS)) {
            const saved = data.journey.tracks[key];
            if (!saved || typeof saved !== 'object') continue;
            journey.tracks[key].tier = clamp(Math.floor(Number(saved.tier) || 0), 0, 999);
            journey.tracks[key].progress = clamp(Math.floor(Number(saved.progress) || 0), 0, journeyGoal(key) - 1);
          }
        }
        journey.visitedBiomes = Array.isArray(data.journey.visitedBiomes)
          ? data.journey.visitedBiomes.filter(name => typeof name === 'string').slice(0, 48)
          : [];
      }
      if (!options.skipSavedEdits && Array.isArray(data.edits)) {
        edits.clear();
        for (const entry of data.edits) {
          if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') continue;
          const id = Number(entry[1]);
          const p = entry[0].split(',').map(Number);
          if (!Number.isInteger(id) || id < 0 || !BLOCKS[id] || p.length !== 3 ||
              !p.every(Number.isFinite) || p[1] < WORLD_MIN_Y || p[1] > WORLD_MAX_Y) continue;
          edits.set(entry[0], id);
          trackLocalLight(p[0], p[1], p[2], id);
          if (isWaterBlock(id)) {
            const p = entry[0].split(',').map(Number);
            queueWaterCell(p[0], p[1], p[2]);
          }
        }
        // Chunks may have been generated before IndexedDB finished loading.
        // Apply saved edits to those live chunks as well as future chunks.
        for (const [editKey, id] of edits) {
          const parts = editKey.split(',').map(Number);
          const x = parts[0], y = parts[1], z = parts[2];
          if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || y < WORLD_MIN_Y || y > WORLD_MAX_Y) continue;
          const chunk = chunks.get(key2(floorDiv(x, CHUNK_SIZE), floorDiv(z, CHUNK_SIZE)));
          if (chunk) {
            chunk.blocks[chunkIndex(mod(x, CHUNK_SIZE), y, mod(z, CHUNK_SIZE))] = id;
            trackLocalLight(x, y, z, id);
            markChunkMeshDirty(chunk);
          }
        }
      }
      if (Array.isArray(data.craftingGrid)) {
        data.craftingGrid.slice(0, 9).forEach((slot, i) => {
          if (slot && Number.isFinite(slot.id) && Number.isFinite(slot.count)) {
            const id = Math.floor(clamp(slot.id, 0, 255));
            craftingGrid[i] = { id: BLOCKS[id] ? id : 0, count: clamp(slot.count, 0, 64) };
          }
        });
      }
      if (data.equippedArmor && typeof data.equippedArmor === 'object') {
        for (const slotName of ['head','chest','legs','feet']) {
          const slot = data.equippedArmor[slotName];
          if (slot && Number.isFinite(slot.id) && Number.isFinite(slot.count)) equippedArmor[slotName] = { id: slot.id, count: clamp(slot.count, 0, 1) };
        }
      }
      if (data.furnaces && Array.isArray(data.furnaces)) {
        furnaceStates.clear();
        for (const entry of data.furnaces) {
          if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !entry[1]) continue;
          const saved = entry[1];
          const state = { input: { id: 0, count: 0 }, fuel: { id: 0, count: 0 }, output: { id: 0, count: 0 }, burnTime: 0, burnMax: 0, progress: 0 };
          for (const slotName of ['input','fuel','output']) {
            const slot = saved[slotName];
            if (slot && Number.isFinite(slot.id) && Number.isFinite(slot.count)) {
              const id = Math.floor(clamp(slot.id, 0, 255));
              state[slotName] = { id: BLOCKS[id] ? id : 0, count: clamp(slot.count, 0, 64) };
            }
          }
          state.burnTime = clamp(Number(saved.burnTime) || 0, 0, 60);
          state.burnMax = clamp(Number(saved.burnMax) || 0, 0, 60);
          state.progress = clamp(Number(saved.progress) || 0, 0, 8);
          furnaceStates.set(entry[0], state);
        }
      }
      if (data.furnaceState && typeof data.furnaceState === 'object') {
        for (const key of ['input','fuel','output']) {
          const slot = data.furnaceState[key];
          if (slot && Number.isFinite(slot.id) && Number.isFinite(slot.count)) {
            const id = Math.floor(clamp(slot.id, 0, 255));
            furnaceState[key] = { id: BLOCKS[id] ? id : 0, count: clamp(slot.count, 0, 64) };
          }
        }
        furnaceState.burnTime = clamp(Number(data.furnaceState.burnTime) || 0, 0, 60);
        furnaceState.burnMax = clamp(Number(data.furnaceState.burnMax) || 0, 0, 60);
        furnaceState.progress = clamp(Number(data.furnaceState.progress) || 0, 0, 8);
      }
      if (Array.isArray(data.chests)) {
        chestStates.clear();
        for (const entry of data.chests) {
          if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !Array.isArray(entry[1])) continue;
          const loadedSlots = Array.from({ length: 27 }, (_, idx) => {
            const sl = entry[1][idx];
            if (sl && Number.isFinite(sl.id) && Number.isFinite(sl.count)) {
              const sid = Math.floor(clamp(sl.id, 0, 255));
              return { id: BLOCKS[sid] ? sid : 0, count: clamp(sl.count, 0, 64) };
            }
            return { id: 0, count: 0 };
          });
          chestStates.set(entry[0], loadedSlots);
        }
      }
      activeFurnaceKey = typeof data.activeFurnaceKey === 'string' ? data.activeFurnaceKey : 'default';
      if (furnaceStates.has(activeFurnaceKey)) furnaceState = furnaceStates.get(activeFurnaceKey);
      else furnaceStates.set(activeFurnaceKey, furnaceState);
      // Existing saves may contain the old pre-filled hotbar. Clear it on load
      // so both Survival and Creative follow the new empty-inventory rule.
      clearPlayerInventory();
      if (data.player) {
        player.x = Number.isFinite(Number(data.player.x)) ? clamp(Number(data.player.x), -10000, 10000) : 0.5;
        player.z = Number.isFinite(Number(data.player.z)) ? clamp(Number(data.player.z), -10000, 10000) : 0.5;
        const savedY = Number(data.player.y);
        player.y = Number.isFinite(savedY)
          ? clamp(savedY, WORLD_MIN_Y + 1, WORLD_MAX_Y - player.height)
          : heightAt(Math.floor(player.x), Math.floor(player.z)) + 2;
        yaw = Number.isFinite(Number(data.player.yaw)) ? Number(data.player.yaw) : 0;
        pitch = clamp(Number.isFinite(Number(data.player.pitch)) ? Number(data.player.pitch) : -0.12, -1.5, 1.5);
      }
      health = clamp(Number(data.health) || 20, 0, 20);
      hunger = clamp(Number(data.hunger) || 20, 0, 20);
      xp = Math.max(0, Math.round(Number(data.xp) || 0));
      level = clamp(Math.floor(Number(data.level) || 0), 0, 999);
      homeBeacon = (data.homeBeacon && Number.isFinite(Number(data.homeBeacon.x)) && Number.isFinite(Number(data.homeBeacon.z)))
        ? { x: Math.round(Number(data.homeBeacon.x)), y: Math.round(Number(data.homeBeacon.y) || 64), z: Math.round(Number(data.homeBeacon.z)) }
        : null;
      if (Number.isFinite(Number(data.worldTime))) worldTime = ((Number(data.worldTime) % 1) + 1) % 1;
      if (mode === 'creative') {
        health = 20;
        hunger = 20;
        dead = false;
      }
      camera.x = player.x;
      camera.y = player.y + 1.62;
      camera.z = player.z;
      for (const chunk of chunks.values()) {
        markChunkMeshDirty(chunk);
      }
      worldDirty = false;
      updateUI();
      return true;
    }

    // The game is playable only after both local world data and WebGPU are ready.
    const worldReady = load().then(found => {
      if (!found) {
        player.y = voidWorld ? 20 : heightAt(0, 0) + 2;
        camera.y = player.y + 1.62;
      }
      prepareVisibleChunks();
      liftPlayerOutOfBlocks();
      if (!voidWorld) spawnAnimals();
      else animals.length = 0;
      updateUI();
      return true;
    }).catch(error => {
      console.warn('[BoxCraft] World load failed; starting a fresh world.', error);
      player.y = voidWorld ? 20 : heightAt(0, 0) + 2;
      camera.y = player.y + 1.62;
      prepareVisibleChunks();
      if (!voidWorld) spawnAnimals();
      else animals.length = 0;
      return true;
    });
    const ready = Promise.all([worldReady, rendererReady]).then(() => true);

    function setQABotActor(pose) {
      if (!threeRenderer || typeof threeRenderer.setGeometryLayer !== 'function') return false;
      if (!pose || pose.visible === false) {
        threeRenderer.setGeometryLayer('picocraft-qa-bot', [], [], []);
        return true;
      }
      const px=Number(pose.x), py=Number(pose.y), pz=Number(pose.z), yawValue=Number(pose.yaw)||0;
      if (![px,py,pz,yawValue].every(Number.isFinite)) return false;
      const positions=[], colors=[];
      const faces=[[0,1,3,0,3,2],[4,6,7,4,7,5],[0,4,5,0,5,1],[2,3,7,2,7,6],[0,2,6,0,6,4],[1,5,7,1,7,3]];
      const addBox=(cx,cy,cz,sx,sy,sz)=>{
        const x0=cx-sx/2,x1=cx+sx/2,y0=cy-sy/2,y1=cy+sy/2,z0=cz-sz/2,z1=cz+sz/2;
        const corners=[[x0,y0,z0],[x1,y0,z0],[x0,y1,z0],[x1,y1,z0],[x0,y0,z1],[x1,y0,z1],[x0,y1,z1],[x1,y1,z1]];
        for(const face of faces) for(const index of face){
          const point=corners[index],lx=point[0],lz=point[2];
          positions.push(px+lx*Math.cos(yawValue)+lz*Math.sin(yawValue),py+point[1],pz-lx*Math.sin(yawValue)+lz*Math.cos(yawValue));
          colors.push(1,1,1);
        }
      };
      const walk=clamp(Number(pose.walk)||0,-1,1), swing=Math.sin(Number(pose.animationTime)||0)*0.18*Math.abs(walk);
      addBox(0,1.12,0,.52,.70,.30);
      addBox(0,1.68,0,.46,.46,.46);
      addBox(-.36,1.12+swing,0,.18,.66,.18);
      addBox(.36,1.12-swing,0,.18,.66,.18);
      addBox(-.14,.40-swing,0,.22,.72,.24);
      addBox(.14,.40+swing,0,.22,.72,.24);
      threeRenderer.setGeometryLayer('picocraft-qa-bot',positions,colors,[]);
      return true;
    }

    function getState() {
      return {
        version: VERSION,
        seed: seedDisplay,
        ready: true,
        renderingBackend,
        worldTime,
        mode,
        paused,
        inventoryOpen,
        dead,
        health,
        hunger,
        fly,
        biome: voidWorld ? 'Void Arena' : biomeLabel(biomeAtPlayer(player.x, player.y, player.z)),
        player: { x: player.x, y: player.y, z: player.z, yaw, pitch },
        selectedSlot,
        offhand: { ...offhandSlot },
        inventory: inventory.map(slot => ({ id: slot.id, count: slot.count })),
        craftingGrid: craftingGrid.map(slot => ({ id: slot.id, count: slot.count })),
        equippedArmor: Object.fromEntries(Object.entries(equippedArmor).map(([key, slot]) => [key, { ...slot }])),
        furnace: { input: { ...furnaceState.input }, fuel: { ...furnaceState.fuel }, output: { ...furnaceState.output }, progress: furnaceState.progress, burnTime: furnaceState.burnTime }
      };
    }

    function stop() {
      if (!running) return;
      running = false;
      modRegistryLocked = false;
      modEventListeners.clear();
      if (animationFrame) global.cancelAnimationFrame(animationFrame);
      if (saveTimer) clearTimeout(saveTimer);
      save().catch(() => {});
      if (document.pointerLockElement === canvas && document.exitPointerLock) document.exitPointerLock();
      eventHandlers.forEach(remove => { try { remove(); } catch (_) {} });
      threeRendererDisposed = true;
      if (threeRenderer) {
        try { threeRenderer.setGeometryLayer('picocraft-qa-bot', [], [], []); } catch (_) {}
        try { threeRenderer.dispose(); } catch (_) {}
        shaderModRuntime = null;
        threeRenderer = null;
      }
      chunks.clear();
      chunkGenerationQueue.length = 0;
      nameTagLayer.remove();
      heldItemOverlay.remove();
      itemDrops.length = 0;
      if (audioContext && audioContext.state !== 'closed') audioContext.close().catch(() => {});
      if (uiRoot && uiRoot.parentNode) uiRoot.parentNode.removeChild(uiRoot);
      const defaultStyle = document.getElementById('pc-engine-default-style');
      if (defaultStyle) defaultStyle.remove();
    }

    addUI();
    bindEvents();
    prepareVisibleChunks();
    animationFrame = global.requestAnimationFrame(frame);

    const api = {
      version: VERSION,
      ready,
      save,
      stop,
      toggleInventory,
      openCraftingTable,
      openFurnace,
      setPaused,
      getState,
      getModContentSummary() {
        return {
          abiVersion: 3,
          registeredEntityTypes: activeModEntities.length,
          registeredStructures: activeModStructures.length,
          registeredBiomes: activeModBiomes.length,
          registeredTerrainModifiers: activeModTerrainModifiers.length,
          spawnedModEntities: animals.reduce((count,animal)=>count+(animal.modEntity?1:0),0),
          activeModIds: Array.from(activeModIds)
        };
      },
      events: Object.freeze({ on: subscribeModEvent, names: MOD_EVENT_NAMES.slice() }),
      setQABotActor,
      setRemotePlayers,
      setRemoteItemDrop,
      removeItemDrop,
      confirmItemPickup,
      denyItemPickup,
      playSoundEffect(kind, blockId) { ensureAudio(); playSound(kind, blockId || 0); },
      removeRemotePlayer,
      applyRemoteBlock,
      getStats: () => ({
        fps, health, hunger, mode,
        renderingBackend,
        renderer: 'Three.js r187 WebGPU', worldTime,
        biome: voidWorld ? 'Void Arena' : biomeLabel(biomeAtPlayer(player.x, player.y, player.z)),
        x: player.x, y: player.y, z: player.z,
        renderDistance, fogMode, textureFilter, brightnessMode, colorProfile, renderScale: Math.round(renderScale * 100),
        sprintMode, sprinting: isSprinting(), hudPosition,
        shaderEffects: { ...shaderEffectsState },
        shaderMods: shaderModRuntime ? shaderModRuntime.getStats() : { status: 'initializing' },
        loadedChunks: chunks.size,
        pendingGeneration: chunkGenerationQueue.length,
        pendingMeshes: Array.from(chunks.values()).filter(chunk => chunk.generationComplete && (chunk.needsMesh || chunk.meshBuild)).length,
        activeWaterCells: waterFrontier.size,
        activeAnimals: animals.length,
        remotePlayers: remotePlayers.size,
        itemDrops: itemDrops.length,
        engineErrors: engineErrorCount,
        lastEngineError: lastEngineError ? { stage: lastEngineError.stage, message: lastEngineError.message } : null,
        extensions: { ...extensionInfo }, webgpuDevice: threeRenderer ? threeRenderer.getDeviceInfo() : { backend: 'WebGPU', status: 'initializing' }, gpuTimeMs
      }),
      setInputMode(nextMode) {
        return applyInputMode(nextMode);
      },
      cycleCameraView,
      toggleDiagnostics,
      runDiagnostics: runLocalDiagnostics,
      loadResourcePack: applyResourcePack,
      shaderMods: Object.freeze({
        register(definition) { if (!shaderModRuntime) throw new Error('Shader mod runtime is not ready.'); return shaderModRuntime.register(definition); },
        attachMaterial(mesh, materialId) { return shaderModRuntime ? shaderModRuntime.attachMaterial(mesh, materialId) : false; },
        getScene() { return threeRenderer ? threeRenderer.scene : null; },
        remove(id) { return shaderModRuntime ? shaderModRuntime.remove(id) : false; },
        setEffectEnabled(id, enabled) { return shaderModRuntime ? shaderModRuntime.setEffectEnabled(id, enabled) : false; },
        validateWGSL(source) { return shaderModRuntime ? shaderModRuntime.validateWGSL(source) : Promise.reject(new Error('Shader mod runtime is not ready.')); },
        getStats() { return shaderModRuntime ? shaderModRuntime.getStats() : { status: 'initializing' }; }
      }),
      setGraphicsSettings(nextSettings) {
        if (!nextSettings || typeof nextSettings !== 'object') return false;
        if (Number.isFinite(Number(nextSettings.renderDistance))) renderDistance = clamp(Number(nextSettings.renderDistance), 1, 16);
        if (['off', 'light', 'balanced', 'dense'].includes(nextSettings.fogMode)) fogMode = nextSettings.fogMode;
        if (nextSettings.textureFilter === 'pixel') {
          textureFilter = 'pixel';
          applyBlockTextureFilter('pixel');
        }
        if (['adaptive', 'balanced', 'darker'].includes(nextSettings.brightnessMode)) brightnessMode = nextSettings.brightnessMode;
        if (['natural', 'muted', 'vibrant'].includes(nextSettings.colorProfile)) colorProfile = nextSettings.colorProfile;
        if (Number.isFinite(Number(nextSettings.renderScale))) renderScale = clamp(Number(nextSettings.renderScale), 65, 115) / 100;
        if (Number.isFinite(Number(nextSettings.fieldOfView))) fieldOfView = clamp(Number(nextSettings.fieldOfView), 60, 100);
        if (Number.isFinite(Number(nextSettings.lookSensitivity))) lookSensitivity = clamp(Number(nextSettings.lookSensitivity), 1, 12) / 1000;
        if (HUD_POSITIONS.includes(nextSettings.hudPosition) && (nextSettings.hudPosition !== hudPosition || nextSettings.resetHudPosition === true)) applyHudPosition(nextSettings.hudPosition, nextSettings.resetHudPosition === true);
        if (['hold', 'toggle'].includes(nextSettings.sprintMode) && nextSettings.sprintMode !== sprintMode) {
          sprintMode = nextSettings.sprintMode;
          sprintToggled = false;
          keys.delete('q');
          updateSprintButton();
        }
        const shaderUpdate = {};
        for (const key of ['waterWaves', 'waterShimmer', 'colorGrading', 'warmLighting', 'terrainDither', 'waterTint']) {
          if (typeof nextSettings[key] === 'boolean') shaderUpdate[key] = nextSettings[key];
        }
        Object.assign(shaderEffectsState, shaderUpdate);
        if (threeRenderer && Object.keys(shaderUpdate).length) threeRenderer.setEffects(shaderUpdate);
        prepareVisibleChunks();
        return true;
      },
      setMode(nextMode) {
        mode = nextMode === 'creative' ? 'creative' : 'survival';
        fly = mode === 'creative';
        clearPlayerInventory();
        if (mode === 'creative') {
          health = 20;
          hunger = 20;
          dead = false;
          verticalVelocity = 0;
          onGround = false;
        } else {
          fly = false;
          verticalVelocity = 0;
          liftPlayerOutOfBlocks();
          onGround = hasGroundSupport();
        }
        const creativeTab = uiRoot && uiRoot.querySelector('[data-pc-tab="creative"]');
        if (creativeTab) creativeTab.style.display = mode === 'creative' ? '' : 'none';
        if (touchControls) {
          touchControls.dataset.mode = mode;
          const flyButton = touchControls.querySelector('[data-action="fly"]');
          if (flyButton) flyButton.style.display = mode === 'creative' ? '' : 'none';
        }
        if (mode === 'creative' && inventoryOpen) setInventoryTab('creative');
        else if (inventoryOpen) setInventoryTab('inventory');
        updateUI();
        if (inventoryOpen && !furnaceOpen) populateRecipes();
        scheduleSave();
      },
      setSelectedSlot: selectSlot,
      dropSelectedItem,
      addItem,
      removeItems,
      countItems,
      canAddItem,
      canAddItems,
      clearInventory,
      damagePlayer: damage,
      tryAttackRemotePlayer,
      teleport(x, y, z) {
        player.x = Number(x) || 0.5;
        player.y = Number(y) || 2;
        player.z = Number(z) || 0.5;
        verticalVelocity = 0;
        liftPlayerOutOfBlocks();
        camera.x = player.x;
        camera.y = player.y + 1.62;
        camera.z = player.z;
        updateUI();
        scheduleSave();
      },
      setFacing(nextYaw, nextPitch) {
        if (Number.isFinite(Number(nextYaw))) yaw = Number(nextYaw);
        if (Number.isFinite(Number(nextPitch))) pitch = clamp(Number(nextPitch), -1.45, 1.45);
        updateUI();
      },
      eatSelectedFood,
      showMessage,
      setSoundEnabled(value) { soundEnabled = !!value; applyAudioBusGains(); },
      setAudioSettings(nextAudio) {
        if (!nextAudio || typeof nextAudio !== 'object') return false;
        if (typeof nextAudio.soundEnabled === 'boolean') soundEnabled = nextAudio.soundEnabled;
        if (Number.isFinite(Number(nextAudio.masterVolume))) masterVolume = clamp(Number(nextAudio.masterVolume) / (Number(nextAudio.masterVolume) > 1 ? 100 : 1), 0, 1);
        if (Number.isFinite(Number(nextAudio.sfxVolume))) sfxVolume = clamp(Number(nextAudio.sfxVolume) / (Number(nextAudio.sfxVolume) > 1 ? 100 : 1), 0, 1);
        if (Number.isFinite(Number(nextAudio.ambienceVolume))) ambienceVolume = clamp(Number(nextAudio.ambienceVolume) / (Number(nextAudio.ambienceVolume) > 1 ? 100 : 1), 0, 1);
        if (Number.isFinite(Number(nextAudio.musicVolume))) musicVolume = clamp(Number(nextAudio.musicVolume) / (Number(nextAudio.musicVolume) > 1 ? 100 : 1), 0, 1);
        applyAudioBusGains();
        return true;
      },
      setCreativeInventory() { clearPlayerInventory(); updateUI(); },
      getWorldBlock: getBlock,
      setWorldBlock: setBlock,
      isVoidWorld: voidWorld,
      respawnAt(x, y, z) {
        health = 20;
        hunger = 20;
        dead = false;
        player.x = Number.isFinite(Number(x)) ? Number(x) : 0.5;
        player.y = Number.isFinite(Number(y)) ? Number(y) : 20;
        player.z = Number.isFinite(Number(z)) ? Number(z) : 0.5;
        verticalVelocity = 0;
        lastHungerTick = 0;
        liftPlayerOutOfBlocks();
        camera.x = player.x;
        camera.y = player.y + 1.62;
        camera.z = player.z;
        showMessage('Respawned');
        updateUI();
        return true;
      },
      setWorldTime(value) {
        const time = Number(value);
        if (!Number.isFinite(time)) return false;
        worldTime = ((time % 1) + 1) % 1;
        updateUI();
        return true;
      }
    };

    for (const mod of registeredMods.values()) {
      if (!activeModIds.has(mod.id)) continue;
      if (mod.onWorldReady) ready.then(() => {
        try { mod.onWorldReady(api); }
        catch (error) { console.error('[BoxCraft mod:' + mod.id + '] onWorldReady failed:', error); }
      });
    }
    ready.then(() => {
      if (running) emitModEvent('world.ready', { version: VERSION, worldType: voidWorld ? 'void' : 'normal' });
    }).catch(() => {});
    return api;
  }

  function inspectGraphicsSupport() {
    const secureContext = typeof global.isSecureContext === 'boolean' ? global.isSecureContext : false;
    const webgpu = !!(global.navigator && global.navigator.gpu);
    return {
      secureContext,
      webgpu,
      renderer: 'Three.js r187 WebGPU',
      noFallback: true,
      ready: secureContext && webgpu,
      message: !secureContext
        ? 'Trusted HTTPS is required for WebGPU on this device.'
        : !webgpu
          ? 'This browser or GPU does not expose WebGPU.'
          : 'WebGPU is available; renderer initialization will verify the backend.'
    };
  }

  const BoxCraftApi = {
    version: VERSION,
    modApiVersion: 3,
    modAbiVersion: 3,
    create,
    inspectGraphicsSupport,
    registerMod,
    loadMod,
    getMods() {
      return Array.from(registeredMods.values(), mod => ({
        id:mod.id,name:mod.name,version:mod.version,
        blocks:mod.blocks.map(block=>({...block})),
        recipes:mod.recipes.length,worldFeatures:mod.worldFeatures.length,
        entities:(mod.entities||[]).length,structures:(mod.structures||[]).length,
        biomes:(mod.biomes||[]).length,terrainModifiers:(mod.terrainModifiers||[]).length
      }));
    }
  };
  global.BoxCraft = BoxCraftApi;
  global.PicoCraft = BoxCraftApi;
})(typeof window !== 'undefined' ? window : globalThis);
