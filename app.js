"use strict";

// UPDATE ID: 10.1.7-browser-navigation-fix-1. Keep aligned with index.html cache keys.

// WebGPU needs a secure context. HTTPS qualifies, and so do http://localhost and
// http://127.0.0.1 (browsers treat loopback as secure), which is how win.py runs on a PC.
// Opening index.html straight from disk (file://) does not work: the ES-module renderer is blocked.
if (location.protocol === "file:" || !window.isSecureContext) {
  document.body.innerHTML = '<main style="max-width:620px;margin:12vh auto;padding:28px;font:16px system-ui;color:#eaf4ff;background:#101b2b;border-radius:18px"><h1>BoxCraft needs to be served</h1><p>Do not double-click index.html. Run <code>python win.py</code> in this folder and open <b>http://127.0.0.1:8000</b>. On other devices use trusted HTTPS.</p></main>';
  throw new Error("BoxCraft requires a secure context (current protocol: " + location.protocol + ").");
}

const $ = id => document.getElementById(id);

// Defaults optimized for low-end devices (Chromebooks, integrated GPUs).
function isLowEndDevice() {
  const hc = Number(window.navigator && window.navigator.hardwareConcurrency) || 0;
  const dpr = Number(window.devicePixelRatio || 1);
  return hc <= 2 || dpr >= 2.5;
}

let currentScreen = "homeScreen";
let selectedMode = "creative";
let homeWorldMood = "forest";
let picoGame = null;
let worldEngineReady = false;
let worldName = "My BoxCraft World";
let paused = false;
let inGameSettingsReturn = false;
let activeMinigame = null;
let minigameTimer = null;
let minigameStartedAt = 0;
let minigameEnded = false;
let minigameWorldReady = false;
let matchRemotePlayers = new Map();
let pendingMatchBlockEdits = [];

// =====================================================
// SAVED WORLD LIBRARY (device-local)
// =====================================================
const SAVED_WORLD_INDEX_KEY = "picocraft_saved_world_index_v1";
let homeContinueWorldId = "";
function readSavedWorlds() {
  const found = new Map();
  const addWorld = world => {
    if (!world || world.seed == null) return;
    const id = String(world.id || ("legacy:" + world.seed));
    found.set(id, {
      ...world,
      id,
      seed: String(world.seed),
      name: String(world.name || ("World " + world.seed)),
      mode: world.mode === "creative" ? "creative" : "survival"
    });
  };
  try {
    const index = JSON.parse(localStorage.getItem(SAVED_WORLD_INDEX_KEY) || "[]");
    if (Array.isArray(index)) for (const world of index) addWorld(world);
  } catch (_) {}
  // Discover saves written before the library index and unique IDs existed.
  try {
    for (let i=0; i<localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("picocraft-world-")) continue;
      try {
        const data = JSON.parse(localStorage.getItem(key) || "null");
        if (!data || data.seed == null) continue;
        const seed = String(data.seed);
        const id = data.worldId || (key.startsWith("picocraft-world-id-")
          ? key.slice("picocraft-world-id-".length)
          : "legacy:" + seed);
        if (!found.has(String(id))) addWorld({
          id,
          seed,
          seedDisplay: data.seedDisplay || seed,
          name: data.worldName,
          mode: data.mode,
          updated: data.savedAt || 0
        });
      } catch (_) {}
    }
  } catch (_) {}
  return Array.from(found.values()).sort((a,b)=>(Number(b.updated)||0)-(Number(a.updated)||0));
}
function fillSavedWorldSelect(select, selectedValue="") {
  if (!select) return;
  const first = select.options[0] ? select.options[0].textContent : "Create a new world…";
  select.innerHTML = "";
  const blank = document.createElement("option"); blank.value=""; blank.textContent=first; select.appendChild(blank);
  for (const w of readSavedWorlds()) {
    const option=document.createElement("option"); option.value=String(w.id);
    option.textContent=(w.name || ("World " + w.seed)) + " · " + String(w.mode || "survival").toUpperCase();
    select.appendChild(option);
  }
  select.value=selectedValue;
}
function refreshSavedWorldLists() {
  fillSavedWorldSelect($("worldRoomSavedSelect"), $("worldRoomSavedSelect")?.value || "");
  renderSavedWorldLibrary();
  renderHomeContinueWorld();
}
function findSavedWorld(id) { return readSavedWorlds().find(w=>String(w.id)===String(id)) || null; }
function readSavedWorldData(world) {
  if (!world) return null;
  const keys = world.id.startsWith("legacy:")
    ? ["picocraft-world-" + world.seed]
    : ["picocraft-world-id-" + world.id, "picocraft-world-" + world.seed];
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
  }
  return null;
}
function renderSavedWorldLibrary() {
  const list = $("savedWorldList");
  if (!list) return;
  list.replaceChildren();
  const worlds = readSavedWorlds();
  if (!worlds.length) {
    const empty = document.createElement("div");
    empty.className = "world-library-empty";
    const title = document.createElement("strong");
    title.textContent = "Your next adventure starts here";
    const detail = document.createElement("p");
    detail.textContent = "Create a world to see it appear in your library.";
    empty.append(title, detail);
    list.appendChild(empty);
    return;
  }
  for (const world of worlds) {
    const card = document.createElement("article");
    card.className = "saved-world-card";
    const details = document.createElement("div");
    details.className = "saved-world-details";
    const name = document.createElement("h2");
    name.textContent = world.name;
    const meta = document.createElement("p");
    meta.textContent = world.mode.toUpperCase() + " · Seed " + String(world.seedDisplay || world.seed);
    const date = document.createElement("small");
    date.textContent = world.updated ? "Last played " + new Date(Number(world.updated)).toLocaleDateString() : "Saved world";
    details.append(name, meta, date);
    const load = document.createElement("button");
    load.className = "primary";
    load.type = "button";
    load.textContent = "Load world";
    load.addEventListener("click", () => startGame(null, world.id));
    card.append(details, load);
    list.appendChild(card);
  }
}
function renderHomeContinueWorld() {
  const button = $("homeContinueWorld");
  const name = $("homeContinueWorldName");
  const metadata = $("homeContinueWorldMeta");
  if (!button || !name || !metadata) return;

  const worlds = readSavedWorlds();
  const latest = worlds[0];
  const worldCount = $("homeWorldCount");
  const latestWorld = $("homeLatestWorld");
  if (worldCount) worldCount.textContent = String(worlds.length);
  if (latestWorld) latestWorld.textContent = latest ? latest.name : "No save yet";
  homeContinueWorldId = latest ? latest.id : "";
  button.hidden = !latest;
  if (!latest) return;

  name.textContent = latest.name;
  metadata.textContent = latest.mode.toUpperCase() + " · Seed " + String(latest.seedDisplay || latest.seed);
  button.setAttribute("aria-label", "Continue " + latest.name + ", " + latest.mode + " world");
}
$("createNewWorld").addEventListener("click", () => {
  $("worldName").value = "My BoxCraft World";
  $("worldSeed").value = makeRandomWorldSeed();
  selectedMode = "creative";
  updateModeCards();
  openMenu("createWorldScreen");
});
$("backToWorlds").addEventListener("click", () => openMenu("playScreen"));
$("refreshSingleSaves").addEventListener("click",refreshSavedWorldLists);
$("refreshMultiSaves").addEventListener("click",refreshSavedWorldLists);
refreshSavedWorldLists();

// Stable, shareable numeric or text seeds. Existing saved-world seed values remain
// unchanged; Random simply assigns a new seed before the next world is created.
function makeRandomWorldSeed() {
  const values = new Uint32Array(1);
  if (window.crypto && typeof window.crypto.getRandomValues === "function") {
    window.crypto.getRandomValues(values);
  } else {
    values[0] = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  }
  return String((values[0] % 2147483646) + 1);
}
function makeWorldId() {
  const bytes = new Uint8Array(16);
  if (window.crypto && typeof window.crypto.getRandomValues === "function") {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return "world-" + Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}
async function copyWorldSeed(inputId) {
  const input = $(inputId);
  if (!input) return false;
  const value = String(input.value || "").trim();
  if (!value) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
    } else {
      input.focus();
      input.select();
      if (!document.execCommand("copy")) throw new Error("Copy command rejected.");
    }
    showToast("World seed copied.");
    return true;
  } catch (_) {
    input.focus();
    input.select();
    showToast("Select the seed and copy it manually.");
    return false;
  }
}
$("worldSeedRandom").addEventListener("click", () => {
  $("worldSeed").value = makeRandomWorldSeed();
});
$("worldSeedCopy").addEventListener("click", () => copyWorldSeed("worldSeed"));
$("worldRoomSeedRandom").addEventListener("click", () => {
  if (!$("worldRoomSeed").disabled) $("worldRoomSeed").value = makeRandomWorldSeed();
});
$("worldRoomSeedCopy").addEventListener("click", () => copyWorldSeed("worldRoomSeed"));

// =====================================================
// SCREEN NAVIGATION
// =====================================================

function setScreen(id) {
  document.querySelectorAll(".screen").forEach(screen => {
    screen.classList.toggle("active", screen.id === id);
  });

  currentScreen = id;
}

function openMenu(id) {
  if (picoGame) {
    showToast("Exit your current world before opening the menu.");
    return;
  }

  setScreen(id);
  if (id === "playScreen") refreshSavedWorldLists();
}

document.querySelectorAll("[data-home]").forEach(button => {
  button.addEventListener("click", () => {
    if (inGameSettingsReturn && currentScreen === "settingsScreen" && picoGame) {
      inGameSettingsReturn = false;
      setScreen("gameScreen");
      $("pauseOverlay").classList.add("open");
      return;
    }
    openMenu("homeScreen");
  });
});

$("navPlay").addEventListener("click", () => openMenu("playScreen"));
$("heroPlay").addEventListener("click", () => openMenu("playScreen"));
$("navMulti").addEventListener("click", () => openMenu("multiScreen"));
$("navMinecraftPlayers").addEventListener("click", openMinecraftPlayers);
$("backFromMinecraftPlayers").addEventListener("click", () => openMenu("homeScreen"));
$("refreshMinecraftWorlds").addEventListener("click", requestMinecraftWorldList);
$("minecraftPlayersConnectionSettings").addEventListener("click", () => openMenu("multiScreen"));
$("navMini").addEventListener("click", () => openMenu("miniScreen"));
$("heroMini").addEventListener("click", () => openMenu("miniScreen"));
$("navSettings").addEventListener("click", () => openMenu("settingsScreen"));

// Third-party Java players have their own connection/instructions page.
$("openThirdParty").addEventListener("click", () => {
  const field = $("thirdPartyAddress");
  if (field && !field.value.trim()) {
    field.value = (location.hostname || "192.168.4.1") + ":25565";
  }
  openMenu("thirdPartyScreen");
});
$("backToMulti").addEventListener("click", () => openMenu("multiScreen"));

function getThirdPartyAddress() {
  const field = $("thirdPartyAddress");
  return field ? field.value.trim().replace(/^minecraft:\/\//i, "") : "";
}

$("copyThirdPartyAddress").addEventListener("click", async () => {
  const value = getThirdPartyAddress();
  const status = $("thirdPartyCopyStatus");
  if (!value) {
    status.textContent = "Enter a reachable server address first.";
    $("thirdPartyAddress").focus();
    return;
  }
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
    } else {
      const temporary = document.createElement("textarea");
      temporary.value = value;
      temporary.style.position = "fixed";
      temporary.style.opacity = "0";
      document.body.appendChild(temporary);
      temporary.select();
      if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
      temporary.remove();
    }
    status.textContent = "Copied: " + value;
  } catch (_) {
    status.textContent = "Copy failed. Select the address and copy it manually.";
  }
});


// Default to the host serving BoxCraft; change this field when sharing a public DNS/IP.
const initialThirdPartyAddress = $("thirdPartyAddress");
if (initialThirdPartyAddress && !initialThirdPartyAddress.value) {
  initialThirdPartyAddress.value = (location.hostname || "192.168.4.1") + ":25565";
}

const CONTENT_LOADOUT_KEY = "picocraft_content_loadout_v2";
const LEGACY_CONTENT_LOADOUT_KEY = "picocraft_content_loadout_v1";
const MOD_ENTRYPOINTS = {
  "wild-garden": "./mods/wild-garden.js",
  "forest-life": "./mods/forest-life.js",
  "stoneworks": "./mods/stoneworks.js"
};
let customContentPackFiles = null;
function readContentLoadout() {
  const enabledMods = [
    $("homeModWildGarden")?.checked ? "wild-garden" : null,
    $("homeModForestLife")?.checked ? "forest-life" : null,
    $("homeModStoneworks")?.checked ? "stoneworks" : null
  ].filter(Boolean);
  let pack = $("homeTexturePack")?.value || "sunlit";
  if (pack === "custom" && !customContentPackFiles) pack = "classic";
  return { enabledMods, pack };
}
function saveContentLoadout() {
  const value=readContentLoadout();
  try { localStorage.setItem(CONTENT_LOADOUT_KEY,JSON.stringify({enabledMods:value.enabledMods,pack:value.pack})); } catch (_) {}
  const status=$("homeContentStatus");
  const packNames={
    classic:"Classic textures",
    lush:"Lush Worlds textures",
    sunlit:"Sunlit Storybook textures",
    deepstone:"Deepstone textures",
    voidglass:"Voidglass textures",
    custom:"Custom resource pack"
  };
  if(status) status.textContent = value.enabledMods.length+" mods enabled · "+(packNames[value.pack]||value.pack+" resource pack");
}
function initContentLoadout() {
  let saved={};
  try {
    const current = localStorage.getItem(CONTENT_LOADOUT_KEY);
    if (current) {
      saved = JSON.parse(current);
    } else {
      saved = JSON.parse(localStorage.getItem(LEGACY_CONTENT_LOADOUT_KEY) || "{}");
          if (!["lush","sunlit","deepstone","voidglass"].includes(saved.pack)) saved.pack = "sunlit";
    }
  } catch (_) {}
  const enabled=Array.isArray(saved.enabledMods)?saved.enabledMods:["wild-garden","stoneworks"];
  $("homeModWildGarden").checked=enabled.includes("wild-garden");
  $("homeModForestLife").checked=enabled.includes("forest-life");
  $("homeModStoneworks").checked=enabled.includes("stoneworks");
  $("homeTexturePack").value=["classic","lush","sunlit","deepstone","voidglass"].includes(saved.pack)?saved.pack:"classic";
  for(const id of ["homeModWildGarden","homeModForestLife","homeModStoneworks","homeTexturePack"]){
    $(id).addEventListener("change",saveContentLoadout);
  }
  const packPreview = $("homePackPreview");
  const syncPackPreview = () => {
    if (!packPreview) return;
    const selected = $("homeTexturePack").value;
    packPreview.querySelectorAll("[data-pack]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.pack === selected));
    });
  };
  if (packPreview) {
    packPreview.querySelectorAll("[data-pack]").forEach(button => {
      button.addEventListener("click", () => {
        $("homeTexturePack").value = button.dataset.pack;
        syncPackPreview();
        saveContentLoadout();
      });
    });
  }
  $("homeTexturePack").addEventListener("change",syncPackPreview);
  syncPackPreview();
  $("homeCustomResourcePack").addEventListener("change",event=>{
    customContentPackFiles=Array.from(event.target.files||[]);
    if(customContentPackFiles.length){
      $("homeTexturePack").value="custom";
      $("homeContentStatus").textContent="Custom pack selected · "+customContentPackFiles.length+" files";
      try{localStorage.setItem(CONTENT_LOADOUT_KEY,JSON.stringify({...readContentLoadout(),pack:"custom"}));}catch(_){}
    }
  });
  $("homeClearCustomPack").addEventListener("click",()=>{
    customContentPackFiles=null;
    $("homeCustomResourcePack").value="";
    $("homeTexturePack").value="classic";
    saveContentLoadout();
  });
  saveContentLoadout();
}
async function applyBundledContentPack(game,packId) {
  if(!game || !game.loadResourcePack || packId==="classic")return null;
  if(packId==="custom"){
    if(!customContentPackFiles || !customContentPackFiles.length)throw new Error("Choose a custom resource pack folder first.");
    return game.loadResourcePack(customContentPackFiles);
  }
  if(!["lush","sunlit","deepstone"].includes(packId))throw new Error("Unknown resource pack: "+packId);
  const root="./resource-packs/"+packId+"/";
  const manifestResponse=await fetch(root+"manifest.json");
  if(!manifestResponse.ok){
    if(manifestResponse.status===404)return null;
    throw new Error("Could not load the "+packId+" resource pack manifest.");
  }
  const manifestText=await manifestResponse.text();
  const manifest=JSON.parse(manifestText);
  const files=[new File([manifestText],"manifest.json",{type:"application/json"})];
  for(const relativePath of Object.values(manifest.textures||{})){
    const response=await fetch(root+relativePath);
    if(!response.ok)throw new Error("Missing texture: "+relativePath);
    const data=await response.text();
    const name=String(relativePath).split("/").pop();
    files.push(new File([data],name,{type:name.toLowerCase().endsWith(".svg")?"image/svg+xml":"text/plain"}));
  }
  return game.loadResourcePack(files);
}
initContentLoadout();

function refreshGraphicsInfo() {
  const status = $("graphicsStatus");
  if (!status) return;
  const engineApi = window.BoxCraft || window.PicoCraft;
  if (!engineApi || typeof engineApi.inspectGraphicsSupport !== "function") {
    $("graphicsRendererLabel").textContent = "Renderer unavailable";
    status.textContent = "Graphics inspector unavailable. Check that engine.js is beside index.html.";
    return;
  }
  const info = engineApi.inspectGraphicsSupport();
  if (!info.secureContext) {
    $("graphicsRendererLabel").textContent = "HTTPS required";
    status.textContent = "WebGPU is locked on this connection. Use trusted HTTPS on every device; HTTP and untrusted certificates will not work.";
    return;
  }
  if (!info.webgpu) {
    $("graphicsRendererLabel").textContent = "WebGPU unsupported";
    status.textContent = info.message || "This browser or GPU does not expose WebGPU. BoxCraft has no WebGL fallback.";
    return;
  }
  $("graphicsRendererLabel").textContent = "WebGPU ready";
  status.textContent = "WebGPU available · Three.js r187 · native materials · strict mode (no alternate backend).";
}
$("refreshGraphicsInfo").addEventListener("click", refreshGraphicsInfo);
refreshGraphicsInfo();

$("quickCreative").addEventListener("click", () => {
  selectedMode = "creative";
  updateModeCards();
  setScreen("playScreen");
});

$("quickSurvival").addEventListener("click", () => {
  selectedMode = "survival";
  updateModeCards();
  setScreen("playScreen");
});
$("homeContinueWorld").addEventListener("click", () => {
  if (homeContinueWorldId) startGame(null, homeContinueWorldId);
});

// =====================================================
// MODE SELECTION
// =====================================================

function updateModeCards() {
  document.querySelectorAll(".mode-card").forEach(card => {
    const selected = card.dataset.mode === selectedMode;

    card.classList.toggle("selected", selected);

    card.querySelector(".mode-select").textContent =
      selected ? "Selected" : "Select mode";
  });
}

$("creativeCard").addEventListener("click", () => {
  selectedMode = "creative";
  updateModeCards();
});

$("survivalCard").addEventListener("click", () => {
  selectedMode = "survival";
  updateModeCards();
});

// =====================================================
// GAME START
// =====================================================

function setWorldLoading(title, detail, stage = 1, hide = false) {
  const overlay = $("worldLoading");
  if (!overlay) return;
  if (hide) {
    overlay.classList.add("is-leaving");
    overlay.setAttribute("aria-hidden", "true");
    window.setTimeout(() => { overlay.style.display = "none"; }, 320);
    return;
  }
  overlay.style.display = "flex";
  overlay.classList.remove("is-leaving");
  overlay.setAttribute("aria-hidden", "false");
  $("worldLoadingTitle").textContent = title;
  $("worldLoadingDetail").textContent = detail;
  $("worldLoadingStep").textContent = "Stage " + stage + " of 4";
  $("worldLoadingFill").style.width = (Math.max(1, Math.min(4, stage)) * 25) + "%";
}

function yieldToBrowser() {
  return new Promise(resolve => requestAnimationFrame(() => resolve()));
}

async function waitForNearbyChunks(game) {
  // The engine already generates chunks incrementally. Keep the loading layer up
  // until the first local area is present, but never wait on the whole render distance.
  if (!game || typeof game.getStats !== "function") return;
  const started = performance.now();
  while (performance.now() - started < 1500) {
    await yieldToBrowser();
    const stats = game.getStats();
    if (stats && Number(stats.loadedChunks) > 0 &&
        Number(stats.pendingGeneration || 0) <= 12 &&
        Number(stats.pendingMeshes || 0) <= 12) return;
  }
}

function startGame(gameOptions = null, savedWorldId = null) {
  // Only a registered minigame definition may activate the minigame HUD.
  if (!gameOptions || typeof gameOptions !== "object" || !gameOptions.type || !gameOptions.name) {
    gameOptions = null;
  }

  activeMinigame = gameOptions;
  minigameEnded = false;
  $("pauseOverlay").querySelector("h2").textContent = "Game paused";
  $("pauseOverlay").querySelector("p").textContent =
    "Take a break. Your world remains saved on this device.";
  $("pauseOverlay").querySelector("#pauseSave").style.display = "";
  $("pauseOverlay").querySelector("#exitButton").textContent =
    gameOptions ? "Return to minigames" : "Save & return to menu";
  if (minigameTimer) { clearInterval(minigameTimer); minigameTimer = null; }
  $("miniObjective").hidden = !gameOptions;

  const engineApi = window.BoxCraft || window.PicoCraft;
  if (!engineApi) {
    alert(
      "engine.js was not loaded. Make sure it is beside index.html."
    );
    return;
  }

  if (window.PicoCraftQA) window.PicoCraftQA.detach();
  if (picoGame) {
    picoGame.stop();
    picoGame = null;
  }
  worldEngineReady = false;

  const savedWorld = savedWorldId ? findSavedWorld(savedWorldId) : null;
  if (savedWorldId && !savedWorld) {
    showToast("That saved world could not be found. Refresh your world library and try again.");
    refreshSavedWorldLists();
    return;
  }
  const joiningOnlineWorld = !!(worldRoomCode && worldRoomStarted && !gameOptions);
  if (savedWorld && !gameOptions) {
    selectedMode = savedWorld.mode;
    updateModeCards();
    worldName = savedWorld.name || "My BoxCraft World";
  } else if (joiningOnlineWorld) {
    selectedMode = worldRoomMode;
    updateModeCards();
    worldName = worldRoomName || "My BoxCraft World";
  } else {
    worldName = $("worldName").value.trim() || "My BoxCraft World";
  }

  // Every player in an online minigame receives the same seed from the room host.
  // This keeps the generated terrain and arena layout aligned across browsers.
  const seed = gameOptions
    ? String(gameOptions.seed != null ? gameOptions.seed : (Date.now() % 2147483000))
    : (savedWorld
      ? String(savedWorld.seedDisplay || savedWorld.seed)
      : (joiningOnlineWorld && worldRoomSeed ? worldRoomSeed : ($("worldSeed").value.trim() || "12345")));
  const worldId = gameOptions || joiningOnlineWorld
    ? null
    : (savedWorld ? savedWorld.id : makeWorldId());
  minigameWorldReady = false;
  pendingMatchBlockEdits = [];

  // Minigames use survival rules so hunger, damage and respawns behave
  // consistently. Parkour / PvP disable block editing separately below.
  const engineMode = gameOptions ? "survival" : selectedMode;

  $("gameWorldName").textContent = gameOptions
    ? gameOptions.name
    : worldName;
  $("gameModeName").textContent = gameOptions
    ? "MINIGAME"
    : engineMode.toUpperCase();
  $("gameWorldSeed").textContent = "#" + String(seed);
  $("bedwarsShopButton").hidden = !(gameOptions && gameOptions.type === "bedwars");
  $("bedwarsShopModal").hidden = true;

  $("gameHint").textContent = gameOptions
    ? "WASD Move · Mouse Look · C / F5 Camera · F3 Debug · E Inventory · Challenge Mode"
    : (selectedMode === "creative"
      ? "WASD Move · Mouse Look · C / F5 Camera · F3 Debug · E Inventory · F Fly"
      : "WASD Move · Mouse Look · C / F5 Camera · F3 Debug · E Inventory · Space Jump");

  setScreen("gameScreen");
  setWorldLoading("Preparing your world", "Starting BoxCraft systems…", 1);

  $("pauseOverlay").classList.remove("open");
  paused = false;

  requestAnimationFrame(async () => {
    try {
      await yieldToBrowser();
      setWorldLoading("Loading content", "Preparing enabled mods and world settings…", 1);
      let savedGameSettings = {};
      try { savedGameSettings = JSON.parse(localStorage.getItem("pico_gui_settings") || "{}"); } catch (_) {}
      const contentLoadout = gameOptions ? {enabledMods:[],pack:"classic"} : readContentLoadout();
      if (!gameOptions) {
        // Register bundled modules in the same fixed order on every client so
        // their allocated custom block IDs remain consistent even when a mod
        // is unchecked for this particular world.
        const alreadyLoaded = new Set((engineApi.getMods ? engineApi.getMods() : []).map(mod=>mod.id));
        const modIds = Object.keys(MOD_ENTRYPOINTS).sort();
        for (let index = 0; index < modIds.length; index++) {
          const modId = modIds[index];
          if (!alreadyLoaded.has(modId)) await engineApi.loadMod(MOD_ENTRYPOINTS[modId]);
          await yieldToBrowser();
        }
        if (!worldRoomCode && window.PicoCraftModRuntime) {
          const wasmModIds = await window.PicoCraftModRuntime.loadEnabled();
          contentLoadout.enabledMods = Array.from(new Set(contentLoadout.enabledMods.concat(wasmModIds)));
        }
      }
      setWorldLoading("Starting the renderer", "Initialising Three.js and WebGPU…", 2);
      await yieldToBrowser();
      picoGame = engineApi.create({
        canvas: $("gv"),
        seed,
        worldId,
        worldName,
        skipSavedEdits: joiningOnlineWorld,
        mode: engineMode,
        worldType: gameOptions ? "void" : "normal",
        enabledMods: contentLoadout.enabledMods,
        texturePackPreset: ["classic","lush","sunlit","deepstone"].includes(contentLoadout.pack) ? contentLoadout.pack : "classic",
        localPlayerId: myId,
        playerSkin: getPlayerSkin(),
        renderDistance: savedGameSettings.renderDistance || (isLowEndDevice() ? 2 : 4),
        fieldOfView: savedGameSettings.fieldOfView || 70,
        lookSensitivity: savedGameSettings.lookSensitivity || 4,
        fogMode: savedGameSettings.fogMode || "balanced",
        brightnessMode: savedGameSettings.brightnessMode || "adaptive",
        colorProfile: savedGameSettings.colorProfile || "natural",
        textureFilter: "pixel",
        renderScale: savedGameSettings.renderScale || (isLowEndDevice() ? 85 : 100),
        waterWaves: savedGameSettings.shaderWaterWaves !== false,
        waterShimmer: savedGameSettings.shaderWaterShimmer !== false,
        colorGrading: savedGameSettings.shaderColorGrading !== false,
        warmLighting: savedGameSettings.shaderWarmLighting !== false,
        terrainDither: savedGameSettings.shaderTerrainDither !== false,
        waterTint: savedGameSettings.shaderWaterTint !== false,
        masterVolume: savedGameSettings.masterVolume !== undefined ? savedGameSettings.masterVolume : 90,
        sfxVolume: savedGameSettings.sfxVolume !== undefined ? savedGameSettings.sfxVolume : 100,
        ambienceVolume: savedGameSettings.ambienceVolume !== undefined ? savedGameSettings.ambienceVolume : 80,
        musicVolume: savedGameSettings.musicVolume !== undefined ? savedGameSettings.musicVolume : 55,
        inputMode: ["auto", "pc", "touchscreen"].includes(savedGameSettings.inputMode) ? savedGameSettings.inputMode : "auto",
        sprintMode: ["hold", "toggle"].includes(savedGameSettings.sprintMode) ? savedGameSettings.sprintMode : "toggle",
        hudPosition: ["top-left", "top-center", "top-right", "center-left", "center-right", "bottom-left", "bottom-center", "bottom-right"].includes(savedGameSettings.hudPosition) ? savedGameSettings.hudPosition : "top-right",
        playerCombat: true,
        onPlayerAttack: attack => {
          if (worldRoomCode && worldRoomStarted) {
            sendRoom({t:"world_hit", target:String(attack.id)});
            return;
          }
          if (!activeMinigame || !roomCode || !roomMatchActive) return;
          const remote = matchRemotePlayers.get(String(attack.id));
          if (activeMinigame.type === "bedwars" && remote && Number(remote.team) === Number(activeMinigame.teamIndex)) {
            showToast("You cannot attack a teammate."); return;
          }
          sendRoom({t:"match_event", event:"player_hit", data:{target:String(attack.id)}});
        },
        onItemDrop: drop => { if (socket && socket.readyState === 1 && (worldRoomCode || (roomCode && roomMatchActive))) sendRoom({t:"item_drop", drop}); },
        onItemPickup: pickup => { if (socket && socket.readyState === 1 && (worldRoomCode || roomCode || roomMatchActive)) sendRoom({t:"item_pickup", uid:pickup.uid}); else if (picoGame && picoGame.confirmItemPickup) picoGame.confirmItemPickup(pickup.uid); },
        canBreakBlock: hit => {
          if (gameOptions && (gameOptions.type === "parkour" || gameOptions.type === "pvp" || gameOptions.type === "hide_seek")) return false;
          if (gameOptions && gameOptions.type === "spleef") return !!hit && hit.id === 28 && hit.y === 18;
          if (gameOptions && gameOptions.type === "bedwars" && activeMinigame && activeMinigame.ownBed) {
            const bed = activeMinigame.ownBed;
            if (hit.id === 57 && hit.x === bed.x && hit.y === bed.y && hit.z === bed.z) return false;
          }
          return true;
        },
        canPlaceBlock: () => !(gameOptions && (gameOptions.type === "parkour" || gameOptions.type === "pvp" || gameOptions.type === "spleef" || gameOptions.type === "hide_seek")),
        onBlockChange: change => {
          if (!socket || socket.readyState !== 1) return;
          if (gameOptions && minigameWorldReady && roomCode && roomMatchActive) {
            sendRoom({t:"match_event", event:"block_set", data:{x:change.x, y:change.y, z:change.z, block:change.block}});
          } else if (!gameOptions && worldRoomCode) {
            sendRoom({t:"block_set", x:change.x, y:change.y, z:change.z, block:change.block, previous:change.previousBlock});
          }
        }
      });
      setWorldLoading("Building your world", "Generating terrain and preparing nearby chunks…", 3);
      await picoGame.ready;
      if (!gameOptions && !worldRoomCode) {
        try {
          await picoGame.save();
          refreshSavedWorldLists();
        } catch (saveError) {
          console.warn("New world could not be added to the local library:", saveError);
          showToast("World started, but its first save failed. Check browser storage.");
        }
      }
      worldEngineReady = true;
      setWorldLoading("Finishing world setup", "Waiting for the first nearby chunks…", 4);
      await waitForNearbyChunks(picoGame);
      if (!gameOptions && contentLoadout.pack !== "classic") {
        try {
          const loadedPack = await applyBundledContentPack(picoGame,contentLoadout.pack);
          if (loadedPack) showToast("Resource pack enabled: "+loadedPack.name);
        } catch (packError) {
          console.warn("Resource pack could not be enabled:",packError);
          showToast("Resource pack not loaded: "+packError.message);
        }
      }
      if (worldRoomCode) {
        const gameAtLoad = picoGame;
        gameAtLoad.ready.then(() => {
          if (picoGame !== gameAtLoad) return;
          if (Number.isFinite(worldRoomTime) && gameAtLoad.setWorldTime) gameAtLoad.setWorldTime(worldRoomTime);
          if (remoteWorldPlayers.length && gameAtLoad.setRemotePlayers) gameAtLoad.setRemotePlayers(remoteWorldPlayers);
          if (gameAtLoad.applyRemoteBlock) {
            for (const entry of remoteWorldBlocks) {
              if (!Array.isArray(entry) || entry.length !== 2) continue;
              const parts = String(entry[0]).split(',').map(Number);
              if (parts.length === 3 && parts.every(Number.isFinite)) gameAtLoad.applyRemoteBlock(parts[0],parts[1],parts[2],Number(entry[1])||0);
            }
          }
          applyPendingWorldBlockEdits(gameAtLoad);
        }).catch(error => console.warn("World snapshot could not be applied:", error));
      }

      applyEngineSkin();
      if (!gameOptions && !worldRoomCode && engineMode === "creative" && window.PicoCraftQA) {
        window.PicoCraftQA.attach(picoGame);
      }
      if (gameOptions) {
        const gameAtLoad = picoGame;
        if (gameAtLoad && activeMinigame === gameOptions) {
          setWorldLoading("Building the arena", "Assembling the minigame course…", 4);
          await yieldToBrowser();
          setupMinigame(gameOptions);
          minigameWorldReady = true;
          if (pendingMatchBlockEdits.length && gameAtLoad.applyRemoteBlock) {
            for (const edit of pendingMatchBlockEdits.splice(0)) {
              gameAtLoad.applyRemoteBlock(edit.x, edit.y, edit.z, edit.block);
            }
          }
          applyMatchRemotePlayers();
        }
      }
      setWorldLoading("", "", 4, true);
    } catch (error) {
      setWorldLoading("", "", 4, true);
      if (picoGame) {
        try { picoGame.stop(); } catch (_) {}
        picoGame = null;
      }
      console.error("BoxCraft startup error:", error);

      setScreen("playScreen");

      alert("Could not start BoxCraft: " + error.message);
    }
  });
}

$("startWorld").addEventListener("click", () => startGame());

// =====================================================
// LOCAL MINIGAMES
// =====================================================

function setMiniObjective(title, message) {
  $("miniObjectiveTitle").textContent = title;
  $("miniObjectiveText").textContent = message;
  $("miniObjective").hidden = !activeMinigame;
}

function endMinigame(won, message) {
  if (!activeMinigame || minigameEnded) return;
  minigameEnded = true;
  $("bedwarsShopModal").hidden = true;
  $("bedwarsShopButton").hidden = true;
  if (minigameTimer) clearInterval(minigameTimer);
  minigameTimer = null;
  if (picoGame) picoGame.setPaused(true);
  setMiniObjective(won ? "CHALLENGE COMPLETE!" : "TIME'S UP", message);
  showToast(message);
  setTimeout(() => {
    if (!activeMinigame || !picoGame) return;
    const again = confirm(message + "\n\nPlay this minigame again?");
    if (again) {
      const game = activeMinigame;
      picoGame.stop();
      picoGame = null;
      activeMinigame = null;
      startGame(game);
    } else {
      $("pauseOverlay").classList.add("open");
      $("pauseOverlay").querySelector("h2").textContent = won ? "You won!" : "Round over";
      $("pauseOverlay").querySelector("p").textContent = message;
      $("pauseOverlay").querySelector("#pauseSave").style.display = "none";
      $("pauseOverlay").querySelector("#exitButton").textContent = "Return to minigames";
    }
  }, 350);
}

function buildMiniFloor(game, state) {
  // Minigames are created in a genuinely empty void dimension, not carved out
  // of a normal terrain world. A fixed origin keeps every client deterministic.
  return { x0: 0, z0: 0, floorY: 18, voidWorld: true };
}

function clearArenaVolume(base, xRadius, zRadius, yBottom, yTop) {
  // Void arenas start with no generated blocks, so there is nothing to carve.
  if (base && base.voidWorld) return;
  // Clear only the playable airspace, keeping the edit count bounded.
  for (let x = base.x0 - xRadius; x <= base.x0 + xRadius; x++) {
    for (let z = base.z0 - zRadius; z <= base.z0 + zRadius; z++) {
      for (let y = yBottom; y <= yTop; y++) {
        picoGame.setWorldBlock(x, y, z, 0);
      }
    }
  }
}

function buildPlatform(cx, y, cz, width, depth, blockId) {
  const left = Math.floor(cx - (width - 1) / 2);
  const front = Math.floor(cz - (depth - 1) / 2);
  for (let x = left; x < left + width; x++) {
    for (let z = front; z < front + depth; z++) {
      picoGame.setWorldBlock(x, y, z, blockId);
    }
  }
}

function buildIsland(cx, y, cz, radius, topId = 1) {
  for (let x = cx - radius; x <= cx + radius; x++) {
    for (let z = cz - radius; z <= cz + radius; z++) {
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz > radius * radius + 1) continue;
      picoGame.setWorldBlock(x, y - 2, z, 2);
      picoGame.setWorldBlock(x, y - 1, z, 2);
      picoGame.setWorldBlock(x, y, z, topId);
    }
  }
}

function addTree(cx, y, cz) {
  for (let h = 1; h <= 3; h++) picoGame.setWorldBlock(cx, y + h, cz, 4);
  for (let x = cx - 2; x <= cx + 2; x++) {
    for (let z = cz - 2; z <= cz + 2; z++) {
      for (let yy = y + 3; yy <= y + 4; yy++) {
        if (Math.abs(x - cx) + Math.abs(z - cz) + Math.abs(yy - (y + 3)) <= 4) {
          picoGame.setWorldBlock(x, yy, z, 5);
        }
      }
    }
  }
}

function createMinigameRandom(seed) {
  let state = (Number(seed) >>> 0) || 0x6d2b79f5;
  return function () {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function minigameSpawn(x, y, z) {
  const roster = Array.isArray(roomPlayers) ? roomPlayers.slice() : [];
  roster.sort((a, b) => Number(a.id) - Number(b.id));
  const found = roster.findIndex(player => String(player.id) === String(myId));
  const index = Math.max(0, found);
  const offsets = [[0,0], [2,0], [-2,0], [0,2], [0,-2], [2,2], [-2,2], [2,-2]];
  const offset = offsets[index % offsets.length];
  const spawn = { x: x + 0.5 + offset[0], y: y + 1, z: z + 0.5 + offset[1] };
  if (activeMinigame) activeMinigame.spawn = { ...spawn };
  picoGame.teleport(spawn.x, spawn.y, spawn.z);
  return spawn;
}

function respawnMinigameAtSpawn(message) {
  const spawn = activeMinigame && activeMinigame.spawn;
  if (!spawn || !picoGame || typeof picoGame.respawnAt !== "function") return false;
  picoGame.respawnAt(spawn.x, spawn.y, spawn.z);
  if (message) showToast(message);
  return true;
}

function minigameRosterIndex() {
  const roster = Array.isArray(roomPlayers) ? roomPlayers.slice() : [];
  roster.sort((a, b) => Number(a.id) - Number(b.id));
  const found = roster.findIndex(player => String(player.id) === String(myId));
  return Math.max(0, found);
}

function startMiniTicker(tick) {
  minigameStartedAt = Date.now();
  if (minigameTimer) clearInterval(minigameTimer);
  minigameTimer = setInterval(() => {
    if (!picoGame || minigameEnded) return;
    try { tick(); }
    catch (error) { console.error("Minigame update failed:", error); }
  }, 250);
}

function setupMinigame(game) {
  // 4.26.0: deterministic arena setup; keep online clients building identical layouts.
  if (!picoGame || !game) return;

  const random = createMinigameRandom(game.seed);
  const state = picoGame.getState();
  const base = buildMiniFloor(game, state);
  const x = base.x0, z = base.z0, y = base.floorY;

  // Each minigame is assembled in its own empty arena around the generated spawn.
  // The host seed determines every random layout so online players see the same map.
  picoGame.clearInventory();

  // Themed start-line pylons add an arena landmark without changing routes,
  // spawn coordinates or the central walking lane.
  if (["parkour","pvp","spleef","hide_seek"].includes(game.type)) {
    const trim = game.type === "pvp" ? 45 : game.type === "spleef" ? 28 : game.type === "hide_seek" ? 50 : 49;
    for (const [dx,dz] of [[-2,-2],[2,-2],[-2,2],[2,2]]) {
      picoGame.setWorldBlock(x+dx,y+1,z+dz,trim);
      picoGame.setWorldBlock(x+dx,y+2,z+dz,trim);
    }
    picoGame.setWorldBlock(x,y+1,z+2,trim);
  }

  if (game.type === "parkour") {
    const parkourMaps = [
      { name:"Sky Steps", difficulty:"EASY", style:"steps", length:12, gap:[2,3], width:3, depth:2, blocks:[9,49,48], seconds:180 },
      { name:"Zigzag Clouds", difficulty:"MEDIUM", style:"zigzag", length:13, gap:[2,4], width:2, depth:2, blocks:[51,50,49], seconds:210 },
      { name:"Spiral Ascent", difficulty:"HARD", style:"spiral", length:14, gap:[3,4], width:2, depth:2, blocks:[53,52,51], seconds:240 },
      { name:"Long Jump", difficulty:"HARD", style:"long", length:11, gap:[4,5], width:1, depth:1, blocks:[45,46,47], seconds:210 },
      { name:"Frost Path", difficulty:"MEDIUM", style:"frost", length:13, gap:[3,4], width:2, depth:1, blocks:[28,51,31], seconds:210 },
      { name:"Cloud Garden", difficulty:"EASY", style:"cloud", length:12, gap:[2,3], width:4, depth:3, blocks:[48,49,50], seconds:180 }
    ];
    const route = parkourMaps[Math.floor(random() * parkourMaps.length)];
    clearArenaVolume(base, 25, 88, Math.max(1, y - 5), Math.min(46, y + 12));

    let px = x;
    let pz = z;
    let py = y;
    buildPlatform(px, py, pz, 5, 5, 49);
    const checkpoints = [{ x: px, y: py, z: pz, label: "Start" }];
    const parkourSpawn = minigameSpawn(px, py, pz);
    if (typeof picoGame.setFacing === "function") picoGame.setFacing(0, -0.10);

    for (let i = 0; i < route.length; i++) {
      const gap = route.gap[0] + Math.floor(random() * (route.gap[1] - route.gap[0] + 1));
      pz -= gap + route.depth;
      if (route.style === "zigzag") {
        px = x + (i % 2 === 0 ? -1 : 1) * (4 + Math.floor(random() * 2));
        py = y + (i % 4 === 2 ? 1 : 0);
      } else if (route.style === "spiral") {
        px = x + Math.round(Math.sin(i * 0.72) * 6);
        py = Math.min(y + 5, y + Math.floor((i + 1) / 3));
      } else if (route.style === "long") {
        px = x + Math.round(Math.sin(i * 0.55) * 3);
        py = y + (i % 3 === 1 ? 1 : 0);
      } else if (route.style === "frost") {
        px = x + Math.round(Math.sin(i * 0.88) * 5);
        py = y + (i % 2 === 0 ? 1 : -1);
      } else if (route.style === "cloud") {
        px = x + Math.round(Math.sin(i * 0.62) * 3);
        py = y + (i % 4 === 0 ? 1 : 0);
      } else {
        px = Math.max(x - 3, Math.min(x + 3, px + Math.floor(random() * 3) - 1));
        py = Math.max(y - 1, Math.min(y + 2, py + Math.floor(random() * 3) - 1));
      }
      const width = route.style === "long" ? 1 : Math.max(1, route.width + (random() < 0.28 ? -1 : 0));
      const depth = route.style === "cloud" ? route.depth : (route.style === "long" ? 1 : route.depth);
      const isCheckpoint = ((i + 1) % 4 === 0) || i === route.length - 2;
      const isFinish = i === route.length - 1;
      const blockId = isFinish ? 47 : isCheckpoint ? 50 : route.blocks[i % route.blocks.length];
      buildPlatform(px, py, pz, width, depth, blockId);
      if (isCheckpoint) checkpoints.push({ x: px, y: py, z: pz, label: "Checkpoint " + checkpoints.length });
    }
    const finish = { x: px, y: py, z: pz };
    const spawnStart = parkourSpawn;
    let checkpointIndex = 0;
    setMiniObjective("PARKOUR · " + route.name.toUpperCase(), "" + route.difficulty + " · Reach the gold finish · Falling restarts at spawn · " + route.seconds + "s");
    startMiniClock(route.seconds, () => {
      const currentState = picoGame && picoGame.getState();
      const player = currentState && currentState.player;
      if (!player) return;
      const current = checkpoints[checkpointIndex + 1];
      if (current && Math.hypot(player.x - current.x, player.z - current.z) < 1.9 && Math.abs(player.y - (current.y + 1)) < 2.5) {
        checkpointIndex++;
        showToast(current.label + " reached");
      }
      if (currentState.dead || player.y < y - 5) {
        checkpointIndex = 0;
        picoGame.respawnAt(spawnStart.x, spawnStart.y, spawnStart.z);
        if (typeof picoGame.setFacing === "function") picoGame.setFacing(0, -0.10);
        showToast("Restarted from the parkour spawn");
        return;
      }
      if (player.z <= finish.z + 0.8 && Math.abs(player.x - finish.x) < 3.2 && Math.abs(player.y - (finish.y + 1)) < 3) {
        endMinigame(true, "You finished " + route.name + "!");
        return;
      }
      const left = Math.max(0, route.seconds - Math.floor((Date.now() - minigameStartedAt) / 1000));
      setMiniObjective("PARKOUR · " + route.name.toUpperCase(), "Checkpoint " + checkpointIndex + " / " + checkpoints.length + " · " + left + "s");
    }, () => endMinigame(false, "The " + route.name + " time trial ended."));
    activeMinigame.base = base;
    activeMinigame.checkpoints = checkpoints;
    activeMinigame.parkourMap = route.name;
    return;
  }

  if (game.type === "spleef") {
    buildPlatform(x, y, z, 38, 38, 28);
    for (let edge = -19; edge <= 19; edge++) {
      for (const [bx,bz] of [[x+edge,z-19],[x+edge,z+19],[x-19,z+edge],[x+19,z+edge]]) {
        picoGame.setWorldBlock(bx,y+1,bz, edge % 2 ? 52 : 56);
      }
    }
    const spawn = minigameSpawn(x,y,z);
    activeMinigame.eliminatedPlayers = new Set();
    activeMinigame.eliminationSent = false;
    picoGame.clearInventory();
    picoGame.addItem(62,1);
    setMiniObjective("SPLEEF", "Break the snow beneath your opponents with a shovel. Falling into the void eliminates you. Last player standing wins.");
    startMiniTicker(() => {
      const current = picoGame.getState();
      const player = current.player;
      if (current.dead || player.y < y-5.8) {
        if (roomCode && roomMatchActive) {
          if (player.y < y-5.8 && !activeMinigame.eliminationSent) {
            activeMinigame.eliminationSent = true;
            sendRoom({t:"match_event",event:"arena_eliminated",data:{}});
          }
        } else {
          respawnMinigameAtSpawn("Back to the Spleef platform. Try again!");
        }
      }
      const out = activeMinigame.eliminatedPlayers.size;
      const total = roomPlayers.length || 1;
      if (roomMatchActive && total >= 2 && out >= total-1) {
        endMinigame(!activeMinigame.eliminatedPlayers.has(String(myId)),
          activeMinigame.eliminatedPlayers.has(String(myId)) ? "You were eliminated from Spleef." : "You are the last player standing!");
        return;
      }
      setMiniObjective("SPLEEF", "Players out: "+out+" / "+total+" · Break snow blocks · Stay above the void.");
    });
    activeMinigame.base = base;
    return;
  }

  if (game.type === "hide_seek") {
    buildPlatform(x,y,z,48,48,9);
    for (let edge=-24;edge<=24;edge++) {
      picoGame.setWorldBlock(x+edge,y+1,z-24,10); picoGame.setWorldBlock(x+edge,y+1,z+24,10);
      picoGame.setWorldBlock(x-24,y+1,z+edge,10); picoGame.setWorldBlock(x+24,y+1,z+edge,10);
    }
    const huts = [[-12,-9,9],[12,-8,4],[-11,11,10],[11,12,9],[0,2,4]];
    for (let h=0;h<huts.length;h++) {
      const [ox,oz,wall]=huts[h], hx=x+ox, hz=z+oz;
      buildPlatform(hx,y,hz,7,7,10);
      for (let yy=1;yy<=3;yy++) for (let d=-3;d<=3;d++) {
        picoGame.setWorldBlock(hx+d,y+yy,hz-3,wall);
        picoGame.setWorldBlock(hx+d,y+yy,hz+3,wall);
        picoGame.setWorldBlock(hx-3,y+yy,hz+d,wall);
        picoGame.setWorldBlock(hx+3,y+yy,hz+d,wall);
      }
      picoGame.setWorldBlock(hx,y+1,hz-3,0); picoGame.setWorldBlock(hx,y+2,hz-3,0);
      for (let d=-3;d<=3;d++) picoGame.setWorldBlock(hx+d,y+4,hz, h%2?9:10);
    }
    for (const [ox,oz] of [[-5,-16],[7,-14],[-16,4],[16,5],[-5,17],[7,15]]) {
      picoGame.setWorldBlock(x+ox,y+1,z+oz,9);
      picoGame.setWorldBlock(x+ox,y+2,z+oz,5);
      if (Math.abs(ox)%2===1) picoGame.setWorldBlock(x+ox+1,y+1,z+oz,4);
    }
    const roster=(Array.isArray(roomPlayers)?roomPlayers.slice():[]).sort((a,b)=>Number(a.id)-Number(b.id));
    if (!roster.length) roster.push({id:myId == null ? 1 : myId});
    const seekerIndex=(Number(game.seed)>>>0)%roster.length;
    const seekerId=String(roster[seekerIndex].id);
    const myIndex=Math.max(0,roster.findIndex(player=>String(player.id)===String(myId)));
    const isSeeker=String(myId)===seekerId;
    const hiderSpawns=[[-17,-16],[17,-16],[-17,16],[17,16],[-4,-19],[4,-19],[-4,19],[4,19]];
    const [sx,sz]=isSeeker?[0,-20]:hiderSpawns[myIndex%hiderSpawns.length];
    const spawn={x:x+sx+0.5,y:y+1,z:z+sz+0.5};
    activeMinigame.spawn=spawn;
    activeMinigame.role=isSeeker?"seeker":"hider";
    activeMinigame.seekerId=seekerId;
    activeMinigame.taggedPlayers=new Set();
    activeMinigame.roundDuration=150000;
    activeMinigame.releaseAt=Date.now()+12000;
    activeMinigame.gateOpen=false;
    if (isSeeker) {
      for (let yy=1;yy<=3;yy++) for (let d=-2;d<=2;d++) {
        picoGame.setWorldBlock(x+d,y+yy,z-17,56);
        picoGame.setWorldBlock(x+d,y+yy,z-13,56);
        picoGame.setWorldBlock(x-2,y+yy,z-17+d,56);
        picoGame.setWorldBlock(x+2,y+yy,z-17+d,56);
      }
      picoGame.setWorldBlock(x,y+1,z-13,56);
      picoGame.setWorldBlock(x,y+2,z-13,56);
    }
    picoGame.clearInventory();
    if (isSeeker) picoGame.addItem(27,1);
    else picoGame.addItem(70,1);
    picoGame.teleport(spawn.x,spawn.y,spawn.z);
    if (typeof picoGame.setFacing === "function") picoGame.setFacing(isSeeker?0:Math.PI,-0.05);
    setMiniObjective(isSeeker?"HIDE & SEEK · SEEKER":"HIDE & SEEK · HIDER",
      isSeeker?"Wait 12 seconds, then find and tag every hider with your sword.":"Find a hiding place. The seeker is released in 12 seconds. Avoid being tagged!");
    if (roster.length<2) showToast("Hide & Seek works best with two or more players in an online room.");
    startMiniTicker(() => {
      const elapsed=Date.now()-minigameStartedAt;
      if (isSeeker && !activeMinigame.gateOpen && Date.now()>=activeMinigame.releaseAt) {
        activeMinigame.gateOpen=true;
        picoGame.setWorldBlock(x,y+1,z-13,0);
        picoGame.setWorldBlock(x,y+2,z-13,0);
        showToast("Go! Find the hiders.");
      }
      const tagged=activeMinigame.taggedPlayers.size;
      const hiderCount=Math.max(0,roster.length-1);
      if (roomMatchActive && hiderCount>0 && tagged>=hiderCount) {
        endMinigame(isSeeker,isSeeker?"All hiders have been tagged!":"The seeker found everyone.");
        return;
      }
      if (elapsed>=activeMinigame.roundDuration) {
        const localTagged=activeMinigame.taggedPlayers.has(String(myId));
        endMinigame(!isSeeker&&!localTagged,isSeeker?"Time is up — the hiders survived.":(localTagged?"You were tagged.":"You survived the round!"));
        return;
      }
      const seconds=Math.max(0,Math.ceil((activeMinigame.roundDuration-elapsed)/1000));
      setMiniObjective(isSeeker?"HIDE & SEEK · SEEKER":"HIDE & SEEK · HIDER",
        (isSeeker?"Hiders tagged ":"Hiders found ")+tagged+" / "+hiderCount+" · "+seconds+"s remaining");
    });
    activeMinigame.base=base;
    return;
  }

  if (game.type === "bedwars") {
    clearArenaVolume(base, 66, 66, Math.max(1, y - 5), Math.min(46, y + 9));
    // Two team islands and a central emerald island. Every team must bridge
    // across the void; no connecting bridges are generated.
    const teams = [
      { name:"Red", x, z:z-42, color:45, trim:46, accent:"#ff6475" },
      { name:"Blue", x, z:z+42, color:51, trim:50, accent:"#65b9ff" }
    ];
    const teamBeds = teams.map((team,index) => {
      buildIsland(team.x,y,team.z,11,team.color);
      buildPlatform(team.x,y,team.z+(index===0?5:-5),5,5,team.trim);
      const bed = { x:team.x, y:y+1, z:team.z+(index===0?7:-7) };
      picoGame.setWorldBlock(bed.x,bed.y,bed.z,57);
      // Generator pads and a visible supply kiosk sit on each base.
      picoGame.setWorldBlock(team.x-4,y+1,team.z,13);
      picoGame.setWorldBlock(team.x-4,y+2,team.z,4);
      picoGame.setWorldBlock(team.x+4,y+1,team.z,14);
      picoGame.setWorldBlock(team.x+4,y+2,team.z,9);
      picoGame.setWorldBlock(team.x,y+1,team.z-3,14);
      picoGame.setWorldBlock(team.x,y+2,team.z-3,team.color);
      picoGame.setWorldBlock(team.x-1,y+1,team.z-3,13);
      picoGame.setWorldBlock(team.x+1,y+1,team.z-3,15);
      return { ...bed, teamIndex:index, name:team.name };
    });
    buildIsland(x,y,z,12,10);
    buildPlatform(x,y,z,7,7,50);
    picoGame.setWorldBlock(x,y+1,z,49);
    picoGame.setWorldBlock(x+3,y+1,z,14);
    picoGame.setWorldBlock(x-3,y+1,z,13);

    const rosterIndex = minigameRosterIndex();
    const teamIndex = rosterIndex % 2;
    const teamSlot = Math.floor(rosterIndex / 2);
    const team = teams[teamIndex];
    const bed = teamBeds[teamIndex];
    const spawnOffset = [-3,-1,1,3][teamSlot % 4];
    activeMinigame.teamIndex = teamIndex;
    activeMinigame.teamName = team.name;
    activeMinigame.ownBed = {x:bed.x,y:bed.y,z:bed.z};
    activeMinigame.shopPos = {x:team.x,y:y+1,z:team.z-3};
    activeMinigame.beds = teamBeds;
    activeMinigame.spawn = {x:team.x+spawnOffset+0.5,y:y+1,z:team.z+(teamIndex===0?3:-3)+0.5};
    activeMinigame.lastIron = Date.now();
    activeMinigame.lastGold = Date.now();
    activeMinigame.lastEmerald = Date.now();
    picoGame.teleport(activeMinigame.spawn.x,activeMinigame.spawn.y,activeMinigame.spawn.z);
    if (typeof picoGame.setFacing === "function") picoGame.setFacing(teamIndex===0?0:Math.PI,-0.10);
    picoGame.clearInventory();
    picoGame.addItem(team.color,64);
    picoGame.addItem(25,1);
    picoGame.addItem(35,8);
    setMiniObjective("BEDWARS · "+team.name.toUpperCase()+" TEAM", "Protect your bed · shop with B / the Shop button · earn iron, gold and centre emeralds · build bridges across the void.");
    startMiniTicker(() => {
      const current = picoGame.getState();
      const player = current.player;
      const ownBedAlive = picoGame.getWorldBlock(bed.x,bed.y,bed.z)===57;
      if (current.dead || player.y < y-5) {
        if (ownBedAlive) { picoGame.respawnAt(activeMinigame.spawn.x,activeMinigame.spawn.y,activeMinigame.spawn.z); showToast("Your bed is safe — respawned at base."); return; }
        endMinigame(false,"Your team bed was destroyed. You are eliminated!"); return;
      }
      const now = Date.now();
      const nearBase = Math.hypot(player.x-team.x,player.z-team.z)<12 && player.y>y-1 && player.y<y+6;
      if (nearBase && now-activeMinigame.lastIron>=3000) { activeMinigame.lastIron=now; picoGame.addItem(35,2); }
      if (nearBase && now-activeMinigame.lastGold>=12000) { activeMinigame.lastGold=now; picoGame.addItem(36,1); }
      const nearMid = Math.hypot(player.x-x,player.z-z)<9 && player.y>y-1 && player.y<y+5;
      if (nearMid && now-activeMinigame.lastEmerald>=8000) { activeMinigame.lastEmerald=now; picoGame.addItem(69,1); showToast("Emerald collected!"); }
      const rivalBed = teamBeds[1-teamIndex];
      const rivalAlive = picoGame.getWorldBlock(rivalBed.x,rivalBed.y,rivalBed.z)===57;
      if (!rivalAlive) { endMinigame(true,"The rival bed is destroyed! Your team wins!"); return; }
      const elapsed=Math.floor((Date.now()-minigameStartedAt)/1000);
      setMiniObjective("BEDWARS · "+team.name.toUpperCase()+" TEAM", "Bed: "+(ownBedAlive?"SAFE":"DESTROYED")+" · Iron "+picoGame.countItems(35)+" · Gold "+picoGame.countItems(36)+" · Emeralds "+picoGame.countItems(69)+" · " + elapsed + "s");
    });
    activeMinigame.base = base;
    return;
  }

  if (game.type === "skyblock") {
    clearArenaVolume(base, 24, 24, Math.max(1, y - 5), Math.min(46, y + 9));
    buildIsland(x, y, z, 4, 1);
    addTree(x + 2, y, z + 1);
    // Three small resource islands create reachable expansion goals.
    buildIsland(x + 17, y - 1, z, 3, 10);
    picoGame.setWorldBlock(x + 17, y, z, 13);
    picoGame.setWorldBlock(x + 18, y, z + 1, 8);
    buildIsland(x - 17, y - 1, z + 1, 3, 6);
    picoGame.setWorldBlock(x - 17, y, z + 1, 30);
    buildIsland(x, y - 1, z - 17, 3, 28);
    picoGame.setWorldBlock(x, y, z - 17, 31);
    minigameSpawn(x, y, z);
    picoGame.addItem(2, 32);
    picoGame.addItem(9, 16);
    picoGame.addItem(28, 4);
    setMiniObjective("SKYBLOCK", "Open-ended island building · Reach the stone, desert and snow resource islands.");
    startMiniTicker(() => {
      const current = picoGame.getState();
      const elapsed = Math.floor((Date.now() - minigameStartedAt) / 1000);
      if (current.dead || current.player.y < y - 5) {
        respawnMinigameAtSpawn("Back to your Skyblock spawn island");
        return;
      }
      setMiniObjective("SKYBLOCK", "Island time " + Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0") + " · Expand your island and collect resources.");
    });
    activeMinigame.base = base;
    return;
  }

  if (game.type === "oneblock") {
    clearArenaVolume(base, 8, 8, Math.max(1, y - 4), Math.min(46, y + 7));
    buildPlatform(x, y, z, 7, 7, 9);
    minigameSpawn(x, y, z);
    const blockX = x + 2, blockZ = z;
    const phasePools = [
      [1, 2, 3, 4, 5, 9, 10, 28],
      [3, 8, 13, 14, 15, 16, 10, 32],
      [4, 5, 6, 9, 29, 30, 31, 33],
      [10, 13, 14, 15, 16, 17, 34, 3],
      [28, 31, 32, 33, 45, 49, 51, 52],
      [7, 9, 10, 29, 45, 47, 53, 54]
    ];
    let totalMined = 0;
    let phase = 0;
    let phaseMined = 0;
    let required = 100;
    const nextBlock = () => {
      const pool = phasePools[phase % phasePools.length];
      const index = (totalMined * 7 + (Number(game.seed) >>> 0)) % pool.length;
      return pool[index];
    };
    picoGame.setWorldBlock(blockX, y + 1, blockZ, nextBlock());
    picoGame.addItem(9, 16);
    setMiniObjective("ONEBLOCK · PHASE 1", "Mine the regenerating block · 0 / 100 blocks to the next phase");
    startMiniTicker(() => {
      const current = picoGame.getState();
      const player = current.player;
      if (current.dead || player.y < y - 5) {
        respawnMinigameAtSpawn("Returned to your OneBlock spawn");
        return;
      }
      if (picoGame.getWorldBlock(blockX, y + 1, blockZ) === 0) {
        totalMined++;
        phaseMined++;
        if (phaseMined >= required) {
          phase++;
          phaseMined = 0;
          required = (phase + 1) * 100;
          showToast("Phase " + (phase + 1) + " unlocked!");
        }
        picoGame.setWorldBlock(blockX, y + 1, blockZ, nextBlock());
      }
      setMiniObjective("ONEBLOCK · PHASE " + (phase + 1), "Blocks mined " + totalMined + " · Next phase " + phaseMined + " / " + required);
    });
    activeMinigame.base = base;
    return;
  }

  if (game.type === "pvp") {
    // Compact free-for-all arena floating over the void, with four coloured
    // spawn corners and a raised central platform for cover and movement.
    buildPlatform(x,y,z,52,52,10);
    buildPlatform(x,y+1,z,9,9,50);
    const spawnPads = [
      {x:x-19,z:z-19,color:45}, {x:x,z:z-22,color:46},
      {x:x+19,z:z-19,color:47}, {x:x+22,z:z,color:48},
      {x:x+19,z:z+19,color:49}, {x:x,z:z+22,color:50},
      {x:x-19,z:z+19,color:51}, {x:x-22,z:z,color:52}
    ];
    spawnPads.forEach(pad => {
      buildPlatform(pad.x,y+1,pad.z,7,7,pad.color);
      buildPlatform(pad.x,y+2,pad.z,3,3,9);
      picoGame.setWorldBlock(pad.x-3,y+2,pad.z,4);
      picoGame.setWorldBlock(pad.x+3,y+2,pad.z,4);
    });
    // Low cover keeps fights moving without blocking the whole arena.
    for (const [ox,oz,color] of [[0,-11,53],[0,11,52],[-11,0,55],[11,0,54]]) {
      buildPlatform(x+ox,y+1,z+oz,4,4,color);
    }
    const index = minigameRosterIndex() % spawnPads.length;
    const pad = spawnPads[index];
    const spawn = {x:pad.x+0.5,y:y+2,z:pad.z+0.5};
    activeMinigame.spawn = spawn;
    activeMinigame.kills = 0;
    activeMinigame.deaths = 0;
    activeMinigame.respawnAt = 0;
    picoGame.clearInventory();
    picoGame.addItem(26,1);
    picoGame.teleport(spawn.x,spawn.y,spawn.z);
    const facing = Math.atan2(x-pad.x, -(z-pad.z));
    if (typeof picoGame.setFacing === "function") picoGame.setFacing(facing,-0.08);
    setMiniObjective("PVP ARENA", "Free-for-all · Stone sword · Hit players to score eliminations · respawn at your coloured pad.");
    if (!roomCode || !roomMatchActive) showToast("PvP is designed for online matches — invite friends through the minigame lobby.");
    startMiniTicker(() => {
      const current = picoGame.getState();
      const player = current.player;
      if (current.dead || player.y < y-7) {
        if (!activeMinigame.respawnAt) {
          activeMinigame.deaths++;
          activeMinigame.respawnAt = Date.now()+1400;
        }
        if (Date.now() >= activeMinigame.respawnAt) {
          picoGame.respawnAt(spawn.x,spawn.y,spawn.z);
          activeMinigame.respawnAt = 0;
          showToast("Respawned — back into the fight!");
        }
      }
      const opponents = Array.from(matchRemotePlayers.values()).filter(player => !player.dead).length;
      setMiniObjective("PVP ARENA", "Kills "+activeMinigame.kills+" · Deaths "+activeMinigame.deaths+" · Opponents alive "+opponents+" · Stone sword combat");
    });
    activeMinigame.base = base;
    return;
  }
}

function startMiniClock(seconds, tick, finish) {
  minigameStartedAt = Date.now();
  const endsAt = minigameStartedAt + seconds * 1000;
  minigameTimer = setInterval(() => {
    if (!picoGame || minigameEnded) return;
    const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    tick();
    if (remaining <= 0) finish();
  }, 250);
}

const BEDWARS_SHOP_ITEMS = [
  { category:"BLOCKS", name:"Team Wool ×16", note:"Build bridges in your team's colour.", cost:[[35,4]], give:team => [[team===0?45:51,16]] },
  { category:"BLOCKS", name:"Oak Planks ×16", note:"Strong, useful bed defence blocks.", cost:[[35,4]], give:() => [[9,16]] },
  { category:"BLOCKS", name:"Cobblestone ×16", note:"A tougher layer for your bed defence.", cost:[[35,8]], give:() => [[10,16]] },
  { category:"BLOCKS", name:"Glass ×8", note:"See through your base defence.", cost:[[35,12]], give:() => [[11,8]] },
  { category:"WEAPONS", name:"Stone Sword", note:"A stronger sword for close fights.", cost:[[35,10]], give:() => [[26,1]], unique:[26,27] },
  { category:"WEAPONS", name:"Iron Sword", note:"A powerful close-range weapon.", cost:[[36,7]], give:() => [[27,1]], unique:[27] },
  { category:"WEAPONS", name:"Stone Axe", note:"A cheaper alternative weapon.", cost:[[35,7]], give:() => [[59,1]], unique:[58,59,60] },
  { category:"WEAPONS", name:"Iron Axe", note:"A heavy weapon for close fights.", cost:[[36,4]], give:() => [[60,1]], unique:[60] },
  { category:"TOOLS", name:"Stone Pickaxe", note:"Break enemy bed defences faster.", cost:[[35,8]], give:() => [[20,1]], unique:[20,21] },
  { category:"TOOLS", name:"Iron Pickaxe", note:"A faster pickaxe for bed defence.", cost:[[36,5]], give:() => [[21,1]], unique:[21] },
  { category:"ARMOUR", name:"Iron Helmet", note:"Equip it from your inventory for protection.", cost:[[36,3]], give:() => [[41,1]], unique:[41] },
  { category:"ARMOUR", name:"Iron Chestplate", note:"Equip it from your inventory for protection.", cost:[[36,5]], give:() => [[42,1]], unique:[42] },
  { category:"ARMOUR", name:"Iron Armour Set", note:"Helmet, chestplate, leggings and boots.", cost:[[69,3]], give:() => [[41,1],[42,1],[43,1],[44,1]], unique:[41,42,43,44] },
  { category:"SUPPLIES", name:"Cooked Beef ×2", note:"Restore hunger between fights.", cost:[[35,4]], give:() => [[39,2]] }
];

function bedwarsCurrencyLabel(id) {
  return id===35 ? "Iron" : id===36 ? "Gold" : "Emeralds";
}
function getBedwarsShopBalances() {
  if (!picoGame || !picoGame.getState) return {35:0,36:0,69:0};
  const inventory = picoGame.getState().inventory || [];
  const totals = {35:0,36:0,69:0};
  for (const slot of inventory) if (totals[slot.id] != null) totals[slot.id] += slot.count;
  return totals;
}
function bedwarsOwnsShopUpgrade(item) {
  if (!item.unique || !picoGame) return false;
  const state = picoGame.getState();
  const ids = Array.isArray(item.unique) ? item.unique : [item.unique];
  const equipped = Object.values(state.equippedArmor || {}).map(slot => Number(slot && slot.id) || 0);
  return ids.some(id => picoGame.countItems(id) > 0 || equipped.includes(id));
}
function isNearBedwarsShop() {
  if (!picoGame || !activeMinigame || !activeMinigame.shopPos) return false;
  const player = picoGame.getState().player;
  const shop = activeMinigame.shopPos;
  return Math.hypot(player.x-shop.x, player.z-shop.z) <= 9 && Math.abs(player.y-shop.y) <= 6;
}
function renderBedwarsShop() {
  const list = $("bedwarsShopItems");
  if (!list || !picoGame || !activeMinigame || activeMinigame.type!=="bedwars") return;
  const balances = getBedwarsShopBalances();
  $("bedwarsShopBalances").textContent = "Iron "+balances[35]+"  ·  Gold "+balances[36]+"  ·  Emeralds "+balances[69];
  list.innerHTML = "";
  let lastCategory = "";
  for (const item of BEDWARS_SHOP_ITEMS) {
    if (item.category !== lastCategory) {
      lastCategory = item.category;
      const heading = document.createElement("div");
      heading.className = "bedwars-shop-category";
      heading.textContent = lastCategory;
      list.appendChild(heading);
    }
    const outputs = item.give(activeMinigame.teamIndex||0);
    const affordable = item.cost.every(([id,count]) => balances[id]>=count);
    const alreadyOwned = bedwarsOwnsShopUpgrade(item);
    const canFit = picoGame.canAddItems(outputs);
    const price = item.cost.map(([id,count]) => count+" "+bedwarsCurrencyLabel(id)).join(" + ");
    const row = document.createElement("div");
    row.className = "bedwars-shop-item";
    row.dataset.category = item.category || "SUPPLIES";
    const info = document.createElement("div");
    const title = document.createElement("strong"); title.textContent = item.name;
    const note = document.createElement("small"); note.textContent = item.note+" · "+price;
    info.append(title,note);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = alreadyOwned ? "Owned" : canFit ? "Buy" : "Full";
    button.disabled = !affordable || !!alreadyOwned || !canFit;
    button.title = !affordable ? "Not enough resources" : !canFit ? "Make room in your inventory" : alreadyOwned ? "You already own this upgrade" : "Purchase "+item.name;
    button.addEventListener("click", () => purchaseBedwarsItem(item));
    row.append(info,button);
    list.appendChild(row);
  }
}
function purchaseBedwarsItem(item) {
  if (!picoGame || !activeMinigame || activeMinigame.type!=="bedwars" || minigameEnded) return;
  if (!isNearBedwarsShop()) { showToast("Visit the shop kiosk at your team's base first."); closeBedwarsShop(); return; }
  const outputs = item.give(activeMinigame.teamIndex||0);
  if (bedwarsOwnsShopUpgrade(item)) { showToast("You already own that upgrade."); return; }
  if (!picoGame.canAddItems(outputs)) { showToast("Your inventory is full."); return; }
  const balances = getBedwarsShopBalances();
  if (!item.cost.every(([id,count]) => balances[id]>=count)) { showToast("Not enough resources."); return; }
  for (const [id,count] of item.cost) picoGame.removeItems(id,count);
  for (const [id,count] of outputs) picoGame.addItem(id,count);
  showToast("Purchased "+item.name+"!");
  renderBedwarsShop();
}
function openBedwarsShop() {
  if (!picoGame || !activeMinigame || activeMinigame.type!=="bedwars" || minigameEnded) return;
  if (!isNearBedwarsShop()) { showToast("The shop is at your team's base kiosk."); return; }
  renderBedwarsShop();
  $("bedwarsShopModal").hidden = false;
  picoGame.setPaused(true);
}
function closeBedwarsShop() {
  if ($("bedwarsShopModal").hidden) return;
  $("bedwarsShopModal").hidden = true;
  if (picoGame && !minigameEnded) picoGame.setPaused(false);
}
setInterval(() => {
  if (!$("bedwarsShopModal").hidden) renderBedwarsShop();
}, 1000);
$("bedwarsShopButton").addEventListener("click", openBedwarsShop);
$("bedwarsShopClose").addEventListener("click", closeBedwarsShop);
$("bedwarsShopModal").querySelector(".bedwars-shop-backdrop").addEventListener("click", closeBedwarsShop);
document.addEventListener("keydown", event => {
  const target = event.target;
  if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName||""))) return;
  if (event.key.toLowerCase()==="b" && !event.repeat && activeMinigame && activeMinigame.type==="bedwars") {
    event.preventDefault();
    if ($("bedwarsShopModal").hidden) openBedwarsShop(); else closeBedwarsShop();
  } else if (event.key==="Escape" && !$("bedwarsShopModal").hidden) {
    event.preventDefault();
    closeBedwarsShop();
  }
});

const MINIGAMES = {
  parkour: { type: "parkour", name: "Parkour Run" },
  bedwars: { type: "bedwars", name: "Bedwars" },
  skyblock: { type: "skyblock", name: "Skyblock" },
  oneblock: { type: "oneblock", name: "Oneblock" },
  pvp: { type: "pvp", name: "PvP Arena" },
  spleef: { type: "spleef", name: "Spleef" },
  hide_seek: { type: "hide_seek", name: "Hide & Seek" }
};
let selectedOnlineMini = null;
document.querySelectorAll("[data-minigame]").forEach(button => {
  button.addEventListener("click", () => {
    if (picoGame) { showToast("Exit your current world first."); return; }
    selectedOnlineMini = MINIGAMES[button.dataset.minigame] || null;
    document.querySelectorAll("[data-minigame]").forEach(b => b.classList.toggle("selected", b === button));
    if (selectedOnlineMini) $("miniLobbyStatus").textContent = selectedOnlineMini.name + " selected. Create a room or join a code.";
  });
});

// =====================================================
// ENGINE GUI SKIN
// =====================================================

function applyEngineSkin() {
  const skin = document.createElement("style");

  skin.id = "pico-engine-skin";

  skin.textContent = `
    #pc-engine-ui {
      z-index: 60 !important;
    }

    #pc-hotbar {
      transform: translateX(-50%) scale(var(--pc-hud-scale, 1));
      transform-origin: bottom center;
    }

    #pc-inventory-panel {
      background: #1b2b20 !important;
      color: #f0f5eb !important;
      border: 1px solid #58714e !important;
      border-radius: 13px !important;
    }

    #pc-inventory-header button {
      background: #38543b !important;
      color: white !important;
      border: 1px solid #66845c !important;
    }

    #pc-inventory-grid .pc-slot {
      background: #101a14 !important;
      border-color: #546752 !important;
    }

    #pc-inventory-grid .pc-slot.selected {
      border-color: #a4e477 !important;
    }

    #pc-status {
      background: #101b17dc !important;
      color: #eaf5e4 !important;
      border: 1px solid #ffffff27 !important;
      border-radius: 7px !important;
    }

    #pc-mobile button {
      background: #17251ddd !important;
      border: 2px solid #92b481 !important;
      color: white !important;
    }
  `;

  const old = $("pico-engine-skin");

  if (old) old.remove();

  document.head.appendChild(skin);
}

// =====================================================
// IN-GAME ACTIONS
// =====================================================

$("inventoryButton").addEventListener("click", () => {
  if (picoGame) picoGame.toggleInventory();
});

$("cameraButton").addEventListener("click", () => {
  if (picoGame && typeof picoGame.cycleCameraView === "function") picoGame.cycleCameraView();
});

$("debugButton").addEventListener("click", () => {
  if (picoGame && typeof picoGame.toggleDiagnostics === "function") picoGame.toggleDiagnostics();
});

async function saveCurrentWorld() {
  if (!picoGame) return;

  const result = await picoGame.save();

  if (result) {
    refreshSavedWorldLists();
    showToast("World saved successfully.");
  } else {
    showToast("Save failed. Check browser storage permissions.");
  }
}

$("saveButton").addEventListener("click", saveCurrentWorld);
$("pauseSave").addEventListener("click", saveCurrentWorld);

function pauseGame() {
  if (!picoGame || paused) return;

  // Close the inventory first if it is open.
  const inventoryOpen =
    document.querySelector("#pc-inventory.open");

  if (inventoryOpen) {
    picoGame.toggleInventory(false);
  }

  paused = true;

  if (typeof picoGame.setPaused === "function") {
    picoGame.setPaused(true);
  }

  $("pauseOverlay").classList.add("open");

  if (document.exitPointerLock) {
    document.exitPointerLock();
  }
}

function resumeGame() {
  if (!picoGame) return;

  paused = false;

  if (typeof picoGame.setPaused === "function") {
    picoGame.setPaused(false);
  }

  $("pauseOverlay").classList.remove("open");
}

$("pauseButton").addEventListener("click", pauseGame);
$("pauseSettings").addEventListener("click", () => {
  if (!picoGame) return;
  inGameSettingsReturn = true;
  $("pauseOverlay").classList.remove("open");
  setScreen("settingsScreen");
});
$("resumeButton").addEventListener("click", resumeGame);

$("exitButton").addEventListener("click", async () => {
  const returnToMinigames = !!activeMinigame;
  $("pauseOverlay").querySelector("#exitButton").textContent = "Saving…";
  if (returnToMinigames && roomCode && socket && socket.readyState === 1) {
    sendRoom({t:"room_leave"});
    roomCode = ""; roomRole = ""; roomReady = false; roomPlayers = []; roomMatchActive = false;
    clearMatchRemotePlayers();
    renderRoom({status:"You left the minigame room."});
  } else if (!returnToMinigames && worldRoomCode && socket && socket.readyState === 1) {
    sendRoom({t:"room_leave"});
    resetWorldRoomState("You left the world.");
  }
  if (minigameTimer) { clearInterval(minigameTimer); minigameTimer = null; }
  activeMinigame = null;
  minigameEnded = false;
  $("miniObjective").hidden = true;
  $("bedwarsShopModal").hidden = true;
  $("bedwarsShopButton").hidden = true;
  $("pauseOverlay").querySelector("#pauseSave").style.display = "";
  await saveCurrentWorld();

  if (window.PicoCraftQA) window.PicoCraftQA.detach();
  if (picoGame) {
    picoGame.stop();
    picoGame = null;
  }

  paused = false;
  inGameSettingsReturn = false;
  $("pauseOverlay").classList.remove("open");

  const skin = $("pico-engine-skin");
  if (skin) skin.remove();

  setScreen(returnToMinigames ? "miniScreen" : "homeScreen");
});

// Escape pauses the game, or closes its inventory.
document.addEventListener("keydown", event => {
  if (currentScreen !== "gameScreen") return;

  if (event.key === "Escape") {
    const inventoryOpen =
      document.querySelector("#pc-inventory.open");

    if (inventoryOpen && picoGame) {
      picoGame.toggleInventory(false);
    } else if (paused) {
      resumeGame();
    } else {
      pauseGame();
    }
  }
});

// BoxCraft keyboard safety layer.
// Brave's Ctrl+W closes the current tab. The old control layout used Ctrl as
// sprint, so Ctrl+W (sprint + forward) could close the game and look like a
// crash. Sprint is now Q; browser shortcuts are blocked at capture phase when
// the browser allows the page to cancel them.
(function installPicoBrowserShortcutGuard() {
  const textEditCombos = new Set(["a", "c", "v", "x", "z", "y"]);
  const browserFunctionKeys = new Set(["f1", "f3", "f5", "f6", "f10", "f12"]);

  function isTextEditor(target) {
    if (!target) return false;
    if (target.isContentEditable) return true;
    const tag = String(target.tagName || "").toUpperCase();
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      const type = String(target.type || "text").toLowerCase();
      return !["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"].includes(type);
    }
    return false;
  }

  function guard(event) {
    if (event.isComposing) return;
    // AltGraph is used by some keyboard layouts to type normal characters.
    if (typeof event.getModifierState === "function" && event.getModifierState("AltGraph")) return;

    const key = String(event.key || "").toLowerCase();
    const modified = event.ctrlKey || event.metaKey;
    const editingText = isTextEditor(event.target);

    // Keep ordinary text editing in game menus, chat and settings inputs.
    if (editingText && modified && textEditCombos.has(key)) return;

    let block = false;
    if (modified) block = true; // tab, bookmark, find, reload, print, save, zoom, source, etc.
    if (event.altKey) block = true; // back/forward, menu and window shortcuts (best effort).
    if (browserFunctionKeys.has(key)) block = true;

    if (!block) return;
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
  }

  document.addEventListener("keydown", guard, true);
  document.addEventListener("keyup", guard, true);

  // Prevent selecting random game labels/text while dragging or using Ctrl+A.
  document.addEventListener("selectstart", event => {
    if (!isTextEditor(event.target)) event.preventDefault();
  }, true);
})();

// =====================================================
// TOAST MESSAGES
// =====================================================

let toastTimer;

function showToast(message) {
  const element = $("appToast");

  element.textContent = message;
  element.classList.add("visible");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    element.classList.remove("visible");
  }, 2300);
}

$("resourcePackInput").addEventListener("change", async event => {
  const files = event.target.files;
  if (!files || !files.length) return;
  if (!picoGame || typeof picoGame.loadResourcePack !== "function") {
    showToast("Enter a world first, then load the resource pack from Settings.");
    event.target.value = "";
    return;
  }
  try {
    const result = await picoGame.loadResourcePack(files);
    showToast("Loaded " + result.name + " · " + result.textures + " textures");
  } catch (error) {
    console.error("[BoxCraft] Resource pack failed:", error);
    showToast(error && error.message ? error.message : "Could not load resource pack.");
  }
});

// =====================================================
// SETTINGS
// =====================================================

function loadSettings() {
  try {
    const saved = JSON.parse(
      localStorage.getItem("pico_gui_settings") || "{}"
    );

    $("themeSelect").value = ["storybook", "forest", "midnight", "sunset", "blackhole"].includes(saved.theme) ? saved.theme : "storybook";
    homeWorldMood = ["forest", "desert", "snow"].includes(saved.homeWorldMood) ? saved.homeWorldMood : "forest";
    $("menuTextSize").value = ["normal", "large", "largest"].includes(saved.menuTextSize) ? saved.menuTextSize : "normal";
    $("highContrast").checked = saved.highContrast === true;
    $("inputMode").value = ["auto", "pc", "touchscreen"].includes(saved.inputMode) ? saved.inputMode : "auto";
    $("sprintMode").value = ["hold", "toggle"].includes(saved.sprintMode) ? saved.sprintMode : "toggle";
    $("hudPosition").value = ["top-left", "top-center", "top-right", "center-left", "center-right", "bottom-left", "bottom-center", "bottom-right"].includes(saved.hudPosition) ? saved.hudPosition : "top-right";
    $("showPerformance").checked =
      saved.showPerformance !== false;

    $("reducedMotion").checked =
      saved.reducedMotion === true;

    $("hudScale").value = saved.hudScale || 100;
    $("renderDistance").value = saved.renderDistance || 4;
    $("fogMode").value = saved.fogMode || "balanced";
    $("brightnessMode").value = ["adaptive", "balanced", "darker"].includes(saved.brightnessMode) ? saved.brightnessMode : "adaptive";
    $("colorProfile").value = ["natural", "muted", "vibrant"].includes(saved.colorProfile) ? saved.colorProfile : "natural";
    $("textureFilter").value = "pixel";
    $("renderScale").value = saved.renderScale || 100;
    $("fieldOfView").value = saved.fieldOfView || 70;
    $("lookSensitivity").value = saved.lookSensitivity || 4;
    $("shaderWaterWaves").checked = saved.shaderWaterWaves !== false;
    $("shaderWaterShimmer").checked = saved.shaderWaterShimmer !== false;
    $("shaderColorGrading").checked = saved.shaderColorGrading !== false;
    $("shaderWarmLighting").checked = saved.shaderWarmLighting !== false;
    $("shaderTerrainDither").checked = saved.shaderTerrainDither !== false;
    $("shaderWaterTint").checked = saved.shaderWaterTint !== false;
    $("masterVolume").value = Number.isFinite(Number(saved.masterVolume)) ? saved.masterVolume : 90;
    $("sfxVolume").value = Number.isFinite(Number(saved.sfxVolume)) ? saved.sfxVolume : 100;
    $("ambienceVolume").value = Number.isFinite(Number(saved.ambienceVolume)) ? saved.ambienceVolume : 80;
    $("musicVolume").value = Number.isFinite(Number(saved.musicVolume)) ? saved.musicVolume : 55;
  } catch (error) {
    console.warn("Could not load GUI settings:", error);
  }

  applySettings();
}

function saveSettings() {
  const settings = {
    theme: $("themeSelect").value,
    homeWorldMood,
    menuTextSize: $("menuTextSize").value,
    highContrast: $("highContrast").checked,
    inputMode: $("inputMode").value,
    sprintMode: $("sprintMode").value,
    hudPosition: $("hudPosition").value,
    showPerformance: $("showPerformance").checked,
    reducedMotion: $("reducedMotion").checked,
    hudScale: Number($("hudScale").value),
    renderDistance: Number($("renderDistance").value),
    fogMode: $("fogMode").value,
    brightnessMode: $("brightnessMode").value,
    colorProfile: $("colorProfile").value,
    textureFilter: $("textureFilter").value,
    renderScale: Number($("renderScale").value),
    fieldOfView: Number($("fieldOfView").value),
    lookSensitivity: Number($("lookSensitivity").value),
    shaderWaterWaves: $("shaderWaterWaves").checked,
    shaderWaterShimmer: $("shaderWaterShimmer").checked,
    shaderColorGrading: $("shaderColorGrading").checked,
    shaderWarmLighting: $("shaderWarmLighting").checked,
    shaderTerrainDither: $("shaderTerrainDither").checked,
    shaderWaterTint: $("shaderWaterTint").checked,
    masterVolume: Number($("masterVolume").value),
    sfxVolume: Number($("sfxVolume").value),
    ambienceVolume: Number($("ambienceVolume").value),
    musicVolume: Number($("musicVolume").value)
  };

  try {
    localStorage.setItem(
      "pico_gui_settings",
      JSON.stringify(settings)
    );
  } catch (error) {
    console.warn("Could not save GUI settings:", error);
  }

  applySettings();
}

function applySettings() {
  document.body.dataset.theme = $("themeSelect").value;
  document.body.dataset.menuScale = $("menuTextSize").value;
  document.body.classList.toggle("high-contrast", $("highContrast").checked);
  $("homeScreen").dataset.worldMood = homeWorldMood;
  document.querySelectorAll("[data-home-mood]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.homeMood === homeWorldMood));
  });

  document.body.classList.toggle(
    "hide-performance",
    !$("showPerformance").checked
  );

  document.body.classList.toggle(
    "reduced-motion",
    $("reducedMotion").checked
  );

  document.documentElement.style.setProperty(
    "--pc-hud-scale",
    Number($("hudScale").value) / 100
  );

  if (picoGame && typeof picoGame.setInputMode === "function") {
    picoGame.setInputMode($("inputMode").value);
  }

  if (picoGame && typeof picoGame.setGraphicsSettings === "function") {
    picoGame.setGraphicsSettings({
      renderDistance: Number($("renderDistance").value),
      fogMode: $("fogMode").value,
      brightnessMode: $("brightnessMode").value,
      colorProfile: $("colorProfile").value,
      textureFilter: "pixel",
      renderScale: Number($("renderScale").value),
      fieldOfView: Number($("fieldOfView").value),
      lookSensitivity: Number($("lookSensitivity").value),
      sprintMode: $("sprintMode").value,
      hudPosition: $("hudPosition").value,
      waterWaves: $("shaderWaterWaves").checked,
      waterShimmer: $("shaderWaterShimmer").checked,
      colorGrading: $("shaderColorGrading").checked,
      warmLighting: $("shaderWarmLighting").checked,
      terrainDither: $("shaderTerrainDither").checked,
      waterTint: $("shaderWaterTint").checked
    });
  }

  if (picoGame && typeof picoGame.setAudioSettings === "function") {
    picoGame.setAudioSettings({
      masterVolume: Number($("masterVolume").value),
      sfxVolume: Number($("sfxVolume").value),
      ambienceVolume: Number($("ambienceVolume").value),
      musicVolume: Number($("musicVolume").value)
    });
  }
}

[
  "themeSelect",
  "menuTextSize",
  "highContrast",
  "inputMode",
  "sprintMode",
  "hudPosition",
  "showPerformance",
  "reducedMotion",
  "hudScale",
  "renderDistance",
  "fogMode",
  "brightnessMode",
  "colorProfile",
  "textureFilter",
  "renderScale",
  "fieldOfView",
  "lookSensitivity",
  "shaderWaterWaves",
  "shaderWaterShimmer",
  "shaderColorGrading",
  "shaderWarmLighting",
  "shaderTerrainDither",
  "shaderWaterTint",
  "masterVolume",
  "sfxVolume",
  "ambienceVolume",
  "musicVolume"
].forEach(id => {
  $(id).addEventListener("change", saveSettings);
  $(id).addEventListener("input", () => {
    if (id === "hudScale" || id === "masterVolume" || id === "sfxVolume" || id === "ambienceVolume" || id === "musicVolume") saveSettings();
  });
});

document.querySelectorAll("[data-home-mood]").forEach(button => {
  button.addEventListener("click", () => {
    homeWorldMood = button.dataset.homeMood;
    saveSettings();
  });
});

const launcherWelcome = document.querySelector(".launcher-welcome");
const launcherArt = document.querySelector(".launcher-art");
if (launcherWelcome && launcherArt) {
  launcherWelcome.addEventListener("pointermove", event => {
    if (document.body.classList.contains("reduced-motion")) return;
    const bounds = launcherWelcome.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    launcherArt.style.setProperty("--launcher-yaw", `${(x * 5).toFixed(2)}deg`);
    launcherArt.style.setProperty("--launcher-pitch", `${(y * -3).toFixed(2)}deg`);
  });
  launcherWelcome.addEventListener("pointerleave", () => {
    launcherArt.style.setProperty("--launcher-yaw", "0deg");
    launcherArt.style.setProperty("--launcher-pitch", "0deg");
  });
}

$("hudPosition").addEventListener("change", () => {
  if (picoGame && typeof picoGame.setGraphicsSettings === "function") {
    picoGame.setGraphicsSettings({ hudPosition: $("hudPosition").value, resetHudPosition: true });
  }
});

$("resetSettings").addEventListener("click", () => {
  $("themeSelect").value = "storybook";
  homeWorldMood = "forest";
  $("menuTextSize").value = "normal";
  $("highContrast").checked = false;
  $("inputMode").value = "auto";
  $("sprintMode").value = "toggle";
  $("hudPosition").value = "top-right";
  $("showPerformance").checked = true;
  $("reducedMotion").checked = false;
  $("hudScale").value = 100;
  $("renderDistance").value = 4;
  $("fogMode").value = "balanced";
  $("brightnessMode").value = "adaptive";
  $("colorProfile").value = "natural";
  $("textureFilter").value = "pixel";
  $("renderScale").value = 100;
  $("fieldOfView").value = 70;
  $("lookSensitivity").value = 4;
  $("shaderWaterWaves").checked = true;
  $("shaderWaterShimmer").checked = true;
  $("shaderColorGrading").checked = true;
  $("shaderWarmLighting").checked = true;
  $("shaderTerrainDither").checked = true;
  $("shaderWaterTint").checked = true;
  $("masterVolume").value = 90;
  $("sfxVolume").value = 100;
  $("ambienceVolume").value = 80;
  $("musicVolume").value = 55;

  if (picoGame && typeof picoGame.setGraphicsSettings === "function") {
    picoGame.setGraphicsSettings({ hudPosition:"top-right", resetHudPosition:true });
  }
  saveSettings();
  showToast("Settings reset.");
});

loadSettings();

// =====================================================
// BOXCRAFT GAME-CODE ROOMS
// =====================================================
let roomCode = "";
let roomRole = "";
let roomReady = false;
let roomPlayers = [];
let roomMatchActive = false;
let roomStateTick = 0;

function applyMatchRemotePlayers() {
  if (picoGame && picoGame.setRemotePlayers) {
    picoGame.setRemotePlayers(Array.from(matchRemotePlayers.values()));
  }
}

function receiveMatchPlayerState(message) {
  const player = message && message.player;
  if (!player || player.id == null || String(player.id) === String(myId)) return;
  const p = player.p || player;
  const x = Number(p.x), y = Number(p.y), z = Number(p.z);
  if (![x, y, z].every(Number.isFinite)) return;
  matchRemotePlayers.set(String(player.id), {
    id: String(player.id),
    name: String(player.name || "Player").slice(0, 16),
    skin: String(player.skin || "classic"),
    x, y, z,
    yaw: Number(p.yaw) || 0,
    pitch: Number(p.pitch) || 0,
    health: Number(p.health ?? 20),
    hunger: Number(p.hunger ?? 20),
    dead: !!p.dead || Number(p.health) <= 0,
    held: Number(p.held) || 0,
    offhand: Number(p.offhand) || 0,
    team: Number.isFinite(Number(p.team)) ? Number(p.team) : -1,
    selected: Number(p.selected) || 0
  });
  applyMatchRemotePlayers();
}

function syncMatchRoster(players) {
  if (!Array.isArray(players)) return;
  const present = new Set(players.map(player => String(player.id)));
  for (const id of matchRemotePlayers.keys()) {
    if (!present.has(String(id))) matchRemotePlayers.delete(id);
  }
  applyMatchRemotePlayers();
}

function clearMatchRemotePlayers() {
  matchRemotePlayers.clear();
  pendingMatchBlockEdits = [];
  if (picoGame && picoGame.setRemotePlayers) picoGame.setRemotePlayers([]);
}

function sendRoom(message) {
  if (!socket || socket.readyState !== 1) {
    showToast("Connect to the BoxCraft server first.");
    return false;
  }
  socket.send(JSON.stringify(message));
  return true;
}

// Normal multiplayer has its own private "world" room, separate from minigame rooms.
let worldRoomCode = "";
let worldRoomSeed = "";
let worldRoomTime = null;
let worldRoomIntent = false;
let worldRoomReady = false;
let worldRoomStarted = false;
let worldRoomRole = "";
let worldRoomMode = "survival";
let worldRoomName = "My BoxCraft World";
let worldRoomPlayers = [];
let worldChunkSyncBusy = false;
const worldChunkSyncSent = new Set();
const worldChunkSyncInFlight = new Set();
let worldChunkSyncCenter = "";
let worldChunkSyncPending = false;
let worldChunkTransferSerial = 0;
let worldChunkSyncRetryTimer = null;

function clearWorldChunkSyncRetry() {
  if (worldChunkSyncRetryTimer !== null) clearTimeout(worldChunkSyncRetryTimer);
  worldChunkSyncRetryTimer = null;
}

function scheduleWorldChunkSyncRetry(delayMs = 3000) {
  if (worldChunkSyncRetryTimer !== null) return;
  worldChunkSyncRetryTimer = setTimeout(() => {
    worldChunkSyncRetryTimer = null;
    if (worldRoomRole === "host" && worldRoomStarted && picoGame && socket && socket.readyState === 1) {
      syncPicoTerrainChunks().catch(error => console.warn("Pico terrain retry failed", error));
    }
  }, delayMs);
}

async function sendWorldChunkSnapshot(cx, cz) {
  if (!picoGame || !worldRoomCode || !worldRoomStarted || !socket || socket.readyState !== 1 ||
      typeof picoGame.exportChunk !== "function") return false;
  const key = String(cx) + "," + String(cz);
  if (worldChunkSyncSent.has(key) || worldChunkSyncInFlight.has(key)) return true;
  worldChunkSyncInFlight.add(key);
  try {
    const snapshot = await picoGame.exportChunk(cx, cz, 15000);
    const payload = String(snapshot.data || "");
    if (!payload || payload.length > 20000) throw new Error("Chunk export exceeded the Pico transfer limit.");
    const partSize = 5200;
    const total = Math.ceil(payload.length / partSize);
    if (total < 1 || total > 4) throw new Error("Chunk requires too many WebSocket parts.");
    const transfer = "wc" + (++worldChunkTransferSerial).toString(36) + Date.now().toString(36);
    for (let part = 0; part < total; part++) {
      const sent = sendRoom({
        t: "chunk_data_part", transfer, cx, cz,
        min_y: snapshot.minY, height: snapshot.height,
        block_count: snapshot.blockCount, format: snapshot.format,
        part, total, data: payload.slice(part * partSize, (part + 1) * partSize)
      });
      if (!sent) throw new Error("Pico WebSocket is not connected.");
    }
    // Release the in-flight lock if the acknowledgement is lost.
    setTimeout(() => worldChunkSyncInFlight.delete(key), 12000);
    return true;
  } catch (error) {
    worldChunkSyncInFlight.delete(key);
    throw error;
  }
}

async function syncPicoTerrainChunks() {
  if (!picoGame || !worldRoomCode || !worldRoomStarted ||
      worldRoomRole !== "host" || !socket || socket.readyState !== 1) return;
  if (worldChunkSyncBusy) { worldChunkSyncPending = true; return; }
  worldChunkSyncBusy = true;
  let targets = [];
  try {
    const state = picoGame.getState && picoGame.getState();
    if (!state || !state.player) return;
    const cx = Math.floor(Number(state.player.x || 0) / 16);
    const cz = Math.floor(Number(state.player.z || 0) / 16);
    targets = [[cx, cz], [cx + 1, cz], [cx - 1, cz], [cx, cz + 1], [cx, cz - 1]];
    const keep = new Set(targets.map(([x, z]) => String(x) + "," + String(z)));
    for (const key of Array.from(worldChunkSyncSent)) if (!keep.has(key)) worldChunkSyncSent.delete(key);
    for (const key of Array.from(worldChunkSyncInFlight)) if (!keep.has(key)) worldChunkSyncInFlight.delete(key);
    for (const [x, z] of targets) {
      if (!worldRoomCode || !socket || socket.readyState !== 1) break;
      try { await sendWorldChunkSnapshot(x, z); }
      catch (error) { console.warn("BoxCraft chunk export failed", x, z, error); }
      await new Promise(resolve => setTimeout(resolve, 80));
    }
  } finally {
    worldChunkSyncBusy = false;
    if (worldChunkSyncPending) {
      worldChunkSyncPending = false;
      setTimeout(() => syncPicoTerrainChunks().catch(error => console.warn("Pico terrain sync failed", error)), 250);
    } else if (targets.length && targets.some(([x, z]) => !worldChunkSyncSent.has(String(x) + "," + String(z))) &&
               worldRoomRole === "host" && worldRoomStarted) {
      // A failed export or lost acknowledgement must be retried at the same
      // position; the old code retried only after the player changed chunks.
      scheduleWorldChunkSyncRetry(3000);
    }
  }
}

let remoteWorldPlayers = [];
let remoteWorldBlocks = [];
// Buffer block deltas that arrive while a joining client's world is starting.
let pendingWorldBlockEdits = [];
const MAX_PENDING_WORLD_EDITS = 1024;
function queueWorldBlockEdit(edit) {
  const x = Number(edit && edit.x), y = Number(edit && edit.y), z = Number(edit && edit.z);
  const block = Number(edit && edit.block);
  if (![x,y,z,block].every(Number.isFinite) || ![x,y,z,block].every(Number.isInteger) ||
      block < 0 || block > 130) return;
  pendingWorldBlockEdits.push({x,y,z,block});
  if (pendingWorldBlockEdits.length > MAX_PENDING_WORLD_EDITS) {
    pendingWorldBlockEdits.splice(0, pendingWorldBlockEdits.length - MAX_PENDING_WORLD_EDITS);
  }
}
function applyPendingWorldBlockEdits(game) {
  if (!game || !game.applyRemoteBlock) return;
  for (const edit of pendingWorldBlockEdits.splice(0)) {
    game.applyRemoteBlock(edit.x,edit.y,edit.z,edit.block);
  }
}
let worldPositionTick = 0;

function applyWorldPlayers(list) {
  remoteWorldPlayers = Array.isArray(list) ? list : [];
  if (picoGame && picoGame.setRemotePlayers) picoGame.setRemotePlayers(remoteWorldPlayers);
  const count = remoteWorldPlayers.length;
  $("playerCount").textContent = count + " player" + (count === 1 ? "" : "s") + " in this world";
}

function applyWorldSnapshot(data) {
  remoteWorldBlocks = Array.isArray(data.blocks) ? data.blocks : [];
  if (Number.isFinite(Number(data.time))) {
    worldRoomTime = Number(data.time);
    if (picoGame && picoGame.setWorldTime) picoGame.setWorldTime(worldRoomTime);
  }
  if (worldEngineReady && picoGame && picoGame.applyRemoteBlock) {
    for (const entry of remoteWorldBlocks) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const parts = String(entry[0]).split(',').map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) picoGame.applyRemoteBlock(parts[0],parts[1],parts[2],Number(entry[1])||0);
    }
    applyPendingWorldBlockEdits(picoGame);
  }
  applyWorldPlayers(data.players || []);
}

function renderWorldRoom(data) {
  if (data.code) worldRoomCode = data.code;
  if (data.seed != null) {
    worldRoomSeed = String(data.seed);
    $("worldRoomSeed").value = worldRoomSeed;
  }
  if (data.mode === "creative" || data.mode === "survival") {
    worldRoomMode = data.mode;
    $("worldRoomMode").value = worldRoomMode;
  }
  if (data.world_name) {
    worldRoomName = String(data.world_name).slice(0, 24);
    $("worldRoomName").value = worldRoomName;
  }
  if (data.code) $("worldRoomCode").value = data.code;
  if (Array.isArray(data.players)) worldRoomPlayers = data.players;
  if (typeof data.started === "boolean") worldRoomStarted = data.started;

  const joined = !!worldRoomCode;
  const me = worldRoomPlayers.find(p => String(p.id) === String(myId));
  if (me) {
    worldRoomReady = !!me.ready;
    worldRoomRole = me.host ? "host" : "player";
  }
  const readyCount = worldRoomPlayers.filter(p => p.ready).length;
  const playerCount = worldRoomPlayers.length;
  const allReady = playerCount >= 2 && readyCount === playerCount;

  $("worldRoomStatus").textContent = joined
    ? "WORLD " + worldRoomCode + " · " + (worldRoomStarted ? "World running" : (data.status || "Waiting for players"))
    : (data.status || "Not in a lobby");
  $("worldRoomReadyCount").textContent = readyCount + " / " + playerCount + " ready";
  $("copyWorldRoomCode").disabled = !worldRoomCode;
  $("worldRoomPlayerList").innerHTML = "";
  if (playerCount) {
    for (const player of worldRoomPlayers) {
      const row = document.createElement("div");
      row.className = "world-room-player";
      const name = document.createElement("span");
      name.textContent = player.name + (player.host ? " · HOST" : "");
      const ready = document.createElement("span");
      ready.className = player.ready ? "player-ready" : "player-waiting";
      ready.textContent = player.ready ? "READY ✓" : "NOT READY";
      row.append(name, ready);
      $("worldRoomPlayerList").appendChild(row);
    }
  } else {
    $("worldRoomPlayerList").textContent = joined ? "Waiting for players to join…" : "Connect, then create or join a lobby.";
  }
  $("playerCount").textContent = playerCount
    ? playerCount + " player" + (playerCount === 1 ? "" : "s") + " in this lobby"
    : "No players in a world yet.";

  $("leaveWorldRoom").disabled = !joined;
  $("createWorldRoom").disabled = joined;
  $("joinWorldRoom").disabled = joined;
  $("worldRoomCode").disabled = joined;
  $("worldRoomName").disabled = joined;
  $("worldRoomSeed").disabled = joined;
  $("worldRoomSeedRandom").disabled = joined;
  $("worldRoomMode").disabled = joined;
  $("readyWorldRoom").disabled = !joined || worldRoomStarted;
  $("readyWorldRoom").textContent = worldRoomReady ? "Cancel ready" : "Ready up";
  $("startWorldRoom").disabled = !joined || worldRoomRole !== "host" || !allReady || worldRoomStarted;
  $("startWorldRoom").textContent = worldRoomStarted ? "World started" : "Start world";
  $("networkBoard").style.opacity = joined ? "1" : ".35";
}

function createWorldRoom() {
  clearWorldChunkSyncRetry();
  worldChunkSyncSent.clear();
  worldChunkSyncInFlight.clear();
  worldChunkSyncCenter = "";
  worldChunkSyncPending = false;
  if (!socket || socket.readyState !== 1) {
    connectMultiplayer();
    $("worldRoomStatus").textContent = "Connecting… press Create lobby again when connected.";
    return;
  }
  worldRoomIntent = true;
  worldRoomCode = "";
  worldRoomSeed = "";
  worldRoomTime = null;
  worldRoomReady = false;
  worldRoomStarted = false;
  worldRoomRole = "host";
  const selectedSavedId = $("worldRoomSavedSelect").value;
  const selectedSavedWorld = selectedSavedId ? findSavedWorld(selectedSavedId) : null;
  if (selectedSavedWorld) {
    worldRoomMode = selectedSavedWorld.mode === "creative" ? "creative" : "survival";
    worldRoomName = String(selectedSavedWorld.name || "My BoxCraft World").slice(0,24);
    $("worldRoomName").value = worldRoomName;
    $("worldRoomSeed").value = String(selectedSavedWorld.seedDisplay || selectedSavedWorld.seed);
    $("worldRoomMode").value = worldRoomMode;
  } else {
    worldRoomMode = $("worldRoomMode").value === "creative" ? "creative" : "survival";
    worldRoomName = $("worldRoomName").value.trim().slice(0,24) || "My BoxCraft World";
  }
  let savedBlocks = [];
  if (selectedSavedWorld) {
    const data = readSavedWorldData(selectedSavedWorld);
    if (data && Array.isArray(data.edits)) savedBlocks = data.edits.slice(0,2500);
  }
  for (const id in players) delete players[id];
  worldRoomPlayers = [];
  remoteWorldPlayers = [];
  remoteWorldBlocks = [];
  if (picoGame && picoGame.setRemotePlayers) picoGame.setRemotePlayers([]);
  renderWorldRoom({status:"Creating your lobby…"});
  sendRoom({t:"room_create", game:"world", seed:$("worldRoomSeed").value.trim() || "12345",
    mode:worldRoomMode, world_name:worldRoomName, saved_blocks:savedBlocks,
    name:$("playerName").value.trim().slice(0,16) || "Player", skin:getPlayerSkin()});
}

function joinWorldRoom() {
  clearWorldChunkSyncRetry();
  worldChunkSyncSent.clear();
  worldChunkSyncInFlight.clear();
  worldChunkSyncCenter = "";
  worldChunkSyncPending = false;
  const code = $("worldRoomCode").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 6) {
    $("worldRoomStatus").textContent = "Enter the six-character lobby code.";
    return;
  }
  if (!socket || socket.readyState !== 1) {
    connectMultiplayer();
    $("worldRoomStatus").textContent = "Connecting… press Join lobby again when connected.";
    return;
  }
  worldRoomIntent = true;
  worldRoomCode = "";
  worldRoomSeed = "";
  worldRoomTime = null;
  worldRoomReady = false;
  worldRoomStarted = false;
  worldRoomRole = "player";
  worldRoomPlayers = [];
  for (const id in players) delete players[id];
  remoteWorldPlayers = [];
  remoteWorldBlocks = [];
  if (picoGame && picoGame.setRemotePlayers) picoGame.setRemotePlayers([]);
  renderWorldRoom({status:"Joining lobby…"});
  sendRoom({t:"room_join", code, name:$("playerName").value.trim().slice(0,16) || "Player", skin:getPlayerSkin()});
}

function resetWorldRoomState(statusText) {
  clearWorldChunkSyncRetry();
  worldChunkSyncSent.clear();
  worldChunkSyncInFlight.clear();
  worldChunkSyncCenter = "";
  worldChunkSyncPending = false;
  pendingWorldBlockEdits = [];
  worldEngineReady = false;
  worldRoomCode = "";
  worldRoomSeed = "";
  worldRoomTime = null;
  worldRoomIntent = false;
  worldRoomReady = false;
  worldRoomStarted = false;
  worldRoomRole = "";
  worldRoomPlayers = [];
  remoteWorldPlayers = [];
  remoteWorldBlocks = [];
  for (const id in players) delete players[id];
  if (picoGame && picoGame.setRemotePlayers) picoGame.setRemotePlayers([]);
  renderWorldRoom({status:statusText || "Not in a lobby"});
}

function leaveWorldRoom() {
  if (!worldRoomCode) return;
  sendRoom({t:"room_leave"});
  resetWorldRoomState("You left the lobby.");
}

$("createWorldRoom").addEventListener("click", createWorldRoom);
$("joinWorldRoom").addEventListener("click", joinWorldRoom);
$("leaveWorldRoom").addEventListener("click", leaveWorldRoom);
$("readyWorldRoom").addEventListener("click", () => {
  if (!worldRoomCode || worldRoomStarted) return;
  worldRoomReady = !worldRoomReady;
  $("readyWorldRoom").textContent = worldRoomReady ? "Cancel ready" : "Ready up";
  sendRoom({t:"room_ready", ready:worldRoomReady});
});
$("startWorldRoom").addEventListener("click", () => {
  if (worldRoomRole === "host" && worldRoomCode && !worldRoomStarted) {
    sendRoom({t:"room_start"});
  }
});

function renderRoom(data) {
  if (data.code) roomCode = data.code;
  if (data.players) roomPlayers = data.players;
  const codeText = roomCode ? "ROOM " + roomCode : "Not in a lobby";
  $("miniLobbyStatus").textContent = codeText + (data.status ? " · " + data.status : "");
  if (roomCode) $("miniRoomCode").value = roomCode;
  $("copyMiniRoomCode").disabled = !roomCode;
  $("miniLobbyPlayers").textContent = roomPlayers.map(p => p.name + (p.ready ? " ✓" : " · waiting") + (p.host ? " (host)" : "")).join("   |   ");
  $("readyMiniRoom").disabled = !roomCode || roomMatchActive;
  $("startMiniRoom").disabled = roomRole !== "host" || roomPlayers.length < 2 || roomPlayers.some(p => !p.ready) || roomMatchActive;
  $("readyMiniRoom").textContent = roomReady ? "Not ready" : "Ready up";
}

function createMiniRoom() {
  if (!selectedOnlineMini) { showToast("Choose a minigame first."); return; }
  if (!socket || socket.readyState !== 1) { connectMultiplayer(); showToast("Connect first, then create your room."); return; }
  roomCode = ""; roomMatchActive = false; roomPlayers = [];
  clearMatchRemotePlayers();
  roomRole = "host"; roomReady = true;
  sendRoom({t:"room_create", game:selectedOnlineMini.type, name:$("playerName").value.trim().slice(0,16) || "Player", skin:getPlayerSkin()});
}
function joinMiniRoom() {
  const code = $("miniRoomCode").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 6) { showToast("Enter the six-character room code."); return; }
  if (!socket || socket.readyState !== 1) { connectMultiplayer(); showToast("Connect first, then join the code."); return; }
  roomCode = ""; roomMatchActive = false; roomPlayers = [];
  clearMatchRemotePlayers();
  roomRole = "player"; roomReady = false;
  sendRoom({t:"room_join", code, name:$("playerName").value.trim().slice(0,16) || "Player", skin:getPlayerSkin()});
}
$("createMiniRoom").addEventListener("click", createMiniRoom);
$("joinMiniRoom").addEventListener("click", joinMiniRoom);
$("readyMiniRoom").addEventListener("click", () => { if (!roomCode) return; roomReady = !roomReady; sendRoom({t:"room_ready", ready:roomReady}); });
$("startMiniRoom").addEventListener("click", () => { if (roomRole === "host") sendRoom({t:"room_start"}); });

let hitMarkerTimer = null;
function flashHitMarker() {
  const marker = $("pcHitMarker");
  if (!marker) return;
  marker.classList.add("show");
  if (hitMarkerTimer) clearTimeout(hitMarkerTimer);
  hitMarkerTimer = setTimeout(() => marker.classList.remove("show"), 170);
}

function handleRoomMessage(data) {
  if (data.t === "chunk_data_ack") {
    const key = String(data.cx) + "," + String(data.cz);
    worldChunkSyncInFlight.delete(key);
    worldChunkSyncSent.add(key);
    console.info("[BoxCraft] Pico cached generated terrain chunk", key,
      "Base64 chars:", data.encoded_chars);
    return;
  }
  if (data.t === "item_drop" && data.drop && picoGame && picoGame.setRemoteItemDrop) {
    picoGame.setRemoteItemDrop(data.drop);
  } else if (data.t === "item_pickup" && picoGame) {
    if (String(data.by) === String(myId) && picoGame.confirmItemPickup) picoGame.confirmItemPickup(data.uid);
    else if (picoGame.removeItemDrop) picoGame.removeItemDrop(data.uid);
  } else if (data.t === "item_pickup_denied" && picoGame && picoGame.denyItemPickup) {
    picoGame.denyItemPickup(data.uid);
  } else if (data.t === "world_hit") {
    if (String(data.id) === String(myId)) { flashHitMarker(); if (picoGame && picoGame.playSoundEffect) picoGame.playSoundEffect("hit", 0); }
    if (String(data.target) === String(myId) && picoGame && picoGame.damagePlayer) { picoGame.damagePlayer(Number(data.damage)||1); if (picoGame.playSoundEffect) picoGame.playSoundEffect("hit", 0); showToast("Hit by " + String(data.name||"another player") + "!"); }
  } else if (data.t === "world_snapshot") {
    applyWorldSnapshot(data);
  } else if (data.t === "player_update") {
    applyWorldPlayers(data.players || []);
  } else if (data.t === "world_time") {
    const time = Number(data.time);
    if (Number.isFinite(time)) {
      worldRoomTime = time;
      if (picoGame && picoGame.setWorldTime) picoGame.setWorldTime(time);
    }
  } else if (data.t === "block_set") {
    if (String(data.id) !== String(myId)) {
      if (worldEngineReady && picoGame && picoGame.applyRemoteBlock) {
        const x = Number(data.x), y = Number(data.y), z = Number(data.z), block = Number(data.block);
        if ([x,y,z,block].every(Number.isFinite)) picoGame.applyRemoteBlock(x,y,z,block);
        else queueWorldBlockEdit(data);
      } else {
        queueWorldBlockEdit(data);
      }
    }
  } else if (data.t === "world_left") {
    resetWorldRoomState("You left the world.");
  } else if (data.t === "inventory_update" && picoGame && picoGame.setState) {
    // Update local inventory from server
    const remoteInventory = data.inventory || {};
    const invArray = [];
    for (let i = 0; i < 36; i++) {
      const count = remoteInventory[String(i)] || 0;
      if (count > 0) {
        invArray.push({ id: i, count: count });
      }
    }
    if (picoGame.setState) picoGame.setState({ inventory: invArray });
  } else if ((data.game === "world") && (data.t === "room_created" || data.t === "room_joined" || data.t === "room_update")) {
    worldRoomIntent = true;
    if (data.code) worldRoomCode = data.code;
    renderWorldRoom(data);
  } else if (data.t === "world_start") {
    worldRoomIntent = false;
    worldRoomCode = data.code || worldRoomCode;
    worldRoomSeed = String(data.seed || worldRoomSeed || "12345");
    worldRoomMode = data.mode === "creative" ? "creative" : "survival";
    worldRoomName = String(data.world_name || worldRoomName || "My BoxCraft World").slice(0,24);
    worldRoomTime = Number.isFinite(Number(data.time)) ? Number(data.time) : 0.25;
    worldRoomStarted = true;
    worldRoomPlayers = Array.isArray(data.players) ? data.players : worldRoomPlayers;
    remoteWorldPlayers = Array.isArray(data.avatars) ? data.avatars : [];
    remoteWorldBlocks = Array.isArray(data.blocks) ? data.blocks : [];
    selectedMode = worldRoomMode;
    updateModeCards();
    startGame();
  } else if (data.t === "room_created" || data.t === "room_joined" || data.t === "room_update") {
    if (data.game && data.game !== "world") {
      worldRoomCode = ""; worldRoomSeed = ""; remoteWorldPlayers = []; remoteWorldBlocks = [];
      syncMatchRoster(data.players || []);
    }
    renderRoom(data);
  } else if (data.t === "room_error") {
    if (worldRoomIntent || worldRoomCode) {
      $("worldRoomStatus").textContent = data.message || "World lobby error";
      if (currentScreen === "minecraftPlayersScreen") $("minecraftWorldsStatus").textContent = data.message || "Could not join that world.";
      worldRoomIntent = false;
    } else {
      $("miniLobbyStatus").textContent = data.message || "Room error";
    }
    showToast(data.message || "Room error");
  } else if (data.t === "match_start") {
    roomMatchActive = true;
    roomCode = data.code || roomCode;
    matchRemotePlayers.clear();
    renderRoom({code:roomCode, players:data.players || roomPlayers, status:"Match started · " + data.game});
    const def = Object.values(MINIGAMES).find(g => g.type === data.game);
    if (def && !picoGame) startGame({...def, seed:data.seed});
    else if (def && picoGame) showToast("Host started " + def.name + ".");
  } else if (data.t === "match_event") {
    if (data.event === "block_set" && data.id != null && String(data.id) !== String(myId)) {
      const edit = data.data || {};
      const x = Number(edit.x), y = Number(edit.y), z = Number(edit.z), block = Number(edit.block);
      if ([x,y,z,block].every(Number.isFinite)) {
        if (minigameWorldReady && picoGame && picoGame.applyRemoteBlock) picoGame.applyRemoteBlock(x,y,z,block);
        else pendingMatchBlockEdits.push({x,y,z,block});
      }
    } else if (data.event === "player_hit") {
      if (String(data.id) === String(myId)) { flashHitMarker(); if (picoGame && picoGame.playSoundEffect) picoGame.playSoundEffect("hit", 0); }
      const hit = data.data || {};
      if (String(hit.target) === String(myId) && picoGame && typeof picoGame.damagePlayer === "function") {
        const wasDead = !!picoGame.getState().dead;
        picoGame.damagePlayer(Math.max(1,Math.min(8,Number(hit.damage)||1)));
        if (picoGame.playSoundEffect) picoGame.playSoundEffect("hit", 0);
        const after = picoGame.getState();
        showToast("Hit by "+String(data.name||"another player")+"!");
        if (!wasDead && after.dead) sendRoom({t:"match_event",event:"player_eliminated",data:{target:String(myId),killer:String(data.id)}});
      }
    } else if (data.event === "hide_player_tagged") {
      const taggedId = String((data.data || {}).target);
      if (activeMinigame && activeMinigame.type === "hide_seek") {
        activeMinigame.taggedPlayers = activeMinigame.taggedPlayers || new Set();
        activeMinigame.taggedPlayers.add(taggedId);
        if (taggedId === String(myId)) {
          showToast("You were found and tagged!");
          if (picoGame && picoGame.setPaused) picoGame.setPaused(true);
        } else if (activeMinigame.role === "seeker") showToast("Hider tagged: " + (data.name || "Player"));
      }
    } else if (data.event === "arena_eliminated") {
      const outId = String((data.data || {}).player || data.id);
      if (activeMinigame && activeMinigame.type === "spleef") {
        activeMinigame.eliminatedPlayers = activeMinigame.eliminatedPlayers || new Set();
        activeMinigame.eliminatedPlayers.add(outId);
        if (outId === String(myId)) {
          showToast("You fell! You are out of this Spleef round.");
          if (picoGame && picoGame.setPaused) picoGame.setPaused(true);
        } else showToast("A player fell from the Spleef arena.");
      }
    } else if (data.event === "player_eliminated") {
      const result = data.data || {};
      if (activeMinigame && activeMinigame.type === "pvp" && String(result.killer) === String(myId)) {
        activeMinigame.kills = (activeMinigame.kills||0)+1;
        showToast("Elimination! Total kills: "+activeMinigame.kills);
      }
    }
    window.dispatchEvent(new CustomEvent("picocraft:match-event", {detail:data}));
  } else if (data.t === "match_state") {
    receiveMatchPlayerState(data);
    window.dispatchEvent(new CustomEvent("picocraft:match-state", {detail:data}));
  }
}

// Keep the Pico authoritative for room/lobby metadata. Send a small player
// heartbeat, not world meshes or full chunk data, to protect its RAM/bandwidth.
setInterval(() => {
  if (!roomCode || !roomMatchActive || !picoGame || !socket || socket.readyState !== 1) return;
  const now = Date.now();
  if (now - roomStateTick < 180) return;
  roomStateTick = now;
  const s = picoGame.getState && picoGame.getState();
  if (s && s.player) sendRoom({t:"match_state", p:{
    x:+s.player.x.toFixed(2), y:+s.player.y.toFixed(2), z:+s.player.z.toFixed(2),
    yaw:+(s.player.yaw||0).toFixed(3), pitch:+(s.player.pitch||0).toFixed(3),
    health:s.health, hunger:s.hunger, dead:!!s.dead,
    selected:Number(s.selectedSlot)||0,
    held:s.inventory && s.inventory[s.selectedSlot] ? Number(s.inventory[s.selectedSlot].id)||0 : 0,
    offhand:s.offhand ? Number(s.offhand.id)||0 : 0,
    team:activeMinigame && activeMinigame.type === "bedwars" ? Number(activeMinigame.teamIndex)||0 :
      activeMinigame && activeMinigame.type === "hide_seek" ? (activeMinigame.role === "seeker" ? 1 : 0) : -1
  }});
}, 180);

// Normal-world multiplayer: send compact transforms at 10 Hz. The engine
// interpolates snapshots between packets to keep remote movement continuous.
setInterval(() => {
  if (!worldRoomCode || !picoGame || !socket || socket.readyState !== 1) return;
  const now = Date.now();
  if (now - worldPositionTick < 100) return;
  worldPositionTick = now;
  const s = picoGame.getState && picoGame.getState();
  if (!s || !s.player) return;
  if (worldRoomRole === "host" && worldRoomStarted) {
    const center = Math.floor(Number(s.player.x || 0) / 16) + "," + Math.floor(Number(s.player.z || 0) / 16);
    if (center !== worldChunkSyncCenter) {
      worldChunkSyncCenter = center;
      syncPicoTerrainChunks().catch(error => console.warn("Pico terrain sync failed", error));
    }
  }
  const selected = Math.max(0, Math.min(8, Number(s.selectedSlot) || 0));
  const held = s.inventory && s.inventory[selected] ? Number(s.inventory[selected].id) || 0 : 0;

  // Send inventory as dict format expected by server: {"slotIndex": count}
  const serverInventory = s.inventory.reduce((acc, slot, i) => {
    if (slot && slot.count > 0) acc[i] = slot.count;
    return acc;
  }, {});

  sendRoom({t:"pos3d", p:{
    x:+s.player.x.toFixed(2), y:+s.player.y.toFixed(2), z:+s.player.z.toFixed(2),
    yaw:+(s.player.yaw||0).toFixed(3), pitch:+(s.player.pitch||0).toFixed(3),
    health:Number(s.health)||0, hunger:Number(s.hunger)||0, dead:!!s.dead,
    selected, held, offhand:s.offhand && Number(s.offhand.id)||0, worldTime:Number(s.worldTime)||0, inventory:serverInventory
  }});
}, 150);

// =====================================================
// JOIN MINECRAFT PLAYERS — live BoxCraft world browser
// =====================================================

let minecraftWorldList = [];

function openMinecraftPlayers() {
  openMenu("minecraftPlayersScreen");
  if (socket && socket.readyState === 1) {
    requestMinecraftWorldList();
  } else {
    $("minecraftWorldsStatus").textContent = "Connecting to the BoxCraft server…";
    connectMultiplayer();
  }
}

function requestMinecraftWorldList() {
  if (!socket || socket.readyState !== 1) {
    $("minecraftWorldsStatus").textContent = "Not connected. Connecting to BoxCraft…";
    connectMultiplayer();
    return;
  }
  $("minecraftWorldsStatus").textContent = "Checking for worlds with Minecraft Java players…";
  socket.send(JSON.stringify({t:"minecraft_worlds_list"}));
}

function renderMinecraftWorldList(data) {
  minecraftWorldList = Array.isArray(data.worlds) ? data.worlds : [];
  const target = $("minecraftWorldList");
  target.replaceChildren();
  if (!minecraftWorldList.length) {
    const empty = document.createElement("div");
    empty.className = "minecraft-world-empty";
    empty.textContent = "No active BoxCraft worlds currently have Minecraft Java players connected. Ask a Java player to join a BoxCraft world first, then refresh this list.";
    target.appendChild(empty);
    $("minecraftWorldsStatus").textContent = "No Java-player worlds found on this BoxCraft server.";
    return;
  }

  const totalJava = minecraftWorldList.reduce((sum, world) => sum + (Number(world.java_player_count) || 0), 0);
  $("minecraftWorldsStatus").textContent = minecraftWorldList.length + " world" + (minecraftWorldList.length === 1 ? "" : "s") + " found · " + totalJava + " Minecraft Java player" + (totalJava === 1 ? "" : "s") + " online.";

  for (const world of minecraftWorldList) {
    const card = document.createElement("article");
    card.className = "minecraft-world-card";

    const head = document.createElement("div");
    head.className = "minecraft-world-card-head";
    const title = document.createElement("h3");
    title.textContent = String(world.world_name || "BoxCraft World");
    const online = document.createElement("span");
    online.className = "minecraft-world-online";
    online.textContent = "JAVA ONLINE";
    head.append(title, online);

    const meta = document.createElement("div");
    meta.className = "minecraft-world-meta";
    const facts = [
      String(world.mode || "survival").toUpperCase(),
      (Number(world.player_count) || 0) + "/" + (Number(world.max_players) || 4) + " players",
      (Number(world.java_player_count) || 0) + " Java"
    ];
    for (const fact of facts) {
      const chip = document.createElement("span");
      chip.textContent = fact;
      meta.appendChild(chip);
    }

    const names = document.createElement("p");
    names.className = "minecraft-world-player-names";
    const listedNames = Array.isArray(world.players) ? world.players : [];
    names.textContent = listedNames.length ? "Players: " + listedNames.join(", ") : "Java players are online.";

    const join = document.createElement("button");
    join.type = "button";
    join.className = "primary";
    join.textContent = "Join this world →";
    const full = Number(world.player_count) >= Number(world.max_players || 4);
    join.disabled = full;
    if (full) join.textContent = "World is full";
    join.addEventListener("click", () => joinMinecraftPlayerWorld(String(world.code || "")));

    card.append(head, meta, names, join);
    target.appendChild(card);
  }
}

function joinMinecraftPlayerWorld(rawCode) {
  const code = String(rawCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  if (code.length !== 6) {
    $("minecraftWorldsStatus").textContent = "That world has an invalid join code. Refresh the list.";
    return;
  }
  if (!socket || socket.readyState !== 1) {
    $("minecraftWorldsStatus").textContent = "Not connected. Reconnect before joining.";
    connectMultiplayer();
    return;
  }
  if (picoGame) {
    showToast("Exit your current world before joining another one.");
    return;
  }

  clearWorldChunkSyncRetry();
  worldChunkSyncSent.clear();
  worldChunkSyncInFlight.clear();
  worldChunkSyncCenter = "";
  worldChunkSyncPending = false;
  worldRoomIntent = true;
  worldRoomCode = "";
  worldRoomSeed = "";
  worldRoomTime = null;
  worldRoomReady = false;
  worldRoomStarted = false;
  worldRoomRole = "player";
  worldRoomPlayers = [];
  remoteWorldPlayers = [];
  remoteWorldBlocks = [];
  pendingWorldBlockEdits = [];
  if (picoGame && picoGame.setRemotePlayers) picoGame.setRemotePlayers([]);

  $("minecraftWorldsStatus").textContent = "Joining the world…";
  sendRoom({
    t:"room_join",
    code,
    source:"minecraft_world_browser",
    name:$("playerName").value.trim().slice(0, 16) || "Player",
    skin:getPlayerSkin()
  });
}

// =====================================================
// MULTIPLAYER POSITION BOARD
// =====================================================

const board = $("networkBoard");
const boardContext = board.getContext("2d");

let socket = null;
let boardActive = false;
let boardAnimation = false;
let myId = null;

const players = {};
try {
  const savedPlayerName = localStorage.getItem("picocraft-player-name");
  if (savedPlayerName && $("playerName")) $("playerName").value = savedPlayerName.slice(0,16);
} catch (_) {}

function getPlayerSkin() {
  const allowed = ["classic","forest","ember","ocean","violet","monochrome"];
  const value = $("playerSkin") ? $("playerSkin").value : "classic";
  return allowed.includes(value) ? value : "classic";
}
try {
  const storedSkin = localStorage.getItem("picocraft-player-skin");
  if (storedSkin && $("playerSkin")) $("playerSkin").value = storedSkin;
} catch (_) {}
if ($("playerSkin")) $("playerSkin").addEventListener("change", () => {
  try { localStorage.setItem("picocraft-player-skin", getPlayerSkin()); } catch (_) {}
  if (socket && socket.readyState === 1) sendRoom({t:"hello", n:$("playerName").value, skin:getPlayerSkin()});
});
async function copyRoomCodeFrom(inputId) {
  const field = $(inputId), value = field && field.value.trim().toUpperCase();
  if (!value) return;
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(value);
    else {
      const temporary = document.createElement("textarea");
      temporary.value = value; temporary.style.position="fixed"; temporary.style.opacity="0";
      document.body.appendChild(temporary); temporary.select(); document.execCommand("copy"); temporary.remove();
    }
    showToast("Room code copied: "+value);
  } catch (_) { showToast("Select and copy the room code manually."); }
}
$("copyWorldRoomCode").addEventListener("click", () => copyRoomCodeFrom("worldRoomCode"));
$("copyMiniRoomCode").addEventListener("click", () => copyRoomCodeFrom("miniRoomCode"));

async function connectMultiplayer() {
  if (socket && socket.readyState < 2) return;

  const name =
    $("playerName").value.trim().replace(/[<>]/g, "").slice(0, 16) || "Player";

  $("playerName").value = name;
  try { localStorage.setItem("picocraft-player-name", name); } catch (_) {}

  const address = $("serverAddress").value.trim();
  const isCompanionExtension = !!(globalThis.chrome && chrome.runtime && chrome.runtime.id);

  if (isCompanionExtension && !address) {
    $("multiStatus").textContent = "Enter your BoxCraft server address, for example 192.168.4.1:8000.";
    $("serverAddress").focus();
    return;
  }

  const protocol = (!address && location.protocol === "http:") ? "ws://" : "wss://";
  const cleanAddress = address.replace(/^https?:\/\//i, "").replace(/^wss?:\/\//i, "").replace(/\/.*$/, "");

  const url = address
    ? protocol + cleanAddress + "/ws"
    : protocol + location.host + "/ws";

  // Chrome extensions need the player to approve access to the chosen BoxCraft host.
  // Request only that host, and only when the player presses Connect.
  if (globalThis.chrome && chrome.runtime && chrome.runtime.id &&
      chrome.permissions && chrome.permissions.request) {
    try {
      const wsTarget = new URL(url);
      const requiredOrigin = (wsTarget.protocol === "ws:" ? "http://" : "https://") + wsTarget.host + "/*";
      const granted = await chrome.permissions.request({ origins: [requiredOrigin] });
      if (!granted) {
        $("multiStatus").textContent = "Permission was not granted for this BoxCraft server.";
        return;
      }
    } catch (permissionError) {
      $("multiStatus").textContent = "Could not authorize this server: " + permissionError.message;
      return;
    }
  }

  $("multiStatus").textContent = "Connecting...";

  try {
    const connection = new WebSocket(url);

    socket = connection;

    connection.onopen = () => {
      if (socket === connection) {
        $("multiStatus").textContent = "Connected to BoxCraft";
        connection.send(JSON.stringify({t:"hello", n:name, skin:getPlayerSkin()}));
      }
    };

    connection.onmessage = event => {
      if (socket !== connection) return;

      let data;

      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }

      if (data.t === "minecraft_worlds") {
        renderMinecraftWorldList(data);
      } else if (data.t === "hi") {
        myId = data.id;
        if (currentScreen === "minecraftPlayersScreen") requestMinecraftWorldList();
      } else if (data.t === "inventory_update" && picoGame && picoGame.setState) {
        // Update local inventory from server
        const remoteInventory = data.inventory || {};
        const invArray = [];
        for (let i = 0; i < 36; i++) {
          const count = remoteInventory[String(i)] || 0;
          if (count > 0) {
            invArray.push({ id: i, count: count });
          }
        }
        if (picoGame.setState) picoGame.setState({ inventory: invArray });
      } else if ((data.t && data.t.indexOf("room_") === 0) || ["match_start","match_event","match_state","world_start","world_snapshot","player_update","block_set","world_left","world_time","world_hit","item_drop","item_pickup","item_pickup_denied","inventory_update","chunk_data_ack"].includes(data.t)) {
        handleRoomMessage(data);
      } else if (data.t === "bye") {
        delete players[data.id];
        remoteWorldPlayers = remoteWorldPlayers.filter(p => String(p.id) !== String(data.id));
        if (picoGame && picoGame.setRemotePlayers) picoGame.setRemotePlayers(remoteWorldPlayers);
      } else if (data.t === "pos") {
        players[data.id] = data;
      } else if (data.t === "full") {
        $("multiStatus").textContent = "Server is full.";
      }
    };

    connection.onerror = () => {
      if (socket === connection) {
        $("multiStatus").textContent =
          "Connection error. Check your server.";
        if (currentScreen === "minecraftPlayersScreen") {
          $("minecraftWorldsStatus").textContent = "Connection error. Check the BoxCraft server address and try again.";
        }
      }
    };

    connection.onclose = () => {
      if (socket === connection) {
        $("multiStatus").textContent = "Disconnected";
        if (currentScreen === "minecraftPlayersScreen") {
          $("minecraftWorldsStatus").textContent = "Disconnected from BoxCraft. Refresh to reconnect.";
        }
      }
    };

  } catch (error) {
    $("multiStatus").textContent =
      "Could not connect: " + error.message;
  }
}

$("connectServer").addEventListener(
  "click",
  connectMultiplayer
);

function sendBoardPosition(event) {
  if (!worldRoomCode || !socket || socket.readyState !== 1) return;

  const rect = board.getBoundingClientRect();

  const point = event.touches
    ? event.touches[0]
    : event;

  const x = Math.round(
    (point.clientX - rect.left) * board.width / rect.width
  );

  const y = Math.round(
    (point.clientY - rect.top) * board.height / rect.height
  );

  const data = {
    t: "pos",
    id: myId,
    x,
    y,
    n: $("playerName").value.trim().slice(0,16) || "Player"
  };

  if (myId !== null) {
    players[myId] = data;
  }

  socket.send(JSON.stringify(data));
}

board.addEventListener("pointermove", sendBoardPosition);

board.addEventListener("pointerdown", event => {
  board.setPointerCapture(event.pointerId);
  sendBoardPosition(event);
});

function drawBoard() {
  if (currentScreen !== "multiScreen") {
    boardAnimation = false;
    return;
  }

  boardContext.clearRect(
    0, 0, board.width, board.height
  );

  boardContext.font = "12px Arial";

  let count = 0;

  for (const id in players) {
    const player = players[id];

    count++;

    boardContext.fillStyle =
      String(id) === String(myId)
        ? "#a4e477"
        : `hsl(${Number(id) * 70 % 360},80%,65%)`;

    boardContext.fillRect(
      player.x - 6,
      player.y - 6,
      12,
      12
    );

    if (player.n) {
      boardContext.fillStyle = "#fff";
      boardContext.fillText(
        player.n,
        player.x + 9,
        player.y + 4
      );
    }
  }

  $("playerCount").textContent =
    count + " player" + (count === 1 ? "" : "s");

  requestAnimationFrame(drawBoard);
}

function startBoard() {
  if (!boardAnimation) {
    boardAnimation = true;
    requestAnimationFrame(drawBoard);
  }
}

// =====================================================
// CLEANUP
// =====================================================

// Persist the current world as soon as the tab is backgrounded. The engine's
// save() writes a localStorage snapshot before its first asynchronous wait.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && picoGame) {
    picoGame.save().catch(() => {});
  }
});

window.addEventListener("pagehide", () => {
  if (picoGame) {
    picoGame.save().catch(() => {});
  }

  if (socket) {
    socket.close();
  }
});
