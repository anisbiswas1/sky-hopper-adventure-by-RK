/**
 * Simple, fast, accurate 3D collision helpers matching visible obstacle/collectible bounds.
 */
export function sphereIntersectsAABB(sx, sy, sz, sr, box) {
  const minX = box.x - box.w * 0.5;
  const maxX = box.x + box.w * 0.5;
  const minY = box.y - box.h * 0.5;
  const maxY = box.y + box.h * 0.5;
  const minZ = box.z - box.d * 0.5;
  const maxZ = box.z + box.d * 0.5;

  const cx = Math.max(minX, Math.min(sx, maxX));
  const cy = Math.max(minY, Math.min(sy, maxY));
  const cz = Math.max(minZ, Math.min(sz, maxZ));

  const dx = sx - cx;
  const dy = sy - cy;
  const dz = sz - cz;
  return dx * dx + dy * dy + dz * dz < sr * sr;
}

export function sphereIntersectsSphere(ax, ay, az, ar, bx, by, bz, br) {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  const sum = ar + br;
  return dx * dx + dy * dy + dz * dz < sum * sum;
}

/**
 * Swept sphere-sphere collision between two moving objects over one frame.
 *
 * Player moves from (pa0x,pa0y,pa0z) to (pa1x,pa1y,pa1z)
 * Coin   moves from (cb0x,cb0y,cb0z) to (cb1x,cb1y,cb1z)
 *
 * Returns true if the distance between the two moving points ever drops
 * below (playerR + coinR) during the frame interval [0,1].
 *
 * Solves |P(t) - C(t)|^2 = (rP + rC)^2 where P(t) and C(t) are linear
 * interpolations. This is a quadratic in t; if any root lies in [0,1] and
 * the distance at t=0 or t=1 is already below threshold, collision occurred.
 */
export function sweptSphereSphere(
  pa0x, pa0y, pa0z, pa1x, pa1y, pa1z,
  cb0x, cb0y, cb0z, cb1x, cb1y, cb1z,
  rSum
) {
  const rSumSq = rSum * rSum;

  // Relative motion: D(t) = (pa0 + t*paD) - (cb0 + t*cbD) = r0 + t*rd
  const r0x = pa0x - cb0x;
  const r0y = pa0y - cb0y;
  const r0z = pa0z - cb0z;

  const paDx = pa1x - pa0x;
  const paDy = pa1y - pa0y;
  const paDz = pa1z - pa0z;

  const cbDx = cb1x - cb0x;
  const cbDy = cb1y - cb0y;
  const cbDz = cb1z - cb0z;

  const rdx = paDx - cbDx;
  const rdy = paDy - cbDy;
  const rdz = paDz - cbDz;

  // |r0 + t*rd|^2 = rSumSq  =>  a*t^2 + b*t + c = 0
  const a = rdx * rdx + rdy * rdy + rdz * rdz;
  const b = 2 * (r0x * rdx + r0y * rdy + r0z * rdz);
  const c = r0x * r0x + r0y * r0y + r0z * r0z - rSumSq;

  // Already overlapping at frame start
  if (c <= 0) return true;

  if (a === 0) {
    // No relative motion; already checked above
    return false;
  }

  // Discriminant
  const disc = b * b - 4 * a * c;
  if (disc < 0) return false;

  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-b - sqrtDisc) / (2 * a);
  const t2 = (-b + sqrtDisc) / (2 * a);

  // Collision if any root is within [0, 1]
  return (t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1);
}

