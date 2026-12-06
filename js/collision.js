/** Reflect moving axes and count a corner only when approaching the second wall. */
export function bounce(x, y, vx, vy, maxX, maxY, seconds, tolerance = 1) {
  const nextX = x + vx * seconds;
  const nextY = y + vy * seconds;
  const approachingX = vx !== 0 && Math.sign(nextX) === Math.sign(vx);
  const approachingY = vy !== 0 && Math.sign(nextY) === Math.sign(vy);
  const hitX = maxX > 0 && approachingX && Math.abs(nextX) >= maxX;
  const hitY = maxY > 0 && approachingY && Math.abs(nextY) >= maxY;
  const corner = maxX > 0 && maxY > 0 &&
    ((hitX && approachingY && maxY - Math.abs(nextY) <= tolerance)
      || (hitY && approachingX && maxX - Math.abs(nextX) <= tolerance));
  const reflectX = hitX || corner;
  const reflectY = hitY || corner;
  return {
    x: Math.min(maxX, Math.max(-maxX, nextX)),
    y: Math.min(maxY, Math.max(-maxY, nextY)),
    vx: reflectX ? -vx : vx,
    vy: reflectY ? -vy : vy,
    hitX: reflectX,
    hitY: reflectY,
    corner,
  };
}
