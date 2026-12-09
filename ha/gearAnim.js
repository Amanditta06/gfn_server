// gear legs: a = 1 down & locked, 0 fully retracted. Every leg rotates about its strut top (so the wheel swings up and lies flat in its
// bay, direction chosen per aircraft), then the last fifth of the travel tucks it away by shrinking it uniformly - never a squash.
export const gearEase = (t) => t * t * (3 - 2 * t);
export function applyGearLegs(legs, a, leftOk, rightOk) {
  for (let i = 0; i < legs.length; i++) {
    const pv = legs[i], info = pv.userData && pv.userData.leg;
    if (!info) continue;
    if (info.wing && ((info.side > 0 && !leftOk) || (info.side < 0 && !rightOk))) { pv.visible = false; continue; }   // torn off with its wing
    pv.visible = true;
    if (info.fixed) { if (pv.scale.x !== 1) { pv.scale.setScalar(1); pv.rotation.set(0, 0, 0); } continue; }
    const lag = info.kind === "nose" ? 0.12 : info.kind === "tail" ? 0.06 : 0;      // sequenced: mains first, nose / tail a beat later
    const t = Math.min(1, Math.max(0, (a - lag) / (1 - lag)));
    const fold = 1 - gearEase(t);
    if (info.axis === "z") { pv.rotation.x = 0; pv.rotation.z = info.dir * info.ang * fold; }
    else { pv.rotation.z = 0; pv.rotation.x = info.dir * info.ang * fold; }
    pv.scale.setScalar(Math.max(0.001, gearEase(Math.min(1, t / 0.22))));
  }
}
