import React, { useState, useRef, useCallback } from "react";
import {
  Upload, Camera, TrendingUp, TrendingDown, MapPin, Check, X, Sparkles,
  Lock, Share2, ChevronRight, RefreshCw, ShoppingBag, Tag, AlertCircle,
  Shirt, ExternalLink
} from "lucide-react";

/* ---------------------------------------------------------
   SOLECHECK — scan a sneaker, get a Flip Score & Wear Score
   Design language: shoebox hangtag / shipping-label aesthetic
--------------------------------------------------------- */

const FREE_SCAN_LIMIT = 5;

const MARKET_ICONS = {
  StockX: "SX",
  GOAT: "GT",
  eBay: "EB",
  "Flight Club": "FC",
  "Brand site": "BR",
  Grailed: "GR",
};

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      const base64 = result.split(",")[1];
      resolve({ base64, mediaType: file.type });
    };
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });
}

function extractJson(text) {
  const cleaned = text.replace(/```json|```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch (e) {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try { return JSON.parse(match[0]); } catch (e2) { /* fall through */ }
    }
    throw new Error("Couldn't make sense of the analysis. Try another photo.");
  }
}

function joinTextBlocks(content) {
  return (content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

async function analyzeSneaker({ base64, mediaType }) {
  // Calls our own /api/analyze serverless function — the Anthropic API key
  // lives server-side there, never in this browser code.
  const response = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ base64, mediaType }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || "The scan couldn't reach the analyzer.");
  }
  const data = await response.json();
  const text = joinTextBlocks(data.content);
  if (!text) throw new Error("No analysis came back for that photo.");
  return extractJson(text);
}

async function findNearbyShops(placeLabel) {
  const response = await fetch("/api/shops", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ placeLabel }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || "Couldn't reach the shop finder.");
  }
  const data = await response.json();
  const text = joinTextBlocks(data.content);
  if (!text) throw new Error("No shops came back for that search.");
  return extractJson(text);
}

async function reverseGeocode(lat, lon) {
  const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
  if (!res.ok) throw new Error("Couldn't resolve your location.");
  const data = await res.json();
  return data.city || data.locality || data.principalSubdivision || "your area";
}

/* ---------- Gauge: circular percentage with slider handle ---------- */
function ScoreGauge({ value, label, color, colorSoft }) {
  const size = 148;
  const stroke = 10;
  const r = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  const offset = c * (1 - pct / 100);
  const angle = (pct / 100) * 360 - 90;
  const rad = (angle * Math.PI) / 180;
  const hx = cx + r * Math.cos(rad);
  const hy = cy + r * Math.sin(rad);

  return (
    <div className="gauge-wrap">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth={stroke}
          strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round"
          transform={`rotate(-90 ${cx} ${cy})`}
          style={{ transition: "stroke-dashoffset 900ms cubic-bezier(.22,1,.36,1)" }}
        />
        <circle cx={hx} cy={hy} r={9} fill="var(--paper)" stroke={color} strokeWidth={3} />
        <text x={cx} y={cy - 4} textAnchor="middle" className="gauge-number" fill="var(--ink)">
          {Math.round(pct)}
        </text>
        <text x={cx} y={cy + 16} textAnchor="middle" className="gauge-pct" fill="var(--ink-soft)">
          / 100
        </text>
      </svg>
      <div className="gauge-label" style={{ color }}>{label}</div>
    </div>
  );
}

function Punch() {
  return <div className="punch" aria-hidden="true" />;
}

function LockedPanel({ children, onUnlock, label }) {
  return (
    <div className="locked-panel">
      <div className="locked-blur">{children}</div>
      <div className="locked-overlay">
        <Lock size={18} />
        <span>{label || "Unlock with Pro"}</span>
        <button className="btn-tiny" onClick={onUnlock}>See Pro</button>
      </div>
    </div>
  );
}

export default function SoleCheckApp() {
  const [image, setImage] = useState(null);
  const [fileMeta, setFileMeta] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [scansUsed, setScansUsed] = useState(0);
  const [isPro, setIsPro] = useState(false);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [showShops, setShowShops] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [locating, setLocating] = useState(false);
  const [nearbyShops, setNearbyShops] = useState(null);
  const [shopError, setShopError] = useState(null);
  const [placeLabel, setPlaceLabel] = useState(null);
  const inputRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const scansLeft = FREE_SCAN_LIMIT - scansUsed;
  const outOfScans = !isPro && scansLeft <= 0;

  const handleFile = useCallback(async (file) => {
    if (!file || !file.type.startsWith("image/")) {
      setError("That doesn't look like an image. Try a photo of the shoe.");
      return;
    }
    setError(null);
    setResult(null);
    try {
      const { base64, mediaType } = await fileToBase64(file);
      setImage(`data:${mediaType};base64,${base64}`);
      setFileMeta({ base64, mediaType });
    } catch (e) {
      setError(e.message);
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      // videoRef may not be mounted yet on this render pass
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 0);
    } catch (e) {
      setCameraError("Couldn't access your camera. Check permissions, or choose a photo instead.");
    }
  }, []);

  const capturePhoto = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    const base64 = dataUrl.split(",")[1];
    setImage(dataUrl);
    setFileMeta({ base64, mediaType: "image/jpeg" });
    setResult(null);
    setError(null);
    stopCamera();
  }, [stopCamera]);

  const locateShops = useCallback(async () => {
    setShopError(null);
    setNearbyShops(null);
    if (!navigator.geolocation) {
      setShopError("Location isn't available in this browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const label = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
          setPlaceLabel(label);
          const data = await findNearbyShops(label);
          setNearbyShops(data.shops || []);
        } catch (e) {
          setShopError(e.message || "Couldn't find shops near you.");
        } finally {
          setLocating(false);
        }
      },
      () => {
        setShopError("Location permission was denied.");
        setLocating(false);
      }
    );
  }, []);

  const runScan = async () => {
    if (!fileMeta) return;
    if (outOfScans) { setShowUpgrade(true); return; }
    setScanning(true);
    setError(null);
    try {
      const data = await analyzeSneaker(fileMeta);
      setResult(data);
      if (!isPro) setScansUsed((n) => n + 1);
    } catch (e) {
      setError(e.message || "The scan failed. Try again.");
    } finally {
      setScanning(false);
    }
  };

  const reset = () => {
    stopCamera();
    setImage(null);
    setFileMeta(null);
    setResult(null);
    setError(null);
  };

  return (
    <div className="app">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&display=swap');

        :root {
          --paper: #EDE6D6;
          --paper-2: #E4DCC7;
          --ink: #1C1B19;
          --ink-soft: #6b6456;
          --flip-green: #2F6B4F;
          --flip-green-soft: #7fae95;
          --wear-rust: #B5502E;
          --wear-rust-soft: #d69a82;
          --tag-gold: #C79429;
          --line: #C9BFA8;
          --card: #F5F0E4;
          --danger: #B5502E;
        }

        * { box-sizing: border-box; }
        .app {
          background: var(--paper);
          background-image:
            radial-gradient(circle at 1px 1px, rgba(28,27,25,0.06) 1px, transparent 0);
          background-size: 18px 18px;
          color: var(--ink);
          font-family: 'Space Grotesk', sans-serif;
          min-height: 100%;
          padding: 0 0 60px 0;
        }
        .display { font-family: 'Bebas Neue', sans-serif; letter-spacing: 0.5px; }
        .mono { font-family: 'JetBrains Mono', monospace; }

        .wrap { max-width: 880px; margin: 0 auto; padding: 0 20px; }

        /* Header */
        .header {
          display: flex; align-items: center; justify-content: space-between;
          padding: 22px 20px 18px 20px; border-bottom: 2px solid var(--ink);
          max-width: 880px; margin: 0 auto;
        }
        .logo { display: flex; align-items: center; gap: 10px; }
        .logo-mark {
          width: 34px; height: 34px; border: 2.5px solid var(--ink); border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          font-family: 'Bebas Neue', sans-serif; font-size: 15px;
        }
        .logo-text { font-family: 'Bebas Neue', sans-serif; font-size: 26px; letter-spacing: 1px; }
        .header-right { display: flex; align-items: center; gap: 14px; }
        .scan-counter {
          font-family: 'JetBrains Mono', monospace; font-size: 12px; color: var(--ink-soft);
          border: 1.5px dashed var(--line); padding: 5px 10px; border-radius: 20px;
        }
        .btn-pro {
          background: var(--ink); color: var(--paper); border: none; padding: 9px 16px;
          border-radius: 20px; font-weight: 600; font-size: 13px; cursor: pointer;
          display: flex; align-items: center; gap: 6px; transition: transform 120ms ease;
        }
        .btn-pro:hover { transform: translateY(-1px); }

        /* Hero */
        .hero { padding: 46px 20px 10px; text-align: center; }
        .hero-eyebrow {
          font-family: 'JetBrains Mono', monospace; font-size: 12px; letter-spacing: 2px;
          text-transform: uppercase; color: var(--wear-rust); margin-bottom: 10px;
        }
        .hero h1 {
          font-family: 'Bebas Neue', sans-serif; font-size: clamp(42px, 8vw, 74px);
          line-height: 0.95; margin: 0 0 14px; letter-spacing: 0.5px;
        }
        .hero p { color: var(--ink-soft); font-size: 16px; max-width: 480px; margin: 0 auto 34px; }

        /* Dropzone: shoebox lid */
        .box {
          max-width: 520px; margin: 0 auto; border: 2.5px solid var(--ink);
          border-radius: 6px; background: var(--card); position: relative;
          box-shadow: 6px 6px 0 var(--ink);
        }
        .box-lid {
          padding: 46px 24px; text-align: center; cursor: pointer;
          border-bottom: 2px dashed var(--line);
        }
        .box-lid:hover { background: var(--paper-2); }
        .box-icon {
          width: 60px; height: 60px; border-radius: 50%; border: 2px solid var(--ink);
          display: flex; align-items: center; justify-content: center; margin: 0 auto 16px;
        }
        .box-lid h3 { font-family: 'Bebas Neue', sans-serif; font-size: 26px; margin: 0 0 6px; }
        .box-lid p { color: var(--ink-soft); font-size: 13px; margin: 0; }
        .box-tag {
          display: flex; align-items: center; justify-content: space-between;
          padding: 12px 20px; font-family: 'JetBrains Mono', monospace; font-size: 11px;
          color: var(--ink-soft);
        }

        .camera-view {
          position: relative; background: #000; border-bottom: 2px dashed var(--line);
          aspect-ratio: 4 / 3; overflow: hidden; display: flex; align-items: center; justify-content: center;
        }
        .camera-feed { width: 100%; height: 100%; object-fit: cover; }
        .shutter-btn {
          position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%);
          width: 60px; height: 60px; border-radius: 50%; background: #fff; border: 4px solid rgba(255,255,255,0.5);
          cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0;
        }
        .shutter-ring { width: 44px; height: 44px; border-radius: 50%; border: 2.5px solid var(--ink); }
        .camera-cancel {
          position: absolute; top: 12px; right: 12px; width: 32px; height: 32px; border-radius: 50%;
          background: rgba(0,0,0,0.5); color: #fff; border: none; cursor: pointer;
          display: flex; align-items: center; justify-content: center;
        }
        .camera-error-text { color: var(--wear-rust); font-size: 12.5px; margin-top: 8px; }
        .fallback-link { text-decoration: underline; cursor: pointer; }

        .preview-wrap { padding: 20px; }
        .preview-img {
          width: 100%; max-height: 320px; object-fit: contain; border: 2px solid var(--ink);
          border-radius: 4px; background: #fff;
        }
        .preview-actions { display: flex; gap: 10px; margin-top: 16px; }
        .btn-primary {
          flex: 1; background: var(--ink); color: var(--paper); border: none; padding: 14px;
          border-radius: 6px; font-weight: 700; font-size: 15px; cursor: pointer;
          display: flex; align-items: center; justify-content: center; gap: 8px;
        }
        .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
        .btn-ghost {
          background: transparent; border: 2px solid var(--ink); color: var(--ink); padding: 14px 18px;
          border-radius: 6px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 6px;
        }

        .error-box {
          max-width: 520px; margin: 14px auto 0; background: #fbeae3; border: 1.5px solid var(--wear-rust);
          color: var(--wear-rust); padding: 12px 14px; border-radius: 6px; font-size: 13px;
          display: flex; align-items: center; gap: 8px;
        }

        .scan-limit-note {
          max-width: 520px; margin: 14px auto 0; text-align: center; font-size: 12.5px; color: var(--ink-soft);
        }

        /* Result card */
        .result { margin-top: 48px; }
        .hangtag {
          background: var(--card); border: 2.5px solid var(--ink); border-radius: 6px;
          box-shadow: 6px 6px 0 var(--ink); position: relative; overflow: hidden;
        }
        .punch {
          width: 16px; height: 16px; border: 2px solid var(--ink); border-radius: 50%;
          position: absolute; top: 16px; left: 16px; background: var(--paper);
        }
        .tag-head {
          padding: 20px 24px 16px 24px; border-bottom: 2px dashed var(--line);
          display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;
        }
        .tag-head-left { padding-left: 24px; }
        .confidence-chip {
          display: inline-block; font-family: 'JetBrains Mono', monospace; font-size: 10.5px;
          text-transform: uppercase; letter-spacing: 1px; padding: 3px 8px; border-radius: 10px;
          border: 1px solid var(--ink-soft); color: var(--ink-soft); margin-bottom: 8px;
        }
        .tag-brand { font-family: 'JetBrains Mono', monospace; font-size: 12px; color: var(--wear-rust); letter-spacing: 1px; text-transform: uppercase; }
        .tag-model { font-family: 'Bebas Neue', sans-serif; font-size: 32px; line-height: 1; margin: 4px 0; }
        .tag-colorway { color: var(--ink-soft); font-size: 14px; }
        .tag-retail { text-align: right; }
        .tag-retail-label { font-size: 11px; color: var(--ink-soft); text-transform: uppercase; letter-spacing: 1px; }
        .tag-retail-value { font-family: 'Bebas Neue', sans-serif; font-size: 30px; }

        .gauges-row {
          display: flex; justify-content: center; gap: 40px; flex-wrap: wrap;
          padding: 28px 20px 8px;
        }
        .gauge-wrap { display: flex; flex-direction: column; align-items: center; gap: 8px; }
        .gauge-number { font-family: 'Bebas Neue', sans-serif; font-size: 30px; }
        .gauge-pct { font-family: 'JetBrains Mono', monospace; font-size: 10px; }
        .gauge-label { font-family: 'JetBrains Mono', monospace; font-size: 12px; letter-spacing: 1.5px; text-transform: uppercase; font-weight: 600; }

        .verdict {
          margin: 6px 24px 24px; padding: 16px 18px; border-radius: 6px;
          background: var(--paper-2); border: 1.5px solid var(--line);
          display: flex; align-items: flex-start; gap: 12px;
        }
        .verdict-badge {
          font-family: 'Bebas Neue', sans-serif; font-size: 20px; padding: 4px 12px;
          border-radius: 4px; border: 2px solid var(--ink); flex-shrink: 0;
        }
        .verdict-note { font-size: 14px; color: var(--ink); padding-top: 3px; }

        .section-title {
          font-family: 'JetBrains Mono', monospace; font-size: 12px; letter-spacing: 2px;
          text-transform: uppercase; color: var(--ink-soft); padding: 0 24px 12px;
          display: flex; align-items: center; gap: 8px;
        }

        .price-list { padding: 0 24px 20px; display: flex; flex-direction: column; gap: 8px; }
        .price-row {
          display: flex; align-items: center; justify-content: space-between;
          padding: 10px 14px; background: var(--paper); border: 1.5px solid var(--line); border-radius: 5px;
          text-decoration: none; color: inherit; cursor: pointer;
        }
        .price-row:hover { border-color: var(--ink); }
        .price-plat { display: flex; align-items: center; gap: 10px; font-weight: 600; font-size: 14px; }
        .plat-icon {
          width: 26px; height: 26px; border-radius: 50%; background: var(--ink); color: var(--paper);
          display: flex; align-items: center; justify-content: center; font-family: 'JetBrains Mono', monospace;
          font-size: 9px; font-weight: 700;
        }
        .price-val { font-family: 'JetBrains Mono', monospace; font-weight: 600; font-size: 14px; }

        .style-grid { padding: 0 24px 24px; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .style-card {
          background: var(--paper); border: 1.5px solid var(--line); border-radius: 5px; padding: 14px;
          font-size: 13.5px; display: flex; gap: 8px; align-items: flex-start;
        }

        .locked-panel { position: relative; padding: 0 24px 24px; }
        .locked-blur { filter: blur(5px); pointer-events: none; user-select: none; opacity: 0.6; }
        .locked-overlay {
          position: absolute; inset: 0 24px 24px; display: flex; flex-direction: column;
          align-items: center; justify-content: center; gap: 8px; font-size: 13px; color: var(--ink-soft);
          font-weight: 600;
        }
        .btn-tiny {
          background: var(--ink); color: var(--paper); border: none; padding: 7px 14px;
          border-radius: 16px; font-size: 12px; font-weight: 700; cursor: pointer; margin-top: 2px;
        }

        .market-note {
          margin: 0 24px 24px; padding: 12px 14px; border-radius: 6px; font-size: 13px;
          background: #fbf3df; border: 1.5px solid var(--tag-gold); color: #6b5416;
        }

        .tag-footer {
          display: flex; justify-content: space-between; align-items: center;
          padding: 16px 24px; border-top: 2px dashed var(--line);
        }
        .btn-share {
          display: flex; align-items: center; gap: 6px; background: transparent; border: 2px solid var(--ink);
          padding: 9px 16px; border-radius: 6px; font-weight: 600; font-size: 13px; cursor: pointer;
        }
        .btn-rescan {
          display: flex; align-items: center; gap: 6px; background: transparent; border: none;
          color: var(--ink-soft); font-size: 13px; cursor: pointer; text-decoration: underline;
        }

        /* Where to sell */
        .sell-section { margin-top: 56px; }
        .sell-header { display: flex; align-items: center; justify-content: space-between; padding: 0 4px 16px; }
        .sell-header h2 { font-family: 'Bebas Neue', sans-serif; font-size: 30px; margin: 0; }
        .sell-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
        .sell-card {
          border: 2px solid var(--ink); border-radius: 6px; padding: 16px; background: var(--card);
          display: flex; flex-direction: column; gap: 8px;
        }
        .sell-card-icon {
          width: 32px; height: 32px; border-radius: 50%; background: var(--ink); color: var(--paper);
          display: flex; align-items: center; justify-content: center; font-family: 'JetBrains Mono', monospace;
          font-size: 10px; font-weight: 700;
        }
        .sell-card-name { font-weight: 700; font-size: 14px; }
        .sell-card-desc { font-size: 12px; color: var(--ink-soft); flex-grow: 1; }
        .sell-card-link { font-size: 12px; font-weight: 600; display: flex; align-items: center; gap: 4px; color: var(--wear-rust); }

        .locate-btn {
          display: flex; align-items: center; gap: 6px; background: transparent; border: 1.5px dashed var(--ink-soft);
          color: var(--ink-soft); padding: 8px 14px; border-radius: 20px; font-size: 12.5px; cursor: pointer;
        }
        .locate-panel {
          margin-top: 14px; padding: 14px 16px; border: 1.5px solid var(--line); border-radius: 6px;
          background: var(--card); font-size: 13px; color: var(--ink-soft);
        }

        /* Pricing */
        .pricing-section { margin-top: 60px; }
        .pricing-section h2 {
          font-family: 'Bebas Neue', sans-serif; font-size: 34px; text-align: center; margin: 0 0 6px;
        }
        .pricing-sub { text-align: center; color: var(--ink-soft); font-size: 14px; margin-bottom: 28px; }
        .plans { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
        .plan-card {
          border: 2px solid var(--ink); border-radius: 8px; padding: 24px; background: var(--card);
          display: flex; flex-direction: column; gap: 14px;
        }
        .plan-card.pro { background: var(--ink); color: var(--paper); box-shadow: 6px 6px 0 var(--tag-gold); }
        .plan-name { font-family: 'Bebas Neue', sans-serif; font-size: 24px; }
        .plan-price { font-family: 'Bebas Neue', sans-serif; font-size: 40px; }
        .plan-price span { font-family: 'Space Grotesk', sans-serif; font-size: 14px; opacity: 0.7; }
        .plan-feat { display: flex; align-items: flex-start; gap: 8px; font-size: 13.5px; }
        .plan-btn {
          margin-top: auto; padding: 12px; border-radius: 6px; font-weight: 700; cursor: pointer; border: none;
        }
        .plan-btn.dark { background: var(--ink); color: var(--paper); }
        .plan-btn.light { background: var(--tag-gold); color: var(--ink); }

        .footer-note {
          text-align: center; margin-top: 50px; font-size: 11.5px; color: var(--ink-soft);
          font-family: 'JetBrains Mono', monospace;
        }

        /* Modal */
        .modal-backdrop {
          position: fixed; inset: 0; background: rgba(28,27,25,0.55); display: flex;
          align-items: center; justify-content: center; padding: 20px; z-index: 50;
        }
        .modal {
          background: var(--paper); border: 2.5px solid var(--ink); border-radius: 8px; max-width: 420px;
          width: 100%; padding: 28px; box-shadow: 8px 8px 0 var(--ink); position: relative;
        }
        .modal-close {
          position: absolute; top: 14px; right: 14px; background: none; border: none; cursor: pointer; color: var(--ink);
        }
        .modal h3 { font-family: 'Bebas Neue', sans-serif; font-size: 28px; margin: 0 0 8px; }
        .modal p { font-size: 13.5px; color: var(--ink-soft); margin: 0 0 18px; }

        @media (max-width: 560px) {
          .plans { grid-template-columns: 1fr; }
          .tag-head { flex-direction: column; }
          .tag-retail { text-align: left; }
          .style-grid { grid-template-columns: 1fr; }
        }
      `}</style>

      {/* Header */}
      <div className="header">
        <div className="logo">
          <div className="logo-mark display">SC</div>
          <div className="logo-text">SOLECHECK</div>
        </div>
        <div className="header-right">
          {!isPro ? (
            <div className="scan-counter">{Math.max(scansLeft, 0)}/{FREE_SCAN_LIMIT} FREE SCANS</div>
          ) : (
            <div className="scan-counter" style={{ borderStyle: "solid", borderColor: "var(--tag-gold)" }}>
              ★ PRO — UNLIMITED
            </div>
          )}
          {!isPro && (
            <button className="btn-pro" onClick={() => setShowUpgrade(true)}>
              <Sparkles size={14} /> Go Pro
            </button>
          )}
        </div>
      </div>

      <div className="wrap">
        {/* Hero */}
        <div className="hero">
          <div className="hero-eyebrow mono">SCAN · SCORE · DECIDE</div>
          <h1>KEEP IT.<br />OR FLIP IT.</h1>
          <p>Snap a photo of any sneaker. Get an instant Flip Score and Wear Score, backed by real marketplace comparisons.</p>
        </div>

        {/* Scan box */}
        <div className="box">
          {!image ? (
            cameraActive ? (
              <>
                <div className="camera-view">
                  <video ref={videoRef} playsInline muted className="camera-feed" />
                  <button className="shutter-btn" onClick={capturePhoto} aria-label="Take photo">
                    <span className="shutter-ring" />
                  </button>
                  <button className="camera-cancel" onClick={stopCamera}><X size={16} /></button>
                </div>
                <div className="box-tag mono">
                  <span>NO. 001 — CAMERA LIVE</span>
                  <span>TAP TO CAPTURE</span>
                </div>
              </>
            ) : (
              <>
                <div className="box-lid" onClick={startCamera}>
                  <div className="box-icon"><Camera size={26} /></div>
                  <h3>TAKE A PHOTO OF YOUR SNEAKER</h3>
                  <p>opens your camera</p>
                  {cameraError && <p className="camera-error-text">{cameraError}</p>}
                </div>
                <div className="box-tag mono">
                  <span>NO. 001 — SCAN QUEUE</span>
                  <span
                    className="fallback-link"
                    onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }}
                  >
                    or choose a photo instead
                  </span>
                  <input
                    ref={inputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    style={{ display: "none" }}
                    onChange={(e) => handleFile(e.target.files?.[0])}
                  />
                </div>
              </>
            )
          ) : (
            <div className="preview-wrap">
              <img src={image} alt="Uploaded sneaker" className="preview-img" />
              <div className="preview-actions">
                <button className="btn-primary" onClick={runScan} disabled={scanning}>
                  {scanning ? (<><RefreshCw size={16} className="spin" /> Reading the shoe…</>) : (<><Upload size={16} /> Analyze Sneaker</>)}
                </button>
                <button className="btn-ghost" onClick={reset}><X size={16} /> Clear</button>
              </div>
            </div>
          )}
        </div>

        <canvas ref={canvasRef} style={{ display: "none" }} />

        {error && (
          <div className="error-box"><AlertCircle size={16} /> {error}</div>
        )}

        {outOfScans && !result && (
          <div className="scan-limit-note">
            You've used all {FREE_SCAN_LIMIT} free scans. <strong style={{ cursor: "pointer", textDecoration: "underline" }} onClick={() => setShowUpgrade(true)}>Go Pro</strong> for unlimited scans.
          </div>
        )}

        {/* Result */}
        {result && (
          <div className="result">
            <div className="hangtag">
              <Punch />
              <div className="tag-head">
                <div className="tag-head-left">
                  <div className="confidence-chip mono">{result.confidence} confidence</div>
                  <div className="tag-brand mono">{result.brand}</div>
                  <div className="tag-model display">{result.model}</div>
                  <div className="tag-colorway">{result.colorway}</div>
                </div>
                <div className="tag-retail">
                  <div className="tag-retail-label mono">Est. Retail</div>
                  <div className="tag-retail-value">{result.estimated_retail}</div>
                  <div className="tag-retail-label mono" style={{ marginTop: 6 }}>{result.condition_label}</div>
                </div>
              </div>

              <div className="gauges-row">
                <ScoreGauge value={result.flip_score} label="Flip Score" color="var(--flip-green)" />
                <ScoreGauge value={result.wear_score} label="Wear Score" color="var(--wear-rust)" />
              </div>

              <div className="verdict">
                <div className="verdict-badge" style={{
                  color: result.recommendation === "Sell" ? "var(--flip-green)" : result.recommendation === "Wear" ? "var(--wear-rust)" : "var(--tag-gold)",
                  borderColor: result.recommendation === "Sell" ? "var(--flip-green)" : result.recommendation === "Wear" ? "var(--wear-rust)" : "var(--tag-gold)",
                }}>
                  {result.recommendation === "Sell" ? "FLIP IT" : result.recommendation === "Wear" ? "WEAR IT" : "YOUR CALL"}
                </div>
                <div className="verdict-note">{result.recommendation_note}</div>
              </div>

              <div className="section-title"><Tag size={13} /> Marketplace comparison</div>
              {isPro ? (
                <div className="price-list">
                  {result.marketplace_prices.map((m) => (
                    <a className="price-row" key={m.platform} href={m.url} target="_blank" rel="noreferrer">
                      <div className="price-plat">
                        <div className="plat-icon">{MARKET_ICONS[m.platform] || m.platform.slice(0, 2).toUpperCase()}</div>
                        {m.platform}
                      </div>
                      <div className="price-val">{m.price} <ExternalLink size={12} style={{ marginLeft: 4, verticalAlign: -1 }} /></div>
                    </a>
                  ))}
                </div>
              ) : (
                <LockedPanel label="Unlock full marketplace pricing" onUnlock={() => setShowUpgrade(true)}>
                  <div className="price-list">
                    {result.marketplace_prices.slice(0, 1).map((m) => (
                      <div className="price-row" key={m.platform}>
                        <div className="price-plat">
                          <div className="plat-icon">{MARKET_ICONS[m.platform] || m.platform.slice(0, 2).toUpperCase()}</div>
                          {m.platform}
                        </div>
                        <div className="price-val">{m.price}</div>
                      </div>
                    ))}
                    {result.marketplace_prices.slice(1).map((m) => (
                      <div className="price-row" key={m.platform}>
                        <div className="price-plat">
                          <div className="plat-icon">••</div>
                          ••••••
                        </div>
                        <div className="price-val">$•••</div>
                      </div>
                    ))}
                  </div>
                </LockedPanel>
              )}

              <div className="section-title"><Shirt size={13} /> Style it</div>
              {isPro ? (
                <div className="style-grid">
                  {result.styling_suggestions.map((s, i) => (
                    <div className="style-card" key={i}><Sparkles size={14} style={{ flexShrink: 0, marginTop: 2, color: "var(--tag-gold)" }} />{s}</div>
                  ))}
                </div>
              ) : (
                <LockedPanel label="Unlock styling suggestions" onUnlock={() => setShowUpgrade(true)}>
                  <div className="style-grid">
                    {result.styling_suggestions.map((s, i) => (
                      <div className="style-card" key={i}><Sparkles size={14} style={{ flexShrink: 0, marginTop: 2 }} />{s}</div>
                    ))}
                  </div>
                </LockedPanel>
              )}

              {isPro && (
                <div className="market-note"><strong>Market note:</strong> {result.market_note}</div>
              )}

              <div className="tag-footer">
                <button className="btn-share"><Share2 size={14} /> Share score</button>
                <button className="btn-rescan" onClick={reset}>Scan another <ChevronRight size={13} /></button>
              </div>
            </div>
          </div>
        )}

        {/* Where to sell */}
        <div className="sell-section">
          <div className="sell-header">
            <h2>{result ? `Sell your ${result.model}` : "Where to sell it"}</h2>
            <button className="locate-btn" onClick={locateShops} disabled={locating}>
              <MapPin size={13} /> {locating ? "Locating…" : "Find shops near me"}
            </button>
          </div>
          <div className="sell-grid">
            {(result
              ? result.marketplace_prices
              : [
                  { platform: "StockX", price: null, url: "https://stockx.com" },
                  { platform: "GOAT", price: null, url: "https://goat.com" },
                  { platform: "Flight Club", price: null, url: "https://flightclub.com" },
                  { platform: "eBay", price: null, url: "https://ebay.com" },
                ]
            ).map((s) => (
              <div className="sell-card" key={s.platform}>
                <div className="sell-card-icon">{MARKET_ICONS[s.platform] || s.platform.slice(0, 2).toUpperCase()}</div>
                <div className="sell-card-name">{s.platform}</div>
                <div className="sell-card-desc">
                  {result ? `${result.model} — ${s.price}` : "Scan a sneaker to see live listings for it here."}
                </div>
                <a className="sell-card-link" href={s.url} target="_blank" rel="noreferrer">Visit <ExternalLink size={11} /></a>
              </div>
            ))}
          </div>

          {shopError && <div className="error-box" style={{ maxWidth: "100%", margin: "14px 0 0" }}><AlertCircle size={16} /> {shopError}</div>}

          {nearbyShops && (
            <div className="locate-panel">
              {nearbyShops.length === 0 ? (
                <>Couldn't find specific shops near {placeLabel}. Try a marketplace above instead.</>
              ) : (
                <>
                  <div style={{ fontWeight: 700, marginBottom: 10, color: "var(--ink)" }}>Near {placeLabel}</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {nearbyShops.map((shop, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                        <div>
                          <div style={{ fontWeight: 700, color: "var(--ink)" }}>{shop.name}</div>
                          <div style={{ fontSize: 12.5 }}>{shop.area} — {shop.note}</div>
                        </div>
                        {shop.url && (
                          <a href={shop.url} target="_blank" rel="noreferrer" style={{ color: "var(--wear-rust)", fontSize: 12, whiteSpace: "nowrap" }}>
                            Visit
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Pricing */}
        <div className="pricing-section">
          <h2>PICK YOUR PLAN</h2>
          <div className="pricing-sub">Scan for free. Go Pro when you're flipping seriously.</div>
          <div className="plans">
            <div className="plan-card">
              <div className="plan-name">Free</div>
              <div className="plan-price">$0</div>
              <div className="plan-feat"><Check size={15} /> 5 sneaker scans</div>
              <div className="plan-feat"><Check size={15} /> Flip Score &amp; Wear Score</div>
              <div className="plan-feat"><Check size={15} /> Basic identification</div>
              <div className="plan-feat" style={{ opacity: 0.5 }}><Lock size={15} /> Full marketplace pricing</div>
              <div className="plan-feat" style={{ opacity: 0.5 }}><Lock size={15} /> Styling suggestions</div>
              <button className="plan-btn dark" disabled style={{ opacity: 0.6, cursor: "default" }}>Current plan</button>
            </div>
            <div className="plan-card pro">
              <div className="plan-name">Pro</div>
              <div className="plan-price">$7<span>/month</span></div>
              <div className="plan-feat"><Check size={15} /> Unlimited scans</div>
              <div className="plan-feat"><Check size={15} /> Full marketplace price comparison</div>
              <div className="plan-feat"><Check size={15} /> Styling suggestions</div>
              <div className="plan-feat"><Check size={15} /> Deeper value &amp; market trend notes</div>
              <button className="plan-btn light" onClick={() => (isPro ? setIsPro(false) : setShowUpgrade(true))}>
                {isPro ? "Cancel Pro (demo)" : "Upgrade to Pro"}
              </button>
            </div>
          </div>
        </div>

        <div className="footer-note">
          SOLECHECK — SCORES ARE AI-GENERATED ESTIMATES, NOT LIVE MARKETPLACE DATA. THIS IS A PROTOTYPE.
        </div>
      </div>

      {showUpgrade && (
        <div className="modal-backdrop" onClick={() => setShowUpgrade(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowUpgrade(false)}><X size={18} /></button>
            <h3>GO PRO</h3>
            <p>Unlimited scans, full marketplace pricing, styling suggestions, and deeper market notes for $7/month. This is a prototype — clicking below just flips a demo switch, no real payment.</p>
            <button className="btn-primary" style={{ width: "100%" }} onClick={() => { setIsPro(true); setShowUpgrade(false); }}>
              <Sparkles size={16} /> Subscribe (demo)
            </button>
          </div>
        </div>
      )}

      <style>{`
        .spin { animation: spin 1s linear infinite; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
