import React, { useEffect, useRef, useState } from 'react';
import { Html5QrcodeScanner, Html5QrcodeScanType } from 'html5-qrcode';

export const playScanBeep = () => {
  try {
    const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1760; // A6 note - crisp POS beep
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch (e) {
    // Audio muted or not supported
  }
};

export const playErrorBeep = () => {
  try {
    const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 320;
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch (e) {
    // Audio muted
  }
};

interface BarcodeScannerProps {
  onResult: (result: string) => void;
  onClose: () => void;
  continuous?: boolean;
  title?: string;
  lastScannedItemName?: string | null;
}

export const BarcodeScanner: React.FC<BarcodeScannerProps> = ({
  onResult,
  onClose,
  continuous = false,
  title = "Scan Barcode / QR",
  lastScannedItemName
}) => {
  const lastScanRef = useRef<{ text: string; time: number } | null>(null);
  const [isContinuous, setIsContinuous] = useState(continuous);
  const [scanCount, setScanCount] = useState(0);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const mediaStreamTrackRef = useRef<MediaStreamTrack | null>(null);

  useEffect(() => {
    const scanner = new Html5QrcodeScanner(
      "reader",
      { 
        fps: 12, 
        qrbox: { width: 260, height: 260 },
        supportedScanTypes: [Html5QrcodeScanType.SCAN_TYPE_CAMERA],
        rememberLastUsedCamera: true,
      },
      false
    );

    scanner.render(
      (decodedText) => {
        const now = Date.now();
        // Prevent duplicate rapid triggers within 1.5s in continuous mode
        if (isContinuous && lastScanRef.current && lastScanRef.current.text === decodedText && (now - lastScanRef.current.time) < 1500) {
           return;
        }
        lastScanRef.current = { text: decodedText, time: now };
        
        playScanBeep();
        setScanCount(prev => prev + 1);

        if (!isContinuous) {
          scanner.clear().catch(console.error);
        }
        onResult(decodedText);
      },
      (err) => {
        // Silent scan frame polling
      }
    );

    // Attempt torch detection
    setTimeout(() => {
      try {
        const videoEl = document.querySelector("#reader video") as HTMLVideoElement;
        if (videoEl && videoEl.srcObject) {
          const stream = videoEl.srcObject as MediaStream;
          const track = stream.getVideoTracks()[0];
          if (track) {
            mediaStreamTrackRef.current = track;
            const capabilities = (track as any).getCapabilities?.() || {};
            if (capabilities.torch) {
              setTorchSupported(true);
            }
          }
        }
      } catch (e) {
        // Torch not available
      }
    }, 1000);

    return () => {
      scanner.clear().catch(console.error);
    };
  }, [onResult, isContinuous]);

  const toggleTorch = async () => {
    if (!mediaStreamTrackRef.current) return;
    try {
      const nextState = !torchOn;
      await (mediaStreamTrackRef.current as any).applyConstraints({
        advanced: [{ torch: nextState }]
      });
      setTorchOn(nextState);
    } catch (e) {
      console.warn("Torch toggle failed:", e);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center p-3 md:p-6 bg-slate-950/90 backdrop-blur-lg animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl relative flex flex-col max-h-[92vh]">
        
        {/* Top Header */}
        <div className="p-4 bg-slate-900 border-b border-slate-800 flex justify-between items-center text-white">
          <div className="flex items-center space-x-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
            <h3 className="font-black text-sm uppercase tracking-wider">{title}</h3>
            {isContinuous && (
              <span className="bg-indigo-600/30 text-indigo-400 border border-indigo-500/40 text-[10px] font-bold px-2.5 py-0.5 rounded-full">
                Hands-Free POS
              </span>
            )}
          </div>

          <div className="flex items-center space-x-2">
            {torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center space-x-1 ${
                  torchOn ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20' : 'bg-slate-800 text-slate-300'
                }`}
              >
                <span>{torchOn ? '⚡ Torch ON' : '💡 Torch'}</span>
              </button>
            )}

            <button 
              onClick={onClose} 
              className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-full transition-all active:scale-90"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Video Scanner Container */}
        <div className="relative flex-1 bg-black flex flex-col justify-center items-center overflow-hidden">
          <div id="reader" className="w-full h-full min-h-[300px]"></div>

          {/* Scanned Badge Counter */}
          {scanCount > 0 && (
            <div className="absolute top-3 left-3 bg-emerald-500/90 text-slate-950 font-black px-3 py-1 rounded-full text-xs shadow-lg backdrop-blur-md animate-bounce">
              ✓ {scanCount} Scanned
            </div>
          )}
        </div>

        {/* Bottom Control & Feedback Bar */}
        <div className="p-4 bg-slate-900 border-t border-slate-800 space-y-3">
          {lastScannedItemName && (
            <div className="bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 p-3 rounded-2xl flex items-center justify-between animate-in zoom-in-95">
              <div className="flex items-center space-x-2 truncate">
                <span className="text-lg">🛒</span>
                <span className="text-xs font-bold truncate">Added: <strong className="text-white font-black">{lastScannedItemName}</strong></span>
              </div>
              <span className="text-[10px] bg-emerald-500 text-slate-950 font-black px-2 py-0.5 rounded-md uppercase">In Cart</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setIsContinuous(!isContinuous)}
              className={`flex-1 py-2.5 px-4 rounded-xl font-bold text-xs uppercase tracking-wider transition-all border flex items-center justify-center space-x-2 ${
                isContinuous 
                  ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-300' 
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              <span>{isContinuous ? '🔄 Continuous Scan: ON' : '🎯 Single Scan Mode'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-6 bg-slate-800 hover:bg-slate-700 text-white font-black rounded-xl text-xs uppercase tracking-wider transition-all active:scale-95"
            >
              Done
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};

