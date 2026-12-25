import type { AlbionMapEntry, ResourceType, ZoneFeatures, ZoneResourceEntry } from '../types/ava';

export type HandleFacing = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

export interface PortalHandleDef {
  id: string;
  left: string;
  top: string;
  disabled?: boolean;
}

export const ROADS_NODE_SIZE = 340;
export const NON_ROADS_NODE_SIZE = 240;

export function getDiamondBoundaryPoint(
  centerX: number,
  centerY: number,
  targetX: number,
  targetY: number,
  nodeSize: number
): { x: number; y: number } {
  const dx = targetX - centerX;
  const dy = targetY - centerY;
  const l1 = Math.abs(dx) + Math.abs(dy);
  if (l1 < 1e-3) {
    return { x: centerX, y: centerY };
  }
  const halfDiag = nodeSize / 2;
  const t = halfDiag / l1;
  return {
    x: centerX + dx * t,
    y: centerY + dy * t,
  };
}

export function getShapeHandles(mapType: AlbionMapEntry['mapType'] | string, mapShape?: string): PortalHandleDef[] {
  if (mapType === 'roadsHideout' || mapShape === 'rest') {
    return [
      { id: 'n', left: '75%', top: '25%' },
      { id: 'e', left: '75%', top: '75%' },
      { id: 's', left: '25%', top: '75%' },
      { id: 'w', left: '25%', top: '25%' },
    ];
  }

  switch (mapShape) {
    case 'c':
      return [
        { id: 'c-p1', left: '36.40%', top: '13.60%' },
        { id: 'c-p2', left: '11.80%', top: '38.20%' },
        { id: 'c-p3', left: '17.80%', top: '67.80%' },
        { id: 'c-p4', left: '32.00%', top: '82.00%' },
        { id: 'c-p5', left: '68.60%', top: '81.40%' },
        { id: 'c-p6', left: '86.00%', top: '64.00%' },
      ];
    case 'f':
      return [
        { id: 'f-p1', left: '21.60%', top: '28.40%' },
        { id: 'f-p2', left: '37.00%', top: '13.00%' },
        { id: 'f-p3', left: '77.20%', top: '27.20%' },
        { id: 'f-p4', left: '87.40%', top: '37.40%' },
        { id: 'f-p5', left: '70.80%', top: '79.20%' },
        { id: 'f-p6', left: '13.60%', top: '63.60%' },
      ];
    case 'h':
      return [
        { id: 'h-p1', left: '11.00%', top: '39.00%' },
        { id: 'h-p2', left: '35.40%', top: '14.60%' },
        { id: 'h-p3', left: '73.00%', top: '23.00%' },
        { id: 'h-p4', left: '85.20%', top: '64.80%' },
        { id: 'h-p5', left: '59.60%', top: '90.40%' },
        { id: 'h-p6', left: '23.00%', top: '73.00%' },
      ];
    case 'o':
      return [
        { id: 'o-p1', left: '62.80%', top: '12.80%' },
        { id: 'o-p2', left: '89.60%', top: '39.60%' },
        { id: 'o-p3', left: '68.60%', top: '81.40%' },
        { id: 'o-p4', left: '38.80%', top: '88.80%' },
        { id: 'o-p5', left: '12.40%', top: '62.40%' },
        { id: 'o-p6', left: '31.20%', top: '18.80%' },
      ];
    case 'p':
      return [
        { id: 'p-p1', left: '61.20%', top: '11.20%' },
        { id: 'p-p2', left: '76.00%', top: '26.00%' },
        { id: 'p-p3', left: '64.80%', top: '85.20%' },
        { id: 'p-p4', left: '25.20%', top: '75.20%' },
        { id: 'p-p5', left: '11.20%', top: '61.20%' },
        { id: 'p-p6', left: '26.00%', top: '24.00%' },
      ];
    case 's':
      return [
        { id: 's-p1', left: '73.20%', top: '23.20%' },
        { id: 's-p2', left: '87.80%', top: '62.20%' },
        { id: 's-p3', left: '70.80%', top: '79.20%' },
        { id: 's-p4', left: '22.20%', top: '72.20%' },
        { id: 's-p5', left: '10.20%', top: '39.80%' },
        { id: 's-p6', left: '32.20%', top: '17.80%' },
      ];
    case 't':
      return [
        { id: 't-p1', left: '73.20%', top: '23.20%' },
        { id: 't-p2', left: '88.20%', top: '61.80%' },
        { id: 't-p3', left: '77.00%', top: '73.00%' },
        { id: 't-p4', left: '23.80%', top: '73.80%' },
        { id: 't-p5', left: '10.20%', top: '39.80%' },
        { id: 't-p6', left: '38.40%', top: '11.60%' },
      ];
    case 'x':
      return [
        { id: 'x-p1', left: '25.60%', top: '24.40%' },
        { id: 'x-p2', left: '24.60%', top: '74.60%' },
        { id: 'x-p3', left: '34.60%', top: '84.60%' },
        { id: 'x-p4', left: '74.60%', top: '75.40%' },
        { id: 'x-p5', left: '75.20%', top: '25.20%' },
        { id: 'x-p6', left: '65.80%', top: '15.80%' },
      ];
    default:
      if (mapType === 'roads') {
        return [
          { id: 'n', left: '75%', top: '25%' },
          { id: 'e', left: '75%', top: '75%' },
          { id: 's', left: '25%', top: '75%' },
          { id: 'w', left: '25%', top: '25%' },
        ];
      }
      return [
        { id: 'nw', left: '25%', top: '25%' },
        { id: 'ne', left: '75%', top: '25%' },
        { id: 'se', left: '75%', top: '75%' },
        { id: 'sw', left: '25%', top: '75%' },
      ];
  }
}

export function rotatePercentCoords(
  leftStr: string,
  topStr: string,
  steps90: number
): { left: string; top: string } {
  const norm = ((steps90 % 4) + 4) % 4;
  let x = parseFloat(leftStr);
  let y = parseFloat(topStr);
  for (let i = 0; i < norm; i++) {
    // 90 deg CW around (50, 50): (x, y) -> (100 - y, x)
    const nx = 100 - y;
    const ny = x;
    x = nx;
    y = ny;
  }
  return {
    left: `${x.toFixed(2)}%`,
    top: `${y.toFixed(2)}%`,
  };
}

export function getRotatedHandles(
  mapType: string,
  mapShape: string | undefined,
  rotation = 0,
  disabledHandles: string[] = []
): PortalHandleDef[] {
  const base = getShapeHandles(mapType, mapShape);
  const disabledSet = new Set(disabledHandles);
  return base.map((h) => {
    const pos = rotatePercentCoords(h.left, h.top, rotation);
    return {
      ...h,
      left: pos.left,
      top: pos.top,
      disabled: disabledSet.has(h.id),
    };
  });
}

export function getHandleFacing(leftStr: string, topStr: string): HandleFacing {
  const x = parseFloat(leftStr);
  const y = parseFloat(topStr);
  if (Math.abs(x - 50) < 0.5 && Math.abs(y) < 0.5) return 'n';
  if (Math.abs(x - 100) < 0.5 && Math.abs(y - 50) < 0.5) return 'e';
  if (Math.abs(x - 50) < 0.5 && Math.abs(y - 100) < 0.5) return 's';
  if (Math.abs(x) < 0.5 && Math.abs(y - 50) < 0.5) return 'w';
  if (x >= 50 && y < 50) return 'ne';
  if (x > 50 && y >= 50) return 'se';
  if (x <= 50 && y > 50) return 'sw';
  return 'nw';
}

const FACING_ANGLES: Record<HandleFacing, number> = {
  ne: -Math.PI / 4,
  se: Math.PI / 4,
  sw: (3 * Math.PI) / 4,
  nw: (-3 * Math.PI) / 4,
  n: -Math.PI / 2,
  e: 0,
  s: Math.PI / 2,
  w: Math.PI,
};

function cubicAt(
  p0x: number,
  p0y: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  p1x: number,
  p1y: number,
  t: number
): [number, number] {
  const u = 1 - t;
  return [
    u * u * u * p0x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * p1x,
    u * u * u * p0y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * p1y,
  ];
}

export function getCubicEdgePath(params: {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  sourceFacing?: HandleFacing | 'center';
  targetFacing?: HandleFacing | 'center';
  perpOffset?: number;
}): { path: string; labelX: number; labelY: number } {
  const { sourceX, sourceY, targetX, targetY, sourceFacing, targetFacing, perpOffset = 0 } = params;
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const dist = Math.hypot(dx, dy);

  if ((!sourceFacing || sourceFacing === 'center') && (!targetFacing || targetFacing === 'center')) {
    const mx = (sourceX + targetX) / 2;
    const my = (sourceY + targetY) / 2;
    if (Math.abs(perpOffset) < 0.5 || dist < 1) {
      return {
        path: `M ${sourceX},${sourceY} L ${targetX},${targetY}`,
        labelX: mx,
        labelY: my,
      };
    }
    const nx = -dy / dist;
    const ny = dx / dist;
    const cx = mx + nx * perpOffset * 1.5;
    const cy = my + ny * perpOffset * 1.5;
    return {
      path: `M ${sourceX},${sourceY} Q ${cx},${cy} ${targetX},${targetY}`,
      labelX: 0.25 * sourceX + 0.5 * cx + 0.25 * targetX,
      labelY: 0.25 * sourceY + 0.5 * cy + 0.25 * targetY,
    };
  }

  const ctrlDist = Math.min(110, Math.max(48, dist * 0.25));

  const srcAngle =
    sourceFacing && sourceFacing !== 'center'
      ? FACING_ANGLES[sourceFacing]
      : Math.atan2(dy, dx);
  const tgtAngle =
    targetFacing && targetFacing !== 'center'
      ? FACING_ANGLES[targetFacing]
      : Math.atan2(-dy, -dx);

  const c1x = sourceX + Math.cos(srcAngle) * ctrlDist;
  const c1y = sourceY + Math.sin(srcAngle) * ctrlDist;
  const c2x = targetX + Math.cos(tgtAngle) * ctrlDist;
  const c2y = targetY + Math.sin(tgtAngle) * ctrlDist;

  const path = `M ${sourceX},${sourceY} C ${c1x},${c1y} ${c2x},${c2y} ${targetX},${targetY}`;
  const [labelX, labelY] = cubicAt(sourceX, sourceY, c1x, c1y, c2x, c2y, targetX, targetY, 0.5);
  return { path, labelX, labelY };
}

export function getPortalTimingVisual(remainingMs: number, isExpiredForce = false) {
  if (isExpiredForce || remainingMs <= 0) {
    return {
      stroke: '#acadae',
      strokeDasharray: '2 4',
      animated: false,
      color: '#6b7280',
      handleClass: 'handle-edge-grey',
    };
  }
  if (remainingMs < 30 * 60 * 1000) {
    return {
      stroke: '#ef4444',
      strokeDasharray: '2 4',
      animated: true,
      color: '#a30000',
      handleClass: 'handle-edge-red',
    };
  }
  if (remainingMs < 60 * 60 * 1000) {
    return {
      stroke: '#f59e0b',
      strokeDasharray: '6 3',
      animated: true,
      color: '#ac6900',
      handleClass: 'handle-edge-orange',
    };
  }
  return {
    stroke: '#0ee25e',
    strokeDasharray: undefined,
    animated: false,
    color: '#038c36',
    handleClass: 'handle-edge-green',
  };
}

export const CITY_CATEGORY_COLORS: Record<string, { bgColor: string; borderColor: string }> = {
  'Thetford RC': { bgColor: '#5f315f', borderColor: '#b126f6' },
  'Thetford Portal': { bgColor: '#5f315f', borderColor: '#b126f6' },
  'Martlock RC': { bgColor: '#3d5fa3', borderColor: '#70a2ff' },
  'Martlock Portal': { bgColor: '#3d5fa3', borderColor: '#70a2ff' },
  'Bridgewatch RC': { bgColor: '#d06723', borderColor: '#eca67b' },
  'Bridgewatch Portal': { bgColor: '#d06723', borderColor: '#eca67b' },
  'Lymhurst RC': { bgColor: '#4c560f', borderColor: '#049f00' },
  'Lymhurst Portal': { bgColor: '#4c560f', borderColor: '#049f00' },
  'Fort Sterling RC': { bgColor: '#808080', borderColor: '#ffffff' },
  'Fort Sterling Portal': { bgColor: '#808080', borderColor: '#ffffff' },
  'Caerleon RC': { bgColor: '#1f1f1f', borderColor: '#c0392b' },
  "Morgana's Rest": { bgColor: '#1f1f1f', borderColor: '#71562a' },
  "Merlyn's Rest": { bgColor: '#1f1f1f', borderColor: '#004d40' },
  "Arthur's Rest": { bgColor: '#1f1f1f', borderColor: '#D3D3D3' },
};

export function getShapeSilhouettePaths(shape?: string): string[] {
  // Vector road corridors inside 100x100 diamond viewBox
  switch (shape) {
    case 'c':
      return [
        'M 36.4 13.6 L 26 24 Q 15 35 11.8 38.2 L 17.8 67.8 L 32 82 L 68.6 81.4 L 86 64',
        'M 26 24 L 46 38 L 40 62 L 68.6 81.4',
      ];
    case 'f':
      return [
        'M 21.6 28.4 L 50 50 L 37 13',
        'M 77.2 27.2 L 50 50 L 87.4 37.4',
        'M 13.6 63.6 L 50 50 L 70.8 79.2',
      ];
    case 'h':
      return [
        'M 11 39 L 35 50 L 35.4 14.6',
        'M 35 50 L 65 50',
        'M 73 23 L 65 50 L 85.2 64.8',
        'M 23 73 L 35 50 M 65 50 L 59.6 90.4',
      ];
    case 'o':
      return [
        'M 31.2 18.8 L 62.8 12.8 L 89.6 39.6 L 68.6 81.4 L 38.8 88.8 L 12.4 62.4 Z',
        'M 31.2 18.8 L 50 50 L 68.6 81.4',
      ];
    case 'p':
      return [
        'M 61.2 11.2 L 76 26 L 62 48 L 26 24 Z',
        'M 26 24 L 11.2 61.2 L 25.2 75.2 L 64.8 85.2 L 62 48',
      ];
    case 's':
      return [
        'M 32.2 17.8 L 73.2 23.2 L 54 44 L 87.8 62.2 L 70.8 79.2 L 22.2 72.2 L 42 54 L 10.2 39.8',
      ];
    case 't':
      return [
        'M 10.2 39.8 L 50 38 L 73.2 23.2',
        'M 38.4 11.6 L 50 38 L 50 66',
        'M 23.8 73.8 L 50 66 L 77 73 L 88.2 61.8',
      ];
    case 'x':
      return [
        'M 25.6 24.4 L 74.6 75.4',
        'M 65.8 15.8 L 75.2 25.2 L 24.6 74.6 L 34.6 84.6',
      ];
    case 'rest':
      return [
        'M 50 18 L 82 50 L 50 82 L 18 50 Z',
        'M 25 25 L 75 75 M 75 25 L 25 75',
      ];
    default:
      return ['M 25 25 L 75 75 M 75 25 L 25 75'];
  }
}

export function mapKnownFeaturesToZoneFeatures(knownFeatures: string[] = []): ZoneFeatures {
  const resMap: Record<string, ResourceType> = {
    cotton: 'fibre',
    hide: 'leather',
    ore: 'ore',
    rock: 'stone',
    logs: 'wood',
  };
  const resources: ZoneResourceEntry[] = [];
  for (const f of knownFeatures) {
    const rt = resMap[f];
    if (rt && !resources.some((r) => r.type === rt)) {
      resources.push({ type: rt, small: 0, large: 0 });
    }
  }
  return {
    resources,
    treasuresGreenCount: knownFeatures.includes('largeGreenChest') ? 1 : 0,
    treasuresBlueCount: knownFeatures.includes('largeBlueChest') ? 1 : 0,
    treasuresYellowCount: knownFeatures.includes('largeGoldChest') ? 1 : 0,
    dungeonStaticCount: 0,
    dungeonGroupCount: 0,
    crystalCreaturePresent: false,
    lastUpdatedAt: Date.now(),
  };
}
