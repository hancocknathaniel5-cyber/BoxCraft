# BoxCraft update roadmap

The 80 candidate updates are being delivered in small, testable phases rather
than as one broad rewrite. Existing features are checked before each phase so
new work extends BoxCraft instead of duplicating it.

## Completed to date

- **#61 — Living title backdrop:** the existing voxel landscape now has
  drifting clouds and a slow day/night light cycle. The scene remains
  decorative and does not create or load a game world.
- **#62 — Continue world:** the home screen shows the most recently saved local
  world's name, mode, and seed, with a decorative miniature voxel preview. The
  action loads that save by its existing unique ID; save IDs and save formats
  are unchanged.
- **#64 — World mood previews:** Forest, Desert, and Snowy Peaks palettes can
  be previewed from the title screen. The choice persists locally, resets with
  other settings, and affects only the backdrop.
- **#61/#64 — 3D landscape preview:** the backdrop now has pointer-responsive
  depth, floating voxel accents, drifting cloud layers, and a three-mode 3D
  mood selector. Motion stops for reduced-motion users.
- **#68/#72 — Expanded home workspace:** saved-world facts, recent-adventure
  details, and an expanded customization area are now visible on the home
  surface. Texture choices include a live preview strip and a new Voidglass
  built-in pack.
- **#65 — Animated logo:** the title-screen block logo reveals with a subtle
  staggered animation on entry and respects reduced-motion preferences.
- **#78 — Button feedback:** general hover, press, and disabled states
  supplement the existing primary-button and keyboard-focus styling.
- **#79 — Accessibility and display options (menu UI):** persistent 110%/120%
  menu scaling, high-contrast styling, system reduced-motion support, stronger
  focus feedback, and browser pinch-zoom are available. In-world scaling stays
  separate from menu scaling; carry the display options through the in-world
  HUD work in phase 6.

## Existing foundations

These ideas already have related support in 10.1.7 and should be refined only
where a concrete gap remains: **#63** the primary world-library action,
**#68** saved-world cards, **#70** Creative/Survival mode cards, and **#80**
responsive CSS breakpoints. This is not a claim that every detail in those
ideas is complete.

## Remaining phases

1. **Menu and accessibility finish — #63, #66–67, #68–72, #77, #80.** The old
   hero panel has been replaced by an open landscape header and a card-based
   launchpad; the title backdrop cycle, mood previews, logo reveal, and button
   states are in place. Continue with the primary-action hierarchy,
   ambient-sound choice, guided world setup, consistent transitions,
   contextual tips, unified icons, and a page-by-page responsive pass. The
   browser zoom restriction is removed.
2. **World exploration — #1–10.** First define save ownership, storage limits,
   and compatibility with the current local library and Pico host. Then layer
   in landmarks, region travel, biomes, ruins, events, audio cues, and maps;
   persistent-main-world work must not replace or merge existing unique saves.
3. **Building tools — #11–19.** Establish selection and edit-history primitives
   before blueprints, transforms, undo/redo, variants, furniture, logic blocks,
   sculpting, galleries, and challenges.
4. **Creature ecology — #20–30.** Build a bounded entity/behavior lifecycle,
   then add habitat-driven wildlife, companions, tracking, journals, helpers,
   and optional guardian encounters.
5. **Multiplayer and community — #31–39.** Harden reconnect identity and room
   lifecycle before adding ownership permissions, protected plots, quests,
   guestbooks, group goals, spectator access, event scheduling, and postcards.
6. **HUD and overlays — #73–76, remaining #79.** Make layout preferences
   persistent and keyboard/touch operable, carry the display-accessibility
   options into gameplay, then refine quick actions, inventory, and the
   multiplayer panel without obscuring play.
7. **Minigames — #40–50.** Audit the existing Parkour, Bedwars, Skyblock,
   Oneblock, PvP, Spleef, and Hide & Seek code first; add only genuinely new
   modes and shared challenge infrastructure.
8. **Survival and progression — #51–60.** Audit current crafting, weather,
   movement, fishing, tools, achievements, and world systems before extending
   them with discoveries, camps, relics, puzzles, and restoration missions.

## Reference ZIP

`BoxCraft_MicroPython_Pico2W.zip` is a minimal Pico 2 W LED-control demo, not
the BoxCraft game server. Its fixed demo configuration is not copied into the
project; the full `main.py`, Wi-Fi handling, and world-save implementation
remain intact.
