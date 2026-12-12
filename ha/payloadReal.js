// =========================================================================
// ha/payloadReal.js — HEAVY AIR real-world payloads (shared by server + client)
// One entry per aircraft: where the stores hang (stations), which weapons the real aircraft (and its operator) used,
// how many missiles it carries and how much bomb weight it lifts. Weapons of an allied nation are allowed where the real
// operator used them (ROC aircraft with US bombs, NVA aircraft with Soviet weapons, RAF/RCAF/JASDF with US missiles ...).
// Bomb weights are typical combat loads (not the absolute maximum with no fuel). Prototypes / fictional types get the load
// they were designed for.
//
// Station helpers (letters in `a` = what the station accepts: b bomb, i IR missile, r radar missile):
//   w(lat, a, kg, f)  mirrored wing pair at `lat` (fraction of the half span). f: "g" glove = fixed inner wing (never moves,
//                     not lost with the outer wing), "t" wing-tip rail, "s" swivelling pylon on a swing-wing panel (turns with the
//                     panel and stays aligned with the airflow), "o" over-wing rail
//   c(a, kg, z, x)    one fuselage station (z = along the body -0.5 tail .. +0.5 nose, x = sideways, -1..1 of the body half width)
//   fp(a, kg, z, x)   a left/right pair of fuselage stations (semi-recessed missiles, conformal tanks, tunnel)
//   bay(n, a, kg)     n internal stations (bomb bay / stealth weapon bay): invisible from outside
// kg = heaviest single store that station takes (0 = no limit).
// Entry: { st, ir, rd, ni, nr, b, kg, nb }   ir / rd = missile pools, ni / nr = factory IR / radar missile count (ni + nr = most
// missiles carried), b = bomb pool, kg = bomb weight, nb = most bombs (default: number of bomb stations).
// =========================================================================

const w = (lat, a, kg = 0, f = "") => ({ g: "w", lat, a, kg, f });
const glove = (a, kg = 0, lat = 0.12) => w(lat, a, kg, "g");
const tip = (a = "i") => w(1, a, 0, "t");
const sw = (lat, a, kg = 0) => w(lat, a, kg, "s");
const ow = (lat, a = "i") => w(lat, a, 0, "o");
const c = (a, kg = 0, z = 0, x = 0) => ({ g: "c", a, kg, z, x });
const fp = (a, kg = 0, z = 0, x = 0.9) => [c(a, kg, z, -x), c(a, kg, z, x)];
const bay = (n, a = "b", kg = 0) => ({ g: "bay", n, a, kg });

export const REAL_PAYLOAD = {};
const R = (ids, e) => { for (const id of ids.split(/\s+/).filter(Boolean)) REAL_PAYLOAD[id] = { ...e, st: (e.st || []).flat() }; };
const NONE = { st: [] };

// ---------------------------------------------------------------- shared airframe layouts
// F-4 Phantom: centre-line, inner (with AIM-9 side rails) and outer wing pylons, 4 Sparrow wells
const F4 = [c("b", 1000), w(0.3, "b", 1000), w(0.24, "i"), w(0.37, "i"), w(0.58, "b", 1000), fp("r", 0, -0.12, 0.85), fp("r", 0, 0.16, 0.85)];
// F-15 A-C / J: 4 fuselage corner stations (Sparrow / AMRAAM) + a wing pylon with two missile rails each side
const F15 = [w(0.34, "i"), w(0.46, "ir"), fp("r", 0, -0.18, 1.0), fp("r", 0, 0.2, 1.0)];
// F-16: tip rails, outer, middle, heavy inner pair, centre-line
const F16 = [tip("ir"), w(0.62, "ir"), w(0.43, "bir", 1000), w(0.28, "b", 1000), c("b", 1000)];
// F/A-18: tip rails, outer, inner wing, 2 fuselage (Sparrow / AMRAAM) , centre-line
const F18 = [tip("i"), w(0.62, "bir", 1000), w(0.4, "br", 1000), fp("r", 0, 0.05, 0.9), c("b", 1000)];
// Su-27 family: tip rails, outer, middle, inner wing, under the intakes, two centre-line tandem stations
const SU27 = [tip("i"), w(0.64, "i"), w(0.46, "ir", 500), w(0.3, "rb", 1500), fp("rb", 1500, 0.05, 1.0), c("rb", 1500, -0.16), c("rb", 1500, 0.2)];
// Tornado IDS: 4 fuselage shoulder stations, swivelling inner wing pylons (bombs) with AIM-9 side rails
const TORNADO_IDS = [fp("b", 1000, -0.12, 0.55), fp("b", 1000, 0.18, 0.55), sw(0.36, "b", 1000), sw(0.43, "i")];
// Tornado ADV: 4 semi-recessed belly missiles + 2 AIM-9 rails on each swivelling inner pylon
const TORNADO_ADV = [fp("r", 0, -0.1, 0.5), fp("r", 0, 0.2, 0.5), sw(0.33, "i"), sw(0.4, "i")];
// MiG-29: inner (R-27 / bombs), middle and outer pylons
const MIG29 = [w(0.28, "rb", 500), w(0.45, "ib", 500), w(0.6, "i")];
// MiG-21 (late): inner pylons with bombs / missiles, outer missile pylons, centre-line
const MIG21 = [w(0.3, "bi", 500), w(0.55, "i"), c("b", 500)];
// Eurofighter: 4 semi-recessed fuselage stations, 3 wing pylons each side, centre-line
const EF2000 = [fp("r", 0, -0.2, 0.7), fp("r", 0, 0.15, 0.7), w(0.3, "b", 1000), w(0.45, "bir", 1000), w(0.62, "ir"), c("b", 1000)];
// F-35: internal bays (2 AAM + 2 heavy stations) and the external wing pylons
const F35A = [bay(2, "r"), bay(2, "rb", 910), w(0.36, "br", 2300), w(0.56, "br", 1100), w(0.76, "i")];
const F35B = [bay(2, "r"), bay(2, "rb", 460), w(0.36, "br", 1100), w(0.56, "br", 1100), w(0.76, "i")];
// F-2: tip rails, outer, middle, heavy inner pair, centre-line
const F2 = [tip("i"), w(0.62, "ir"), w(0.45, "bir", 1000), w(0.28, "b", 1100), c("b", 1000)];
// Gripen C: tip rails, outer and inner wing pylons, centre-line
const GRIPEN = [tip("i"), w(0.58, "ir"), w(0.32, "bir", 1000), c("b", 1000)];
// Harrier GR.5-9: 4 pylons each side (outer ones with the AIM-9)
const HARRIER2 = [w(0.25, "b", 460), w(0.38, "b", 460), w(0.5, "b", 460), w(0.62, "bi", 230)];

// =========================================================================
// USA
// =========================================================================
R("usa_p26_peashooter usa_f3f2 usa_prem_f3f_galer", { st: [w(0.3, "b", 60)], b: ["us_100lb"], kg: 100 });
R("usa_f2a_buffalo usa_f4f_wildcat", { st: [w(0.35, "b", 60)], b: ["us_100lb"], kg: 100 });
R("usa_p36a_hawk xp50 usa_prem_f89b", NONE);
R("p40e_warhawk chn_p40e_roc", { st: [c("b", 230), w(0.35, "b", 60)], b: ["us_100lb", "us_500lb"], kg: 330 });
R("usa_prem_p40c_tiger chn_prem_h81a2", { st: [c("b", 230)], b: ["us_100lb", "us_500lb"], kg: 230 });
R("usa_p39n_airacobra", { st: [c("b", 230)], b: ["us_100lb", "us_500lb"], kg: 230 });
R("usa_p63a_kingcobra", { st: [c("b", 230), w(0.3, "b", 230)], b: ["us_100lb", "us_500lb"], kg: 690 });
R("usa_p38g_lightning", { st: [w(0.22, "b", 460)], b: ["us_100lb", "us_500lb", "us_1000lb"], kg: 920 });
R("chn_p38l_roc", { st: [w(0.22, "b", 910)], b: ["us_500lb", "us_1000lb", "us_2000lb"], kg: 1820 });
R("usa_f4u1d_corsair", { st: [w(0.18, "b", 460)], b: ["us_100lb", "us_500lb", "us_1000lb"], kg: 920 });
R("p47_thunderbolt chn_p47d_roc", { st: [w(0.32, "b", 460), c("b", 460)], b: ["us_100lb", "us_500lb", "us_1000lb"], kg: 1150 });
R("p51d_mustang chn_p51k chn_prem_p51d20", { st: [w(0.3, "b", 460)], b: ["us_100lb", "us_500lb", "us_1000lb"], kg: 920 });
R("usa_sbd3_dauntless", { st: [c("b", 460), w(0.35, "b", 60)], b: ["us_100lb", "us_500lb", "us_1000lb"], kg: 560 });
R("usa_tbd1_devastator", { st: [c("b", 460), w(0.3, "b", 60)], b: ["us_100lb", "us_500lb", "us_1000lb"], kg: 560 });
R("usa_prem_btd1", { st: [bay(3, "b", 460)], b: ["us_500lb", "us_1000lb"], kg: 1400 });
R("usa_a20g_havoc", { st: [bay(4, "b", 460), w(0.28, "b", 230), w(0.4, "b", 230)], b: ["us_100lb", "us_500lb", "us_1000lb"], kg: 1800 });
R("usa_b25j_mitchell chn_b25j_roc", { st: [bay(6, "b", 910)], b: ["us_100lb", "us_500lb", "us_1000lb", "us_2000lb"], kg: 1400 });
R("ussr_prem_be6_b25", { st: [bay(6, "b", 500)], b: ["ru_fab100", "ru_fab250", "ru_fab500"], kg: 1500 });
R("usa_b17e_fortress", { st: [bay(12, "b", 910)], b: ["us_500lb", "us_1000lb", "us_2000lb"], kg: 2700 });
R("usa_b24d_liberator", { st: [bay(12, "b", 910)], b: ["us_500lb", "us_1000lb", "us_2000lb"], kg: 3600 });
// ---- early jets (USAF F-86F / F-84 carried no Sidewinders; only JASDF / ROC Sabres did)
R("usa_p80a_star", { st: [w(0.35, "b", 460)], b: ["us_500lb", "us_1000lb"], kg: 920 });
R("usa_f84b_thunder", { st: [w(0.35, "b", 460)], b: ["us_500lb", "us_1000lb"], kg: 920 });
R("chn_f84g_roc chn_prem_f84g_ace", { st: [w(0.3, "b", 460), w(0.45, "b", 460)], b: ["us_500lb", "us_1000lb"], kg: 1800 });
R("usa_b57a_canberra", { st: [bay(9, "b", 460)], b: ["us_500lb", "us_1000lb", "us_mk82"], kg: 2700 });
R("usa_f86f_sabre usa_prem_f86f35", { st: [w(0.3, "b", 460), w(0.48, "b", 230)], b: ["us_500lb", "us_1000lb"], kg: 920 });
R("usa_f9f8_cougar", { st: [w(0.28, "b", 460), w(0.42, "bi", 230), w(0.56, "i")], ir: ["aim9b"], ni: 4, b: ["us_500lb", "us_1000lb"], kg: 920 });
R("usa_a4b_skyhawk", { st: [c("b", 1000), w(0.38, "bi", 460)], ir: ["aim9b"], ni: 2, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 1900 });
R("usa_f4e_phantom", { st: F4, ir: ["aim9b", "aim9j"], ni: 4, rd: ["aim7e", "aim7m"], nr: 4, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 2700, nb: 5 });
R("usa_f104a_star", { st: [tip("i")], ir: ["aim9b"], ni: 2 });
R("usa_a10a_warthog", { st: [fp("b", 1100, 0.0, 0.9), w(0.25, "b", 1100), w(0.38, "b", 1100), w(0.5, "b", 450), w(0.62, "i")], ir: ["aim9j", "aim9l"], ni: 2, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 4500 });
R("usa_prem_f5c", { st: [tip("i"), w(0.35, "b", 450), w(0.6, "b", 230), c("b", 900)], ir: ["aim9b", "aim9j"], ni: 2, b: ["us_mk82", "us_mk83"], kg: 1800 });
R("usa_fa18c_hornet uk_prem_bison_cf188", { st: F18, ir: ["aim9j", "aim9l", "aim9x"], ni: 2, rd: ["aim7m", "aim120c"], nr: 6, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 4000 });
R("usa_f14a_tomcat", { st: [glove("i", 0, 0.1), glove("r", 0, 0.16), fp("r", 0, -0.24, 0.28), fp("r", 0, 0.16, 0.28)], ir: ["aim9j", "aim9l"], ni: 2, rd: ["aim7e", "aim7m", "aim54a"], nr: 6 });
R("usa_prem_f14b_iran", { st: [glove("i", 0, 0.1), glove("rb", 1000, 0.16), fp("rb", 1000, -0.24, 0.28), fp("rb", 1000, 0.16, 0.28)], ir: ["aim9l"], ni: 2, rd: ["aim7m", "aim54a"], nr: 6, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 2800 });
R("usa_f105d_thud", { st: [c("b", 1600), w(0.3, "b", 1000), w(0.55, "bi", 450)], ir: ["aim9b", "aim9j"], ni: 2, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 3600 });
R("usa_f15c_eagle", { st: F15, ir: ["aim9l", "aim9x"], ni: 4, rd: ["aim7m", "aim120c"], nr: 4 });
R("usa_f15e_strike", { st: [w(0.38, "b", 2300), w(0.31, "ir"), w(0.45, "ir"), fp("b", 500, -0.25, 1.0), fp("b", 500, 0, 1.0), fp("b", 500, 0.25, 1.0), c("b", 2300)], ir: ["aim9l", "aim9x"], ni: 2, rd: ["aim120c"], nr: 2, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 6000 });
R("usa_f16c_viper", { st: F16, ir: ["aim9l", "aim9x"], ni: 2, rd: ["aim7m", "aim120c"], nr: 4, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 3600 });
R("usa_prem_f16xl", { st: [tip("i"), w(0.22, "b", 460), w(0.32, "b", 460), w(0.42, "b", 460), w(0.52, "b", 460), w(0.62, "b", 460), c("b", 1000), fp("r", 0, -0.1, 0.9), fp("r", 0, 0.2, 0.9)], ir: ["aim9x"], ni: 2, rd: ["aim120c"], nr: 4, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 4500 });
R("usa_f22_raptor", { st: [bay(4, "r"), bay(2, "rb", 460), bay(2, "i")], ir: ["aim9x"], ni: 2, rd: ["aim120c"], nr: 6, b: ["us_mk82", "us_mk83"], kg: 920 });
R("usa_yf23_widow", { st: [bay(4, "r"), bay(2, "i")], ir: ["aim9x"], ni: 2, rd: ["aim120c"], nr: 4 });
R("usa_prem_f35a", { st: F35A, ir: ["aim9x"], ni: 2, rd: ["aim120c"], nr: 4, b: ["us_mk82", "us_mk83", "us_mk84"], kg: 4500 });
R("usa_b1b_lancer", { st: [bay(16, "b", 910)], b: ["us_mk82", "us_mk83", "us_mk84"], kg: 7400 });

// =========================================================================
// GERMANY (Luftwaffe WWII, Bundeswehr with NATO / US weapons, NVA with Soviet weapons)
// =========================================================================
R("fokker_dr1 ger_he51_b1 ger_bf109_b1 ger_prem_flegel_109 ger_he112_a0 ger_ta152_h1 ger_prem_ta154 ger_he162_a2 ger_me262_a1a ger_prem_ho229", NONE);
R("ger_hs123_a1", { st: [c("b", 250), w(0.3, "b", 50), w(0.42, "b", 50)], b: ["de_sc50", "de_sc250"], kg: 450 });
R("ger_ju87_b2", { st: [c("b", 500), w(0.35, "b", 50), w(0.45, "b", 50)], b: ["de_sc50", "de_sc250", "de_sc500"], kg: 700 });
R("ger_ju87_d5", { st: [c("b", 1000), w(0.35, "b", 250), w(0.45, "b", 50)], b: ["de_sc50", "de_sc250", "de_sc500", "de_sc1000"], kg: 1500 });
R("bf109_e ger_bf109_f4", { st: [c("b", 250)], b: ["de_sc50", "de_sc250"], kg: 250 });
R("bf109_g6 ger_prem_fw190_d13", { st: [c("b", 500)], b: ["de_sc50", "de_sc250", "de_sc500"], kg: 500 });
R("fw190_a5", { st: [c("b", 500), w(0.3, "b", 50), w(0.4, "b", 50)], b: ["de_sc50", "de_sc250", "de_sc500"], kg: 700 });
R("ger_do335_a0", { st: [bay(1, "b", 500)], b: ["de_sc250", "de_sc500"], kg: 500 });
R("ger_bf110_c7", { st: [fp("b", 500, 0, 0.5), w(0.3, "b", 50)], b: ["de_sc50", "de_sc250", "de_sc500"], kg: 1100 });
R("ger_me410_a1", { st: [bay(2, "b", 500), w(0.3, "b", 50)], b: ["de_sc50", "de_sc250", "de_sc500"], kg: 1100 });
R("ger_he111_h6", { st: [bay(8, "b", 250), fp("b", 1000, 0, 0.5)], b: ["de_sc50", "de_sc250", "de_sc500", "de_sc1000"], kg: 2000 });
R("ger_prem_bv238_mini", { st: [bay(8, "b", 250), fp("b", 1000, 0, 0.5)], b: ["de_sc50", "de_sc250", "de_sc500", "de_sc1000"], kg: 2500 });
R("ger_ju88_a4", { st: [bay(10, "b", 50), w(0.22, "b", 1000), w(0.3, "b", 500)], b: ["de_sc50", "de_sc250", "de_sc500", "de_sc1000"], kg: 2500 });
R("ger_he177_a5", { st: [bay(8, "b", 1000), fp("b", 1000, 0.05, 0.5)], b: ["de_sc250", "de_sc500", "de_sc1000"], kg: 3600 });
R("ger_ar234_b2", { st: [c("b", 1000), w(0.36, "b", 1000)], b: ["de_sc250", "de_sc500", "de_sc1000"], kg: 1500 });
R("ger_cl13a_sabre", { st: [w(0.3, "b", 460), w(0.48, "b", 230)], b: ["us_500lb", "us_1000lb"], kg: 920 });
R("ger_mig15bis_gdr", { st: [w(0.3, "b", 250)], b: ["ru_fab100", "ru_fab250"], kg: 500 });
R("ger_g91_r3", { st: [w(0.3, "b", 450), w(0.5, "b", 250)], b: ["de_mk82"], kg: 900 });
R("ger_prem_seahawk", { st: [w(0.3, "b", 230), w(0.45, "b", 230)], b: ["uk_250lb", "uk_500lb"], kg: 920 });
R("ger_f4f_phantom", { st: F4, ir: ["aim9b", "aim9j"], ni: 4, b: ["de_mk82", "us_mk83", "de_mk84"], kg: 2700, nb: 5 });
R("ger_f4f_ice ger_prem_f4f_kw", { st: F4, ir: ["aim9l"], ni: 4, rd: ["aim120c"], nr: 4, b: ["de_mk82", "us_mk83", "de_mk84"], kg: 2700, nb: 5 });
R("ger_mig21mf", { st: MIG21, ir: ["r3s", "r60"], ni: 4, b: ["ru_fab100", "ru_fab250", "ru_fab500"], kg: 1000, nb: 3 });
R("ger_prem_mig21_lazur", { st: MIG21, ir: ["r60", "r60m"], ni: 4, b: ["ru_fab100", "ru_fab250", "ru_fab500"], kg: 1000, nb: 3 });
R("ger_su22_um3k", { st: [fp("b", 500, -0.1, 0.6), fp("b", 500, 0.15, 0.6), glove("b", 500, 0.12), glove("bi", 500, 0.2)], ir: ["r60"], ni: 2, b: ["ru_fab250", "ru_fab500"], kg: 3000 });
R("ger_alpha_jet", { st: [w(0.3, "b", 450), w(0.5, "b", 450)], b: ["de_mk82"], kg: 1800 });
R("ger_mig29a_nva ger_mig29g", { st: MIG29, ir: ["r60m", "r73"], ni: 4, rd: ["r27er"], nr: 2, b: ["ru_fab250", "ru_fab500"], kg: 2000 });
R("ger_tornado_ids ger_tornado_ecr ger_prem_tornado_mfg", { st: TORNADO_IDS, ir: ["aim9l"], ni: 2, b: ["de_mk82", "us_mk83", "de_mk84"], kg: 4500 });
R("ger_tornado_adv", { st: TORNADO_ADV, ir: ["aim9l", "irist"], ni: 4, rd: ["skyflash", "aim120c"], nr: 4 });
R("ger_ef2000 ger_ef2000_tranche4 ger_prem_ef_tiger", { st: EF2000, ir: ["irist"], ni: 2, rd: ["aim120c", "meteor"], nr: 6, b: ["de_mk82", "us_mk83", "de_mk84"], kg: 4000 });

// =========================================================================
// USSR / RUSSIA
// =========================================================================
R("ussr_i15_m22 ussr_i16_type5 yak1 ussr_yak9t yak3 ussr_prem_yak3_vk107 ussr_i185_m71 ussr_yak15 ussr_mig9 ussr_prem_su11", NONE);
R("ussr_i153_chaika ussr_prem_zhukovsky", { st: [w(0.3, "b", 100)], b: ["ru_fab100"], kg: 200 });
R("ussr_mig3_15 ussr_lagg3_35 ussr_la5 ussr_la7", { st: [w(0.3, "b", 100)], b: ["ru_fab100"], kg: 200 });
R("ussr_prem_p39k", { st: [c("b", 250)], b: ["ru_fab100", "ru_fab250"], kg: 250 });
R("ussr_pe3_bis", { st: [bay(2, "b", 250)], b: ["ru_fab100", "ru_fab250"], kg: 500 });
R("il2_sturmovik", { st: [bay(4, "b", 100), w(0.3, "b", 250)], b: ["ru_fab100", "ru_fab250"], kg: 600 });
R("ussr_bb1", { st: [bay(4, "b", 100), w(0.3, "b", 250)], b: ["ru_fab100", "ru_fab250"], kg: 600 });
R("ussr_sb2m_100 chn_sb2m_103", { st: [bay(4, "b", 250)], b: ["ru_fab100", "ru_fab250"], kg: 600 });
R("ussr_pe2_1", { st: [bay(4, "b", 100), w(0.3, "b", 250)], b: ["ru_fab100", "ru_fab250", "ru_fab500"], kg: 1000 });
R("ussr_il4", { st: [bay(4, "b", 250), fp("b", 1000, 0, 0.5)], b: ["ru_fab100", "ru_fab250", "ru_fab500"], kg: 2000 });
R("ussr_pe8", { st: [bay(8, "b", 1500)], b: ["ru_fab250", "ru_fab500", "ru_fab1500"], kg: 4000 });
R("ussr_il28", { st: [bay(4, "b", 1500)], b: ["ru_fab250", "ru_fab500", "ru_fab1500"], kg: 2000 });
R("ussr_mig15bis ussr_mig17", { st: [w(0.3, "b", 250)], b: ["ru_fab100", "ru_fab250"], kg: 500 });
R("ussr_prem_mig17as", { st: [w(0.3, "b", 250), w(0.45, "i")], ir: ["r3s"], ni: 2, b: ["ru_fab100", "ru_fab250"], kg: 500 });
R("ussr_su7b", { st: [w(0.3, "b", 500), fp("b", 500, 0.1, 0.7)], b: ["ru_fab100", "ru_fab250", "ru_fab500"], kg: 2000 });
R("ussr_mig21smt", { st: MIG21, ir: ["r3s", "r60"], ni: 4, b: ["ru_fab250", "ru_fab500"], kg: 1300, nb: 3 });
R("ussr_mig23mld", { st: [glove("rb", 500, 0.14), fp("ib", 500, 0.0, 0.75), fp("i", 0, 0.18, 0.75), c("b", 500, -0.1)], ir: ["r60m", "r73"], ni: 4, rd: ["r24r"], nr: 2, b: ["ru_fab250", "ru_fab500"], kg: 2000 });
R("ussr_prem_mig23ml", { st: [glove("rb", 500, 0.14), fp("ib", 500, 0.0, 0.75), fp("i", 0, 0.18, 0.75), c("b", 500, -0.1)], ir: ["r60m"], ni: 4, rd: ["r24r"], nr: 2, b: ["ru_fab250", "ru_fab500"], kg: 2000 });
R("ussr_su25_frog", { st: [w(0.2, "b", 500), w(0.3, "b", 500), w(0.4, "b", 500), w(0.5, "b", 500), w(0.62, "i")], ir: ["r60", "r60m"], ni: 2, b: ["ru_fab250", "ru_fab500m"], kg: 4000 });
R("ussr_prem_su39", { st: [w(0.2, "b", 500), w(0.3, "b", 500), w(0.4, "b", 500), w(0.5, "b", 500), w(0.62, "i")], ir: ["r60m", "r73"], ni: 2, b: ["ru_fab250", "ru_fab500m"], kg: 4000 });
R("ussr_mig25pd", { st: [w(0.32, "r", 600), w(0.55, "ri", 600)], ir: ["r60m"], ni: 2, rd: ["r40rd"], nr: 2 });
R("ussr_mig29_913", { st: MIG29, ir: ["r60m", "r73"], ni: 4, rd: ["r27er"], nr: 2, b: ["ru_fab250", "ru_fab500m"], kg: 2000 });
R("ussr_su24m", { st: [glove("b", 1500, 0.14), fp("b", 1500, -0.15, 0.6), fp("b", 1500, 0.15, 0.6), sw(0.55, "i")], ir: ["r60m"], ni: 2, b: ["ru_fab250", "ru_fab500m", "ru_kab1500"], kg: 6000 });
R("ussr_su27sm", { st: SU27, ir: ["r73"], ni: 4, rd: ["r27er", "r77"], nr: 6, b: ["ru_fab250", "ru_fab500m"], kg: 4000, nb: 6 });
R("ussr_prem_su30sm ussr_su35s", { st: SU27, ir: ["r73"], ni: 4, rd: ["r27er", "r77"], nr: 6, b: ["ru_fab250", "ru_fab500m", "ru_kab1500"], kg: 6000, nb: 6 });
R("ussr_mig31bm", { st: [fp("r", 0, -0.2, 0.6), fp("r", 0, 0.2, 0.6), w(0.35, "r"), w(0.55, "i")], ir: ["r73"], ni: 2, rd: ["r33", "r77"], nr: 6 });
R("ussr_su34_fullback", { st: [tip("i"), w(0.62, "ir"), w(0.45, "b", 1500), w(0.3, "b", 1500), fp("b", 1500, 0.05, 1.0), c("b", 1500, -0.15), c("b", 1500, 0.2)], ir: ["r73"], ni: 2, rd: ["r77"], nr: 2, b: ["ru_fab250", "ru_fab500m", "ru_kab1500"], kg: 7000 });
R("ussr_su57_felon", { st: [bay(4, "rb", 500), bay(2, "i"), w(0.4, "rb", 1500), w(0.58, "ir")], ir: ["r73"], ni: 2, rd: ["r77"], nr: 4, b: ["ru_fab250", "ru_fab500m", "ru_kab1500"], kg: 4000 });
R("ussr_prem_su47", { st: [bay(4, "r"), bay(2, "i"), w(0.42, "r"), w(0.6, "i")], ir: ["r73"], ni: 2, rd: ["r77"], nr: 6 });
R("ussr_tu160_swan", { st: [bay(12, "b", 1500)], b: ["ru_fab250", "ru_fab500m", "ru_kab1500"], kg: 7600 });

// =========================================================================
// BRITAIN (RAF / FAA, with US missiles where the RAF used them; RCAF Hornet with US weapons)
// =========================================================================
R("sopwith_camel uk_fury_mk1 uk_gladiator_mk2 uk_nimrod_mk2 uk_prem_tuck_glad spitfire_mk1 uk_prem_spit_14c uk_prem_boomerang uk_meteor_f3", NONE);
R("uk_swordfish_mk1", { st: [c("b", 730), w(0.25, "b", 115), w(0.35, "b", 115), w(0.45, "b", 115)], b: ["uk_250lb", "uk_500lb"], kg: 700 });
R("uk_blenheim_mk4", { st: [bay(4, "b", 230), w(0.3, "b", 115)], b: ["uk_250lb", "uk_500lb"], kg: 600 });
R("uk_wellington_mk1", { st: [bay(9, "b", 460)], b: ["uk_250lb", "uk_500lb", "uk_1000lb"], kg: 2000 });
R("uk_beaufort_mk8", { st: [bay(4, "b", 230)], b: ["uk_250lb", "uk_500lb"], kg: 750 });
R("hurricane_mk2", { st: [w(0.33, "b", 230)], b: ["uk_250lb", "uk_500lb"], kg: 460 });
R("uk_spitfire_mk5c spitfire_mk9", { st: [c("b", 230), w(0.35, "b", 115)], b: ["uk_250lb", "uk_500lb"], kg: 460 });
R("uk_typhoon_mk1b uk_tempest_mk5", { st: [w(0.33, "b", 460)], b: ["uk_250lb", "uk_500lb", "uk_1000lb"], kg: 920 });
R("uk_beaufighter_6c", { st: [w(0.3, "b", 230)], b: ["uk_250lb", "uk_500lb"], kg: 460 });
R("uk_mosquito_fb6 chn_mosquito_fb", { st: [bay(2, "b", 230), w(0.35, "b", 230)], b: ["uk_250lb", "uk_500lb"], kg: 920 });
R("uk_prem_wyvern_mb5", { st: [w(0.33, "b", 460)], b: ["uk_500lb", "uk_1000lb"], kg: 920 });
R("uk_halifax_b3", { st: [bay(12, "b", 1700)], b: ["uk_500lb", "uk_1000lb", "uk_4000lb"], kg: 4000 });
R("uk_lancaster_b1", { st: [bay(14, "b", 1700)], b: ["uk_500lb", "uk_1000lb", "uk_4000lb"], kg: 5400 });
R("uk_canberra_b2", { st: [bay(6, "b", 460)], b: ["uk_500lb", "uk_1000lb"], kg: 2700 });
R("uk_prem_meteor_reap uk_vampire_fb5", { st: [w(0.38, "b", 460)], b: ["uk_500lb", "uk_1000lb"], kg: 920 });
R("uk_hunter_f6", { st: [w(0.3, "b", 460), w(0.48, "b", 230)], b: ["uk_250lb", "uk_500lb", "uk_1000lb"], kg: 920 });
R("uk_swift_f7", { st: [w(0.4, "r"), w(0.55, "r")], rd: ["fireflash"], nr: 4 });
R("uk_buccaneer_s2", { st: [bay(4, "b", 460), w(0.3, "b", 460), w(0.5, "bi", 460)], ir: ["aim9l"], ni: 2, b: ["uk_500lb", "uk_1000lb", "uk_paveway"], kg: 3700 });
R("uk_prem_harrier_gr1", { st: [w(0.3, "b", 460), w(0.5, "b", 460), c("b", 460)], b: ["uk_500lb", "uk_1000lb"], kg: 2200 });
R("uk_phantom_fgr2", { st: F4, ir: ["aim9j", "aim9l"], ni: 4, rd: ["aim7e", "skyflash"], nr: 4, b: ["uk_500lb", "uk_1000lb"], kg: 2700, nb: 5 });
R("uk_prem_phantom_fg1", { st: F4, ir: ["aim9j", "aim9l"], ni: 4, rd: ["aim7e", "skyflash"], nr: 4 });
R("uk_lightning_f6", { st: [fp("i", 0, 0.34, 1.0)], ir: ["redtop"], ni: 2 });
R("uk_jaguar_gr1", { st: [c("b", 1000), w(0.3, "b", 1000), w(0.5, "b", 460), ow(0.55, "i")], ir: ["aim9l"], ni: 2, b: ["uk_500lb", "uk_1000lb", "uk_paveway"], kg: 2800 });
R("uk_harrier_gr7", { st: HARRIER2, ir: ["aim9l"], ni: 2, b: ["uk_500lb", "uk_1000lb", "uk_paveway"], kg: 3600 });
R("uk_sea_harrier_fa2", { st: [w(0.3, "b", 460), w(0.5, "bir", 460), w(0.56, "i"), fp("r", 0, 0, 0.8), c("b", 460)], ir: ["aim9l"], ni: 2, rd: ["aim120c"], nr: 4, b: ["uk_500lb", "uk_1000lb"], kg: 1400 });
R("uk_tornado_f3", { st: TORNADO_ADV, ir: ["aim9l"], ni: 4, rd: ["skyflash"], nr: 4 });
R("uk_tornado_f3_late", { st: TORNADO_ADV, ir: ["aim9l", "irist"], ni: 4, rd: ["skyflash", "aim120c"], nr: 4 });
R("uk_tornado_gr4", { st: TORNADO_IDS, ir: ["aim9l", "irist"], ni: 2, b: ["uk_500lb", "uk_1000lb", "uk_paveway"], kg: 4500 });
R("uk_gripen_c", { st: GRIPEN, ir: ["aim9l", "irist"], ni: 2, rd: ["aim120c", "meteor"], nr: 4, b: ["uk_500lb", "uk_paveway"], kg: 2500 });
R("uk_prem_gripen_uk", { st: GRIPEN, ir: ["irist"], ni: 2, rd: ["meteor"], nr: 4, b: ["uk_500lb", "uk_paveway"], kg: 2500 });
R("uk_typhoon_fgr4", { st: EF2000, ir: ["irist"], ni: 2, rd: ["aim120c", "meteor"], nr: 6, b: ["uk_500lb", "uk_1000lb", "uk_paveway"], kg: 4000 });
R("uk_f35b_raf", { st: F35B, ir: ["irist"], ni: 2, rd: ["aim120c"], nr: 4, b: ["uk_500lb", "uk_paveway"], kg: 3500 });
R("uk_vulcan_b2", { st: [bay(16, "b", 460)], b: ["uk_500lb", "uk_1000lb"], kg: 7400 });
R("uk_prem_tempest_6", { st: [bay(6, "r"), bay(2, "i")], ir: ["irist"], ni: 2, rd: ["meteor"], nr: 6 });

// =========================================================================
// JAPAN (IJN / IJA; JASDF with US and Japanese weapons)
// =========================================================================
R("jpn_a5m4 jpn_prem_hagiri_a5m jpn_ki10_ii jpn_ki44_i jpn_prem_a6m5_ko jpn_prem_ki87 jpn_ki200", NONE);
R("jpn_ki27_otsu a6m2_zero jpn_j2m2_raiden jpn_j7w1_shinden jpn_prem_ki44_ii", { st: [w(0.33, "b", 60)], b: ["jp_60kg"], kg: 120 });
R("jpn_ki43_iii jpn_ki45_tei ki61_hien jpn_ki84_ko jpn_n1k2_shiden", { st: [w(0.33, "b", 250)], b: ["jp_60kg", "jp_250kg"], kg: 500 });
R("jpn_d3a1_val", { st: [c("b", 250), w(0.35, "b", 60)], b: ["jp_60kg", "jp_250kg"], kg: 370 });
R("jpn_b5n2_kate", { st: [c("b", 800), fp("b", 250, 0.05, 0.6)], b: ["jp_60kg", "jp_250kg", "jp_800kg"], kg: 800 });
R("jpn_b7a2_ryusei", { st: [bay(2, "b", 250), c("b", 800)], b: ["jp_60kg", "jp_250kg", "jp_800kg"], kg: 800 });
R("jpn_ki49_donryu", { st: [bay(4, "b", 250)], b: ["jp_60kg", "jp_250kg"], kg: 1000 });
R("jpn_g4m1_betty", { st: [bay(4, "b", 250), c("b", 800)], b: ["jp_60kg", "jp_250kg", "jp_800kg"], kg: 1000 });
R("jpn_g8n1_renzan", { st: [bay(8, "b", 800)], b: ["jp_250kg", "jp_500kg", "jp_800kg"], kg: 4000 });
R("jpn_kikka", { st: [c("b", 800)], b: ["jp_250kg", "jp_500kg", "jp_800kg"], kg: 800 });
R("jpn_r2y2_v1", { st: [bay(2, "b", 800)], b: ["jp_250kg", "jp_500kg", "jp_800kg"], kg: 800 });
R("jpn_r2y2_v3", { st: [bay(2, "b", 800), w(0.3, "b", 250)], b: ["jp_250kg", "jp_500kg", "jp_800kg"], kg: 1300 });
R("jpn_f86f40 jpn_prem_f86f40_jas", { st: [w(0.3, "b", 460), w(0.48, "bi", 230)], ir: ["aim9b"], ni: 2, b: ["us_500lb", "us_1000lb"], kg: 920 });
R("jpn_t2_early jpn_prem_t2_early", { st: [tip("i"), w(0.33, "b", 450), w(0.55, "b", 450), c("b", 900)], ir: ["aim9b"], ni: 2, b: ["us_mk82"], kg: 1800 });
R("jpn_f4ej_kai jpn_prem_f4ej_adtw", { st: F4, ir: ["aim9j"], ni: 4, rd: ["aim7e"], nr: 4, b: ["us_mk82", "jp_gcs1"], kg: 2700, nb: 5 });
R("jpn_f4ej_super", { st: F4, ir: ["aim9l", "aam3"], ni: 4, rd: ["aim7m"], nr: 4, b: ["us_mk82", "jp_gcs1"], kg: 2700, nb: 5 });
R("jpn_f104j", { st: [tip("i"), w(0.5, "i")], ir: ["aim9b", "aim9j"], ni: 4 });
R("jpn_f1_strike", { st: [tip("i"), c("b", 1000), w(0.3, "b", 700), w(0.5, "b", 700)], ir: ["aim9j", "aim9l"], ni: 2, b: ["us_mk82", "jp_gcs1"], kg: 2700 });
R("jpn_f16aj", { st: F16, ir: ["aim9l", "aam3"], ni: 2, rd: ["aim7m"], nr: 4, b: ["us_mk82", "jp_gcs1"], kg: 3600 });
R("jpn_f2b_kai jpn_prem_f2a_adtw", { st: F2, ir: ["aam3"], ni: 2, rd: ["aim7m", "aam4"], nr: 4, b: ["us_mk82", "jp_gcs1"], kg: 3600 });
R("jpn_f2a_viperzero", { st: F2, ir: ["aam3", "aam5"], ni: 2, rd: ["aam4"], nr: 4, b: ["us_mk82", "jp_gcs1"], kg: 3600 });
R("jpn_f15j_eagle jpn_prem_f15j_aggr", { st: F15, ir: ["aim9l", "aam3"], ni: 4, rd: ["aim7m", "aam4"], nr: 4 });
R("jpn_f15j_kai", { st: F15, ir: ["aam3", "aam5"], ni: 4, rd: ["aam4", "aim120c"], nr: 4 });
R("jpn_f35a_jasdf", { st: F35A, ir: ["aim9x"], ni: 2, rd: ["aim120c"], nr: 4, b: ["us_mk82", "us_mk83"], kg: 4500 });
R("jpn_prem_f35b_izumo", { st: F35B, ir: ["aim9x"], ni: 2, rd: ["aim120c"], nr: 4, b: ["us_mk82", "us_mk83"], kg: 3500 });
R("jpn_x2_shinshin", { st: [bay(4, "r"), bay(2, "i")], ir: ["aam5"], ni: 2, rd: ["aam4"], nr: 4 });
R("jpn_gcap_tempest", { st: [bay(6, "rb", 1000), bay(2, "i")], ir: ["aam5"], ni: 2, rd: ["aam4", "meteor"], nr: 4, b: ["us_mk82", "jp_gcs1", "us_mk84"], kg: 4000 });

// =========================================================================
// CHINA (ROC with US weapons, PLAAF with Chinese copies of Soviet weapons and later Chinese missiles)
// =========================================================================
R("chn_cw21 chn_gladiator_i chn_i15bis chn_ki61_captured chn_p43_lancer chn_la9_plaaf chn_mig9_plaaf", NONE);
R("chn_hawk_iii", { st: [c("b", 230), w(0.3, "b", 60)], b: ["us_100lb", "us_500lb"], kg: 330 });
R("chn_martin_b10", { st: [bay(4, "b", 230)], b: ["us_100lb", "us_500lb"], kg: 1000 });
R("chn_v11_vultee", { st: [bay(4, "b", 230)], b: ["us_100lb", "us_500lb"], kg: 800 });
R("chn_i16_type10 chn_prem_a6m2_roc", { st: [w(0.33, "b", 100)], b: ["cn_100kg"], kg: 200 });
R("chn_prem_ki45_hei", { st: [w(0.33, "b", 250)], b: ["cn_100kg", "cn_250kg"], kg: 500 });
R("chn_tu2s_44", { st: [bay(4, "b", 500)], b: ["cn_100kg", "cn_250kg", "cn_500kg"], kg: 2000 });
R("chn_h5_harbin", { st: [bay(4, "b", 1500)], b: ["cn_250kg", "cn_500kg", "cn_1500kg"], kg: 2000 });
R("chn_j5_shenyang chn_prem_shenyang_f5", { st: [w(0.3, "b", 250)], b: ["cn_100kg", "cn_250kg"], kg: 500 });
R("chn_j6a", { st: [w(0.3, "b", 250), w(0.45, "i")], ir: ["pl5b"], ni: 2, b: ["cn_100kg", "cn_250kg"], kg: 500 });
R("chn_q5_early", { st: [bay(4, "b", 250), w(0.3, "b", 500), w(0.48, "b", 250)], b: ["cn_100kg", "cn_250kg", "cn_500kg"], kg: 2000 });
R("chn_q5l", { st: [w(0.25, "b", 500), w(0.38, "b", 500), w(0.52, "bi", 250), fp("b", 500, 0.1, 0.8)], ir: ["pl5b"], ni: 2, b: ["cn_250kg", "cn_ls500"], kg: 2000 });
R("chn_j7e chn_prem_j7d", { st: MIG21, ir: ["pl5b", "pl8"], ni: 4, b: ["cn_250kg", "cn_ls500"], kg: 1500, nb: 3 });
R("chn_j8b_finback", { st: [w(0.35, "ir"), w(0.55, "i"), c("b", 500)], ir: ["pl5b", "pl8"], ni: 2, rd: ["pl11"], nr: 2, b: ["cn_250kg"], kg: 500 });
R("chn_j10a_dragon", { st: [w(0.3, "b", 1000), w(0.45, "bir", 700), w(0.62, "ir"), fp("rb", 500, 0.0, 0.8), c("b", 1000)], ir: ["pl5b", "pl8"], ni: 2, rd: ["pl12"], nr: 4, b: ["cn_250kg", "cn_ls500"], kg: 3500 });
R("chn_j10c", { st: [w(0.3, "b", 1000), w(0.45, "bir", 700), w(0.62, "ir"), fp("rb", 500, 0.0, 0.8), c("b", 1000)], ir: ["pl10"], ni: 2, rd: ["pl12", "pl15"], nr: 4, b: ["cn_250kg", "cn_ls500"], kg: 4000 });
R("chn_prem_jf17", { st: [tip("i"), w(0.3, "b", 1000), w(0.5, "bir", 500), c("b", 800)], ir: ["pl5b", "pl10"], ni: 2, rd: ["pl12"], nr: 2, b: ["cn_250kg", "cn_ls500"], kg: 2500 });
R("chn_j11a", { st: SU27, ir: ["r73"], ni: 4, rd: ["r27er", "r77"], nr: 6, b: ["cn_250kg", "cn_500kg"], kg: 4000, nb: 6 });
R("chn_prem_j11b_ace", { st: SU27, ir: ["pl8"], ni: 4, rd: ["pl12"], nr: 6, b: ["cn_250kg", "cn_ls500"], kg: 4000, nb: 6 });
R("chn_j16_red_eagle", { st: SU27, ir: ["pl10"], ni: 4, rd: ["pl12", "pl15"], nr: 6, b: ["cn_250kg", "cn_ls500"], kg: 6000, nb: 6 });
R("chn_jh7_early", { st: [tip("i"), w(0.25, "b", 1000), w(0.4, "b", 1000), w(0.55, "b", 500), fp("b", 500, 0.05, 0.7)], ir: ["pl5b"], ni: 2, b: ["cn_250kg", "cn_500kg", "cn_ls500"], kg: 5000 });
R("chn_jh7a", { st: [tip("i"), w(0.25, "b", 1500), w(0.4, "b", 1000), w(0.55, "b", 500), fp("b", 500, 0.05, 0.7)], ir: ["pl5b", "pl8"], ni: 2, b: ["cn_250kg", "cn_ls500", "cn_1500kg"], kg: 6000 });
R("chn_j20_dragon chn_prem_j20s_twin", { st: [bay(4, "r"), bay(2, "i")], ir: ["pl10"], ni: 2, rd: ["pl15"], nr: 4 });
R("chn_j35a_gyrfalcon", { st: [bay(4, "rb", 500), w(0.4, "bir", 1000), w(0.6, "ir")], ir: ["pl10"], ni: 2, rd: ["pl15"], nr: 4, b: ["cn_250kg", "cn_ls500"], kg: 3000 });
R("chn_h6k_badger", { st: [bay(12, "b", 1500)], b: ["cn_250kg", "cn_500kg", "cn_1500kg"], kg: 7200 });
