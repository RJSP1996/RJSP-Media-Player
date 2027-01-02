import { useCallback, useEffect, useRef } from 'react';
import { EQ_FREQUENCY_HZ } from '../data/seed';
import type { AudioEqState } from '../types/media';

interface AudioEngineOptions {
  mediaRef: React.RefObject<HTMLVideoElement | null>;
  eq: AudioEqState;
  volume: number; // 0 to 2 (200% boost)
  muted: boolean;
  dspRequired: boolean;
}

/**
 * Check whether the current EQ/gain/pan state alters the audio signal.
 */
export function isEqProcessingActive(eq: AudioEqState): boolean {
  if (!eq.enabled) return false;
  if (eq.preamp !== 0 || eq.stereoPan !== 0) return true;
  return eq.bands.some((b) => b !== 0);
}

/**
 * Low-latency Web Audio API engine delivering:
 * - Native hardware-synchronized pass-through when DSP is inactive (0ms A/V drift)
 * - Automatic on-demand Web Audio attachment for 10-band EQ, >100% boost, stereo pan, or visualizer
 * - Clean filter-chain bypass when EQ returns to flat after capture
 */
export function useAudioEngine({
  mediaRef,
  eq,
  volume,
  muted,
  dspRequired,
}: AudioEngineOptions) {
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const preampRef = useRef<GainNode | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const pannerRef = useRef<StereoPannerNode | null>(null);
  const boostGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const attachedElRef = useRef<HTMLVideoElement | null>(null);
  const routingModeRef = useRef<'none' | 'bypass' | 'full'>('none');

  const latestEqRef = useRef(eq);
  latestEqRef.current = eq;
  const latestVolumeRef = useRef(volume);
  latestVolumeRef.current = volume;
  const latestMutedRef = useRef(muted);
  latestMutedRef.current = muted;
  const latestDspRequiredRef = useRef(dspRequired);
  latestDspRequiredRef.current = dspRequired;

  const ensureContext = useCallback(() => {
    if (ctxRef.current) {
      if (ctxRef.current.state === 'suspended') {
        void ctxRef.current.resume().catch(() => undefined);
      }
      return ctxRef.current;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx({ latencyHint: 'interactive' });
    const preamp = ctx.createGain();
    const filters = EQ_FREQUENCY_HZ.map((hz, idx) => {
      const f = ctx.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCY_HZ.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = hz;
      f.Q.value = idx === 0 || idx === EQ_FREQUENCY_HZ.length - 1 ? 0.7 : 1.4;
      f.gain.value = 0;
      return f;
    });
    const panner = ctx.createStereoPanner();
    const boostGain = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.78;

    let node: AudioNode = preamp;
    for (const f of filters) {
      node.connect(f);
      node = f;
    }
    node.connect(panner);
    panner.connect(boostGain);
    boostGain.connect(analyser);
    analyser.connect(ctx.destination);

    ctxRef.current = ctx;
    preampRef.current = preamp;
    filtersRef.current = filters;
    pannerRef.current = panner;
    boostGainRef.current = boostGain;
    analyserRef.current = analyser;
    return ctx;
  }, []);

  const updateGraphRouting = useCallback((mode: 'bypass' | 'full') => {
    const src = sourceRef.current;
    const preamp = preampRef.current;
    const boostGain = boostGainRef.current;
    if (!src || !preamp || !boostGain) return;
    if (routingModeRef.current === mode) return;

    try {
      src.disconnect();
    } catch {
      // Ignore disconnect errors during rapid source transitions
    }

    if (mode === 'bypass') {
      // Skip 10 biquad filters & panner so flat playback has zero filter phase delay
      src.connect(boostGain);
    } else {
      src.connect(preamp);
    }
    routingModeRef.current = mode;
  }, []);

  const syncGainAndEq = useCallback(() => {
    const ctx = ctxRef.current;
    const el = mediaRef.current;
    const preamp = preampRef.current;
    const filters = filtersRef.current;
    const panner = pannerRef.current;
    const boostGain = boostGainRef.current;
    const curEq = latestEqRef.current;
    const curVol = latestVolumeRef.current;
    const curMuted = latestMutedRef.current;

    if (ctx && preamp && panner && boostGain) {
      const now = ctx.currentTime;
      const eqActive = isEqProcessingActive(curEq);
      const prevMode = routingModeRef.current;

      if (attachedElRef.current === el && sourceRef.current) {
        updateGraphRouting(eqActive ? 'full' : 'bypass');
      }

      if (eqActive) {
        const preampLinear = Math.pow(10, curEq.preamp / 20);
        preamp.gain.setTargetAtTime(preampLinear, now, 0.015);
        filters.forEach((f, idx) => {
          f.gain.setTargetAtTime(curEq.bands[idx] ?? 0, now, 0.015);
        });
        panner.pan.setTargetAtTime(curEq.stereoPan, now, 0.015);
      } else if (prevMode === 'full') {
        preamp.gain.setTargetAtTime(1, now, 0.015);
        filters.forEach((f) => {
          f.gain.setTargetAtTime(0, now, 0.015);
        });
        panner.pan.setTargetAtTime(0, now, 0.015);
      }
    }

    if (el) {
      if (attachedElRef.current === el && boostGain && ctx) {
        // Ensure AudioContext is running whenever audio is routed through Web Audio
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => undefined);
        }
        el.volume = 1;
        el.muted = curMuted;
        boostGain.gain.setTargetAtTime(curMuted ? 0 : curVol, ctx.currentTime, 0.015);
      } else {
        // Native HTML5 audio pipeline (hardware-compensated A/V sync)
        el.volume = curMuted ? 0 : Math.min(1, curVol);
        el.muted = curMuted;
      }
    }
  }, [mediaRef, updateGraphRouting]);

  const attachMediaElement = useCallback(
    (allowWebAudio = true) => {
      const el = mediaRef.current;
      if (!el) return;

      const shouldCapture = allowWebAudio && latestDspRequiredRef.current;

      // Never detach an already-captured element into silence (Web Audio spec binds
      // createMediaElementSource permanently to the DOM element); instead bypass DSP filters.
      if (attachedElRef.current === el) {
        syncGainAndEq();
        return;
      }

      if (!shouldCapture) {
        syncGainAndEq();
        return;
      }

      if (attachedElRef.current && attachedElRef.current !== el) {
        try {
          sourceRef.current?.disconnect();
        } catch {
          // Ignore
        }
        sourceRef.current = null;
        attachedElRef.current = null;
        routingModeRef.current = 'none';
      }

      const ctx = ensureContext();
      if (!ctx || !preampRef.current || !boostGainRef.current) return;

      try {
        const src = ctx.createMediaElementSource(el);
        sourceRef.current = src;
        attachedElRef.current = el;
        routingModeRef.current = 'none';
        updateGraphRouting(isEqProcessingActive(latestEqRef.current) ? 'full' : 'bypass');
      } catch {
        // Already bound or cross-origin without CORS — fall back gracefully to native volume
      }
      syncGainAndEq();
    },
    [ensureContext, mediaRef, syncGainAndEq, updateGraphRouting]
  );

  useEffect(() => {
    syncGainAndEq();
  }, [eq, volume, muted, dspRequired, syncGainAndEq]);

  // Resume Web Audio cleanly on user interaction so playback never stays silenced
  useEffect(() => {
    const resumeIfSuspended = () => {
      if (ctxRef.current?.state === 'suspended') {
        void ctxRef.current.resume().catch(() => undefined);
      }
    };
    window.addEventListener('pointerdown', resumeIfSuspended, { passive: true });
    window.addEventListener('keydown', resumeIfSuspended, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', resumeIfSuspended);
      window.removeEventListener('keydown', resumeIfSuspended);
    };
  }, []);

  useEffect(() => {
    return () => {
      try {
        sourceRef.current?.disconnect();
      } catch {
        // Ignore
      }
      ctxRef.current?.close().catch(() => undefined);
    };
  }, []);

  return {
    analyserRef,
    attachMediaElement,
    ensureContext,
  };
}
