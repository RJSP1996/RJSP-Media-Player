import { useCallback, useEffect, useRef } from 'react';
import { EQ_FREQUENCY_HZ } from '../data/seed';
import type { AudioEqState } from '../types/media';

interface AudioEngineOptions {
  mediaRef: React.RefObject<HTMLVideoElement | null>;
  eq: AudioEqState;
  volume: number; // 0 to 2 (200% boost)
  muted: boolean;
}

/**
 * Lightweight Web Audio API engine delivering:
 * - Real 10-band peaking equalizer
 * - Preamp & software volume boost up to 200%
 * - Stereo panning
 * - Frequency analyser for audio-mode visualizer
 */
export function useAudioEngine({ mediaRef, eq, volume, muted }: AudioEngineOptions) {
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const preampRef = useRef<GainNode | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const pannerRef = useRef<StereoPannerNode | null>(null);
  const boostGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const attachedElRef = useRef<HTMLVideoElement | null>(null);

  const latestEqRef = useRef(eq);
  latestEqRef.current = eq;
  const latestVolumeRef = useRef(volume);
  latestVolumeRef.current = volume;
  const latestMutedRef = useRef(muted);
  latestMutedRef.current = muted;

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

    const ctx = new AudioCtx();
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

    if (ctx && preamp && panner) {
      const now = ctx.currentTime;
      const preampLinear = curEq.enabled ? Math.pow(10, curEq.preamp / 20) : 1;
      preamp.gain.setTargetAtTime(preampLinear, now, 0.02);
      filters.forEach((f, idx) => {
        const targetDb = curEq.enabled ? (curEq.bands[idx] ?? 0) : 0;
        f.gain.setTargetAtTime(targetDb, now, 0.02);
      });
      panner.pan.setTargetAtTime(curEq.stereoPan, now, 0.02);
    }

    if (el) {
      if (attachedElRef.current === el && boostGain && ctx) {
        el.volume = 1;
        el.muted = curMuted;
        boostGain.gain.setTargetAtTime(curMuted ? 0 : curVol, ctx.currentTime, 0.02);
      } else {
        el.volume = curMuted ? 0 : Math.min(1, curVol);
        el.muted = curMuted;
      }
    }
  }, [mediaRef]);

  const attachMediaElement = useCallback(
    (allowWebAudio = true) => {
      const el = mediaRef.current;
      if (!el) return;

      if (!allowWebAudio) {
        if (attachedElRef.current === el) {
          try {
            sourceRef.current?.disconnect();
          } catch {
            // Ignore
          }
          sourceRef.current = null;
          attachedElRef.current = null;
        }
        syncGainAndEq();
        return;
      }

      if (attachedElRef.current === el) {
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
      }

      const ctx = ensureContext();
      if (!ctx || !preampRef.current) return;

      try {
        const src = ctx.createMediaElementSource(el);
        src.connect(preampRef.current);
        sourceRef.current = src;
        attachedElRef.current = el;
      } catch {
        // Already bound or cross-origin without CORS — fall back gracefully to native volume
      }
      syncGainAndEq();
    },
    [ensureContext, mediaRef, syncGainAndEq]
  );

  useEffect(() => {
    syncGainAndEq();
  }, [eq, volume, muted, syncGainAndEq]);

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
