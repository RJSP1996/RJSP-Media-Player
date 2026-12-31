import { useEffect, useState } from 'react';
import { computeDisplayProfile, type DisplayProfile } from '../utils/display';

function readProfile(): DisplayProfile {
  if (typeof window === 'undefined') {
    return computeDisplayProfile(1440, 900, 1920, 1080, 1);
  }
  return computeDisplayProfile(
    window.innerWidth,
    window.innerHeight,
    window.screen?.availWidth ?? window.innerWidth,
    window.screen?.availHeight ?? window.innerHeight,
    window.devicePixelRatio || 1
  );
}

/**
 * React hook that tracks window size, monitor resolution, and Windows DPI scaling
 * and updates responsive layout CSS variables seamlessly.
 */
export function useDisplayAdapt(): DisplayProfile {
  const [profile, setProfile] = useState<DisplayProfile>(readProfile);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const next = readProfile();
        setProfile((prev) =>
          prev.viewportWidth === next.viewportWidth &&
          prev.viewportHeight === next.viewportHeight &&
          prev.screenWidth === next.screenWidth &&
          prev.screenHeight === next.screenHeight &&
          prev.scalingPercent === next.scalingPercent &&
          prev.tier === next.tier
            ? prev
            : next
        );
      });
    };

    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('orientationchange', update, { passive: true });

    // Listen to DPI / monitor scaling changes when moving across displays
    let dprQuery: MediaQueryList | null = null;
    const bindDprListener = () => {
      if (dprQuery) {
        dprQuery.removeEventListener('change', onDprChange);
      }
      dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      dprQuery.addEventListener('change', onDprChange);
    };

    const onDprChange = () => {
      update();
      bindDprListener();
    };

    bindDprListener();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      if (dprQuery) {
        dprQuery.removeEventListener('change', onDprChange);
      }
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--drawer-width', `${profile.drawerWidth}px`);
    root.style.setProperty('--ui-scale', String(profile.uiScale));
    root.dataset.resolutionTier = profile.tier;
  }, [profile.drawerWidth, profile.uiScale, profile.tier]);

  return profile;
}
