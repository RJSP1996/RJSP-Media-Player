export type ResolutionTier = 'compact' | 'hd' | 'fhd' | 'qhd' | 'uhd';

export interface DisplayProfile {
  viewportWidth: number;
  viewportHeight: number;
  screenWidth: number;
  screenHeight: number;
  dpr: number;
  scalingPercent: number;
  tier: ResolutionTier;
  tierLabel: string;
  uiScale: number;
  drawerWidth: number;
  autoOverlayDrawer: boolean;
  compactTransport: boolean;
}

/**
 * Classify effective display resolution & DPI scaling into a responsive UI profile.
 * Ensures clean proportions from 1280x720 HD up to 3840x2160 4K UHD and 100%–200% Windows scaling.
 */
export function computeDisplayProfile(
  viewportWidth: number,
  viewportHeight: number,
  screenWidth = viewportWidth,
  screenHeight = viewportHeight,
  dpr = 1
): DisplayProfile {
  const safeVw = Math.max(160, Math.round(viewportWidth));
  const safeVh = Math.max(120, Math.round(viewportHeight));
  const safeSw = Math.max(safeVw, Math.round(screenWidth));
  const safeSh = Math.max(safeVh, Math.round(screenHeight));
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const scalingPercent = Math.round(safeDpr * 100);

  // Physical horizontal pixels estimate for monitor tier detection
  const effectiveWidth = Math.max(safeVw, safeSw);

  let tier: ResolutionTier = 'fhd';
  let tierLabel = 'Full HD';
  let uiScale = 1;
  let drawerWidth = 340;
  let autoOverlayDrawer = false;
  let compactTransport = false;

  if (safeVw < 900) {
    tier = 'compact';
    tierLabel = 'Compact';
    uiScale = 1;
    drawerWidth = Math.min(340, safeVw);
    autoOverlayDrawer = true;
    compactTransport = true;
  } else if (safeVw <= 1366 && effectiveWidth <= 1440) {
    tier = 'hd';
    tierLabel = 'HD';
    uiScale = 0.96;
    drawerWidth = 310;
    autoOverlayDrawer = false;
    compactTransport = safeVw < 1100;
  } else if (effectiveWidth >= 3200 || safeVw >= 2800) {
    tier = 'uhd';
    tierLabel = '4K UHD';
    uiScale = safeDpr <= 1.25 ? 1.12 : 1.04;
    drawerWidth = 400;
    autoOverlayDrawer = false;
    compactTransport = false;
  } else if (effectiveWidth >= 2200 || safeVw >= 2000) {
    tier = 'qhd';
    tierLabel = '2K QHD';
    uiScale = safeDpr <= 1.25 ? 1.06 : 1.0;
    drawerWidth = 370;
    autoOverlayDrawer = false;
    compactTransport = false;
  } else {
    tier = 'fhd';
    tierLabel = 'Full HD';
    uiScale = 1;
    drawerWidth = 340;
    autoOverlayDrawer = false;
    compactTransport = false;
  }

  return {
    viewportWidth: safeVw,
    viewportHeight: safeVh,
    screenWidth: safeSw,
    screenHeight: safeSh,
    dpr: safeDpr,
    scalingPercent,
    tier,
    tierLabel,
    uiScale,
    drawerWidth,
    autoOverlayDrawer,
    compactTransport,
  };
}

/**
 * Clamp a window rectangle inside the visible work area of a monitor so it never opens off-screen.
 */
export function clampBoundsToWorkArea(
  bounds: { x: number; y: number; width: number; height: number },
  workArea: { x: number; y: number; width: number; height: number },
  minWidth = 200,
  minHeight = 140
): { x: number; y: number; width: number; height: number } {
  const effectiveMinW = Math.min(minWidth, workArea.width);
  const effectiveMinH = Math.min(minHeight, workArea.height);
  const width = Math.max(effectiveMinW, Math.min(Math.round(bounds.width), workArea.width));
  const height = Math.max(effectiveMinH, Math.min(Math.round(bounds.height), workArea.height));

  const maxX = workArea.x + Math.max(0, workArea.width - width);
  const maxY = workArea.y + Math.max(0, workArea.height - height);
  const x = Math.max(workArea.x, Math.min(Math.round(bounds.x), maxX));
  const y = Math.max(workArea.y, Math.min(Math.round(bounds.y), maxY));

  return { x, y, width, height };
}
