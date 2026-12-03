// =========================================================================
// odnr/gameServer.js — Outlaw Desert: No Return Server (ES Module)
// 3D Spatial OGG Audio • Persistent Fallen Walker/Bot Wrecks • /odnr/sfx/
// 2700x2700 Biomes • True NPC Line-of-Sight & Ramp Physics • Bot Respawn
// =========================================================================

import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import {
  ODNR_CONFIG,
  BIOMES,
  PARTS,
  ITEMS,
  RARITIES,
  RARITY_ORDER,
  SCRAPS,
  SCRAP_ORDER,
  isRarityCraftable,
  getItemDef,
  getHighestRarityOfItems,
  addItemToSlots,
  removeSlotQty,
  splitSlotInArray,
  splitEmergencyRetreatLoot,
  createStarterBlueprint,
  createStarterPartInventory,
  createStarterHangarStash,
  computeWalkerStats,
  countBlueprintParts,
  getModulePos,
  getModuleRotRad,
  testModuleCollision,
  isPlayerBlockedByModules,
  getWalkerFloorHeightAt,
  resolveOnFootBuildingCollision,
  resolveKingdomWallCollision,
  resolveKingdomRampCollision,
  hasWorldLineOfSight,
  clampCannonRelativeYaw,
  getWalkerFootprint,
  getDesertHeight,
  generateProceduralDesertWorld
} from "./catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_KEY = "ODNR_SEASON_V1";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;
const WALK_SPEED = 11.5;
const SPRINT_SPEED = 17.5;
const JUMP_VEL = 10.6;
const GRAVITY = 26.0;
const SEASON_MS = 30 * 24 * 60 * 60 * 1000;

const ALLOWED_CLIENT_FILES = new Set([
  "index.html",
  "catalog.js",
  "clientNet.js",
  "clientWorld.js
