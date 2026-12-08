// 2.5D players, diving goalkeepers, 3D ball & swerve ribbons, tactical overlays, and stadium particles.

import { clampVal, drawText, fillRoundRect, lerpVal, line, strokeRoundRect } from './stadium.js';

const SKIN_TONES = ['#f1c29b', '#e0a97d', '#c68652', '#8d5524', '#f5cfa8'];

function getFacing(p, teamIdx) {
  if (Number.isFinite(p?.facing)) return p.facing;
  if (Math.hypot(p?.vx || 0, p?.vy || 0) > 8) return Math.atan2(p.vy, p.vx);
  return teamIdx === 0 ? 0 : Math.PI;
}

/**
 * Draw active pass arc, pass target reticle, second-man press tether, and shot charge gauge.
 */
export function drawTacticalOverlays(ctx, world, teams, time) {
  const players = Array.isArray(world?.players) ? world.players : [];
  const activeId = world?.activePlayerId ?? world?.humanPlayerId;
  const passTargetId = world?.passTargetId;
  const carrierId = world?.ball?.ownerId ?? players.find((p) => p?.hasBall)?.id ?? null;

  ctx.save();

  // 1. Live in-flight pass / through-ball trajectory arc + target ring.
  const arc = world?.activePassArc;
  if (arc && arc.timer > 0) {
    const alpha = clampVal(arc.timer / (arc.maxTimer || 0.7), 0.15, 1);
    const isThrough = arc.kind === 'through';
    const arcColor = isThrough ? `rgba(56, 189, 248, ${alpha * 0.72})` : `rgba(253, 224, 71, ${alpha * 0.58})`;
    ctx.strokeStyle = arcColor;
    ctx.lineWidth = isThrough ? 2.4 : 1.8;
    ctx.setLineDash(isThrough ? [8, 5] : [5, 5]);
    ctx.beginPath();
    ctx.moveTo(arc.fromX, arc.fromY);
    const midX = (arc.fromX + arc.toX) * 0.5;
    const midY = (arc.fromY + arc.toY) * 0.5 - (isThrough ? 18 : 8);
    ctx.quadraticCurveTo(midX, midY, arc.toX, arc.toY);
    ctx.stroke();
    ctx.setLineDash([]);

    const rPulse = 14 + Math.sin(time * 12) * 3;
    ctx.strokeStyle = arcColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(arc.toX, arc.toY, rPulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(arc.toX, arc.toY, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = arcColor;
    ctx.fill();
  }

  // 2. Intended pass receiver lane while human team carries the ball.
  const active = players.find((p) => p?.id === activeId) ?? players[0];
  const passTarget = players.find((p) => p?.id === passTargetId);
  if (active && passTarget && active.id !== passTarget.id && (active.hasBall || carrierId === active.id)) {
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.34)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 6]);
    line(ctx, active.x, active.y, passTarget.x, passTarget.y);
    ctx.setLineDash([]);

    const pulse = 18 + Math.sin(time * 7) * 2;
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(passTarget.x, passTarget.y, pulse, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 3. Second-man press indicator ring & tactical tether.
  if (world?.teamPressActive && world.teamPressId !== null && world.teamPressId !== undefined) {
    const presser = players.find((p) => p?.id === world.teamPressId);
    const carrier = carrierId !== null ? players.find((p) => p?.id === carrierId) : null;
    if (presser) {
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.78)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(presser.x, presser.y, 19 + Math.sin(time * 10) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
      if (carrier) {
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.42)';
        line(ctx, presser.x, presser.y, carrier.x, carrier.y);
      }
      ctx.setLineDash([]);
    }
  }

  // 4. Active player selection ring & shot-charge arc.
  if (active) {
    const tCol = teams[active.team === 1 ? 1 : 0].jersey;
    ctx.strokeStyle = tCol;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(active.x, active.y, 19.5, 0, Math.PI * 2);
    ctx.stroke();

    const charge = clampVal(Number(world?.shotCharge ?? 0), 0, 1);
    if (charge > 0.02) {
      const f = getFacing(active, active.team === 1 ? 1 : 0);
      const col = charge < 0.45 ? '#fde047' : charge < 0.8 ? '#fb923c' : '#ef4444';
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.7)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(active.x, active.y, 24.5, f - 1.15, f + 1.15);
      ctx.stroke();

      ctx.strokeStyle = col;
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.arc(active.x, active.y, 24.5, f - 1.15, f - 1.15 + 2.3 * charge);
      ctx.stroke();

      // Aiming arrow ahead of shooter.
      const ax = active.x + Math.cos(f) * 33;
      const ay = active.y + Math.sin(f) * 33;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(ax + Math.cos(f) * 7, ay + Math.sin(f) * 7);
      ctx.lineTo(ax + Math.cos(f + 2.3) * 5, ay + Math.sin(f + 2.3) * 5);
      ctx.lineTo(ax + Math.cos(f - 2.3) * 5, ay + Math.sin(f - 2.3) * 5);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawPlayerSprite(ctx, world, p, teams, isActive, isCarrier, time) {
  const teamIdx = p.team === 1 ? 1 : 0;
  const team = teams[teamIdx];
  const isGk = String(p.role ?? '').toUpperCase() === 'GK' || p.isGk;
  const dive = isGk ? world?.gkDiveState?.[teamIdx] : null;
  const speed = Math.hypot(p.vx || 0, p.vy || 0);
  const facing = getFacing(p, teamIdx);
  const stride = Number.isFinite(p.stridePhase) ? p.stridePhase : time * (speed > 20 ? 11 : 0);
  const swing = speed > 16 ? Math.sin(stride) * clampVal(speed / 210, 0.25, 1) * 6 : 0;
  const jersey = isGk ? team.gk : team.jersey;
  const accent = isGk ? '#ffffff' : team.accent || team.trim;
  const skin = SKIN_TONES[(Number(p.id ?? p.num ?? 0) + teamIdx * 2) % SKIN_TONES.length];
  const hair = (Number(p.id ?? p.num ?? 0) + teamIdx) % 3 === 0 ? '#92400e' : '#0f172a';

  ctx.save();
  ctx.translate(p.x, p.y);

  // Soft directional stadium shadow.
  ctx.fillStyle = 'rgba(2, 6, 15, 0.44)';
  ctx.beginPath();
  ctx.ellipse(2.5, 6.5, dive ? 17 : 13.5, dive ? 7.5 : 8.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  // Full-stretch diving posture when goalkeeper makes a save/dive.
  if (dive && dive.timer > 0) {
    const diveAngle = (teamIdx === 0 ? 0 : Math.PI) + dive.dir * 1.15;
    ctx.rotate(diveAngle);
    ctx.scale(1.18, 0.92);
  } else {
    ctx.rotate(facing);
  }

  // Animated cleats & legs.
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(-2 + swing, -5, 4.5, 2.5, 0, 0, Math.PI * 2);
  ctx.ellipse(-2 - swing, 5, 4.5, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Shorts.
  ctx.fillStyle = team.shorts;
  ctx.beginPath();
  ctx.ellipse(-2.5, 0, 7.2, 8.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Articulated shoulders & kit torso.
  ctx.fillStyle = jersey;
  ctx.beginPath();
  ctx.ellipse(0.5, 0, 9.2, 13.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Team-distinctive kit pattern: Solaris crimson diagonal sash / Vespera royal chest chevron.
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0.5, 0, 8.8, 12.8, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = accent;
  if (isGk) {
    ctx.fillRect(-3, -13, 4.5, 26);
  } else if (teamIdx === 0) {
    // Diagonal sash across Solaris jersey.
    ctx.beginPath();
    ctx.moveTo(-6, -13);
    ctx.lineTo(-1, -13);
    ctx.lineTo(8, 13);
    ctx.lineTo(3, 13);
    ctx.closePath();
    ctx.fill();
  } else {
    // Bold chevron across Vespera jersey.
    ctx.beginPath();
    ctx.moveTo(-4, -12);
    ctx.lineTo(5, 0);
    ctx.lineTo(-4, 12);
    ctx.lineTo(-8, 12);
    ctx.lineTo(1, 0);
    ctx.lineTo(-8, -12);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.beginPath();
  ctx.ellipse(0.5, 0, 9.2, 13.4, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Outstretched goalkeeper gloves or outfield arms.
  const reach = dive ? 10 : 5.5;
  ctx.fillStyle = isGk ? '#ffffff' : skin;
  ctx.strokeStyle = isGk ? '#0f172a' : 'rgba(15, 23, 42, 0.7)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(reach, -11.5, isGk ? 3.8 : 2.8, 0, Math.PI * 2);
  ctx.arc(reach, 11.5, isGk ? 3.8 : 2.8, 0, Math.PI * 2);
  ctx.fill();
  if (isGk) ctx.stroke();

  // Head + hair crown.
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(2.5, 0, 6.0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.arc(0.4, 0, 5.7, Math.PI * 0.56, Math.PI * 1.44);
  ctx.fill();
  ctx.restore();

  // Crisp readable jersey number badge (upright in screen space).
  if (p.num !== undefined && p.num !== null) {
    drawText(ctx, String(p.num), 0, 1, 900, 9.5, 'rgba(0, 0, 0, 0.8)');
    drawText(ctx, String(p.num), 0, 0.2, 900, 9.5, '#ffffff');
  }

  // Visible stamina arc under active, sprinting, or pressing players.
  const stamina = Number(p.stamina ?? 1);
  if (isActive || stamina < 0.88) {
    const bw = 24;
    const bx = -bw * 0.5;
    const by = 16.5;
    fillRoundRect(ctx, bx, by, bw, 3.8, 1.9, 'rgba(7, 13, 25, 0.86)');
    const stCol = stamina > 0.5 ? '#22c55e' : stamina > 0.24 ? '#f59e0b' : '#ef4444';
    fillRoundRect(ctx, bx + 0.6, by + 0.6, Math.max(2, (bw - 1.2) * clampVal(stamina, 0, 1)), 2.6, 1.3, stCol);
  }

  // Sleek overhead nameplate for active player or ball carrier.
  if (isActive || isCarrier) {
    const label = String(p.name ?? (isGk ? 'GK' : `#${p.num ?? ''}`)).toUpperCase();
    ctx.font = '800 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const tw = Math.max(46, ctx.measureText(label).width + 16);
    fillRoundRect(ctx, -tw * 0.5, -28, tw, 14, 4, 'rgba(7, 13, 25, 0.88)');
    strokeRoundRect(ctx, -tw * 0.5, -28, tw, 14, 4, team.jersey, 1);
    ctx.fillStyle = team.jersey;
    ctx.fillRect(-tw * 0.5 + 3, -25.5, 2.5, 9);
    drawText(ctx, label, 2, -20.8, 800, 8.8, '#f8fafc');
  }

  ctx.restore();
}

/**
 * Draw all 10 players sorted vertically for clean 2.5D depth layering.
 */
export function drawPlayers(ctx, world, teams, time) {
  const players = Array.isArray(world?.players) ? world.players : [];
  const activeId = world?.activePlayerId ?? world?.humanPlayerId;
  const carrierId = world?.ball?.ownerId ?? players.find((p) => p?.hasBall)?.id ?? null;

  const sorted = [...players].sort((a, b) => (a?.y ?? 0) - (b?.y ?? 0));
  for (let i = 0; i < sorted.length; i += 1) {
    const p = sorted[i];
    if (!p) continue;
    drawPlayerSprite(ctx, world, p, teams, p.id === activeId, p.id === carrierId, time);
  }
}

/**
 * Draw the 3D ball with ground shadow, rising height lift, aerodynamic swerve ribbon, and rotating panels.
 */
export function drawBallAndTrail(ctx, world, teams, time) {
  const b = world?.ball;
  if (!b) return;
  const bx = Number(b.x ?? 640);
  const by = Number(b.y ?? 370);
  const bz = Math.max(0, Number(b.z ?? 0));
  const liftY = bz * 0.88;
  const scale = 1 + clampVal(bz / 90, 0, 0.45);
  const r = 7.6 * scale;

  ctx.save();

  // Aerodynamic tapered velocity / swerve ribbon trail.
  const trail = Array.isArray(b.trail) ? b.trail : [];
  const speed = Math.hypot(b.vx || 0, b.vy || 0);
  const isAirborneShot = bz > 7 || speed > 520;
  const trailRgb = isAirborneShot ? '251, 191, 36' : '56, 189, 248';
  if (trail.length > 1) {
    for (let i = 1; i < trail.length; i += 1) {
      const p0 = trail[i - 1];
      const p1 = trail[i];
      const f = i / trail.length;
      ctx.strokeStyle = `rgba(${trailRgb}, ${f * 0.56})`;
      ctx.lineWidth = Math.max(1.5, f * 9.5);
      ctx.lineCap = 'round';
      line(ctx, p0.x, p0.y - (p0.z || 0) * 0.88, p1.x, p1.y - (p1.z || 0) * 0.88);
    }
    ctx.strokeStyle = `rgba(255, 255, 255, 0.55)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < trail.length; i += 1) {
      const pt = trail[i];
      const tx = pt.x;
      const ty = pt.y - (pt.z || 0) * 0.88;
      if (i === 0) ctx.moveTo(tx, ty);
      else ctx.lineTo(tx, ty);
    }
    ctx.stroke();
  }

  // Distinct ground shadow displaced downward/right with altitude so rising shots pop!
  const shadowAlpha = clampVal(0.46 - bz * 0.006, 0.14, 0.46);
  const shadowOffX = 3 + bz * 0.25;
  const shadowOffY = 4 + bz * 0.35;
  ctx.fillStyle = `rgba(2, 6, 15, ${shadowAlpha})`;
  ctx.beginPath();
  ctx.ellipse(bx + shadowOffX, by + shadowOffY, 8.2 * (1 + bz * 0.008), 5.2 * (1 + bz * 0.008), 0, 0, Math.PI * 2);
  ctx.fill();

  const vy = by - liftY;
  // Subtle visibility halo when moving fast or airborne.
  if (speed > 260 || bz > 6) {
    ctx.fillStyle = isAirborneShot ? 'rgba(251, 191, 36, 0.28)' : 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.arc(bx, vy, r + 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ball sphere shading + rotating pentagon patches.
  const ballGrad = ctx.createRadialGradient(bx - r * 0.3, vy - r * 0.35, 1, bx, vy, r);
  ballGrad.addColorStop(0, '#ffffff');
  ballGrad.addColorStop(0.7, '#e2e8f0');
  ballGrad.addColorStop(1, '#64748b');
  ctx.fillStyle = ballGrad;
  ctx.beginPath();
  ctx.arc(bx, vy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  const spinPhase = Number(b.spin || 0) * time * 4 + (bx + by) * 0.04;
  ctx.fillStyle = '#0f172a';
  for (let i = 0; i < 3; i += 1) {
    const a = spinPhase + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(bx + Math.cos(a) * r * 0.42, vy + Math.sin(a) * r * 0.42, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw turf divots, sparks, fluttering goal confetti ribbons, and corner pyro flares.
 */
export function drawParticles(ctx, world) {
  const list = Array.isArray(world?.particles) ? world.particles : [];
  ctx.save();
  for (let i = 0; i < list.length; i += 1) {
    const pt = list[i];
    const life = Number(pt.life ?? 1);
    const maxLife = Math.max(0.01, Number(pt.maxLife ?? 1));
    const alpha = clampVal(life / maxLife, 0, 1);
    const py = pt.y - (pt.z || 0) * 0.82;
    const sz = pt.size || 3;

    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color || '#ffffff';

    if (pt.kind === 'confetti') {
      ctx.save();
      ctx.translate(pt.x, py);
      ctx.rotate((pt.rot || 0) + (1 - alpha) * 6);
      ctx.fillRect(-sz, -sz * 0.42, sz * 2, sz * 0.84);
      ctx.restore();
    } else if (pt.kind === 'pyro') {
      ctx.fillStyle = pt.color || '#fbbf24';
      ctx.beginPath();
      ctx.arc(pt.x, py, sz * (0.7 + alpha * 0.7), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(pt.x, py, sz, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
