import React, { useEffect, useRef, useState } from "react";

/**
 * FocusOS — preview + restored WebGazer overlay + working progress bar
 *
 * - Preview box stays in header (clean).
 * - When WebGazer loads, we enable its prediction points and move the main canvas into the preview box.
 * - Hide tiny stray elements (red dot).
 * - Fallback: if overlay not found, we optionally draw a custom overlay (kept but off by default).
 * - Progress bar tied to `displayScore` and updated when score changes.
 *
 * Replace src/FocusOS_Prototype.jsx with this file.
 */

export default function FocusOSPrototype() {
  // config
  const [sessionLength, setSessionLength] = useState(120);
  const [running, setRunning] = useState(false);
  const [remaining, setRemaining] = useState(sessionLength);

  // scoring
  const [displayScore, setDisplayScore] = useState(0);
  const targetScoreRef = useRef(0);
  const lastDisplayedRef = useRef(0);
  const animFrameRef = useRef(null);
  const [scorePulse, setScorePulse] = useState(false);

  // breakdown
  const [components, setComponents] = useState({ G: 0, V: 0, A: 0, S: 0, St: 0 });

  // events & sessions
  const [events, setEvents] = useState([]);
  const [sessions, setSessions] = useState(() => {
    try {
      const raw = localStorage.getItem("focusos_sessions");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // preview & camera
  const videoRef = useRef(null);
  const previewBoxRef = useRef(null);
  const cameraStreamRef = useRef(null);
  const cameraActiveRef = useRef(false);
  const [previewActive, setPreviewActive] = useState(false);
  const [cameraError, setCameraError] = useState(null);

  // overlay fallback (optional)
  const overlayRef = useRef(null);
  const overlayAnimRef = useRef(null);

  // internal refs
  const timerRef = useRef(null);
  const lastActivityRef = useRef(Date.now());
  const awayStartRef = useRef(null);
  const awayAccumRef = useRef(0);
  const gazePresentRef = useRef(false);
  const sessionStartRef = useRef(null);
  const webgazerLoadedRef = useRef(false);

  // convenience push event
  function pushEvent(ev) {
    setEvents((prev) => [...prev, ev]);
  }

  // ---------- WebGazer loading & overlay management ----------
  function tryEnablePredictionPoints(enable = true) {
    try {
      if (window.webgazer && typeof window.webgazer.showPredictionPoints === "function") {
        window.webgazer.showPredictionPoints(enable);
      }
    } catch (e) {}
  }

  // Move the main webgazer canvas into our preview box and style it.
  // Hide tiny elements (red dot). Keep defensive fallbacks.
  function moveWebgazerElementsIntoPreview() {
    const wrap = previewBoxRef.current;
    if (!wrap) return;
    try {
      wrap.style.position = "relative";
      wrap.style.overflow = "hidden";
      wrap.style.boxSizing = "border-box";
    } catch (e) {}

    // Hide tiny stray elements (likely the single red dot)
    Array.from(document.querySelectorAll("div,span,canvas,video")).forEach((el) => {
      try {
        if (el === videoRef.current) return;
        const r = el.getBoundingClientRect();
        if (r.width <= 14 && r.height <= 14) {
          el.style.display = "none";
        }
      } catch (e) {}
    });

    // Find candidate canvases/videos likely from webgazer
    const candidates = Array.from(document.querySelectorAll("canvas, video")).filter((el) => {
      try {
        const id = (el.id || "").toLowerCase();
        const cls = (el.className || "").toString().toLowerCase();
        return id.includes("webgazer") || cls.includes("webgazer") || el.tagName.toLowerCase() === "canvas";
      } catch (e) {
        return false;
      }
    });

    // pick largest canvas as overlay
    const canvases = candidates.filter((c) => c.tagName && c.tagName.toLowerCase() === "canvas");
    let mainCanvas = null;
    if (canvases.length > 0) {
      canvases.sort((a, b) => (b.width || b.clientWidth) * (b.height || b.clientHeight) - (a.width || a.clientWidth) * (a.height || a.clientHeight));
      mainCanvas = canvases[0];
    }

    // Clean previously injected nodes (avoid duplicates) but keep our videoRef if present
    Array.from(wrap.children).forEach((child) => {
      if (child !== videoRef.current) child.remove();
    });

    // Ensure our video is inside wrapper and styled
    try {
      if (videoRef.current && videoRef.current.parentElement !== wrap) wrap.appendChild(videoRef.current);
      if (videoRef.current) {
        Object.assign(videoRef.current.style, {
          position: "absolute",
          left: 0,
          top: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          zIndex: 5,
        });
      }
    } catch (e) {}

    // Move main canvas into wrapper and style it
    if (mainCanvas) {
      try {
        Object.assign(mainCanvas.style, {
          position: "absolute",
          left: "0px",
          top: "0px",
          width: "100%",
          height: "100%",
          pointerEvents: "none",
          zIndex: 20,
          opacity: "0.94",
        });
        if (mainCanvas.parentElement !== wrap) wrap.appendChild(mainCanvas);
      } catch (e) {
        // fallback: clone
        try {
          const clone = mainCanvas.cloneNode(true);
          Object.assign(clone.style, {
            position: "absolute",
            left: "0px",
            top: "0px",
            width: "100%",
            height: "100%",
            pointerEvents: "none",
            zIndex: 20,
            opacity: "0.94",
          });
          wrap.appendChild(clone);
          mainCanvas.style.display = "none";
        } catch (e2) {}
      }
    } else {
      // no webgazer canvas found — use custom overlay canvas as fallback
      startOverlayLoop();
    }

    // final wrapper visual style
    try {
      wrap.style.border = "2px solid rgba(16,185,129,0.95)";
      wrap.style.borderRadius = "6px";
      wrap.style.width = "96px";
      wrap.style.height = "72px";
      wrap.style.background = "#000";
      wrap.style.marginRight = "8px";
    } catch (e) {}
  }

  function loadWebgazerScript() {
    if (webgazerLoadedRef.current) return;
    const script = document.createElement("script");
    script.src = "https://webgazer.cs.brown.edu/webgazer.js";
    script.async = true;
    script.onload = () => {
      try {
        if (!window.webgazer) {
          pushEvent({ ts: new Date().toISOString(), type: "webgazer_not_found" });
          return;
        }

        // disable its default video/prediction UI — we'll enable prediction points explicitly later
        try { if (window.webgazer.showVideo) window.webgazer.showVideo(false); } catch (e) {}
        try { if (window.webgazer.showPredictionPoints) window.webgazer.showPredictionPoints(false); } catch (e) {}

        // set listener to populate buffer
        window.webgazer.setGazeListener((data, ts) => {
          if (data && data.x != null && data.y != null) {
            window.__gazeBuffer = window.__gazeBuffer || [];
            window.__gazeBuffer.push({ x: data.x, y: data.y, t: ts || Date.now() });
            if (window.__gazeBuffer.length > 120) window.__gazeBuffer.shift();
            gazePresentRef.current = true;
          } else {
            gazePresentRef.current = false;
          }
        }).begin();

        webgazerLoadedRef.current = true;
        pushEvent({ ts: new Date().toISOString(), type: "webgazer_loaded" });

        // Give it a short moment to inject canvases then move them into preview & enable points
        setTimeout(() => {
          tryEnablePredictionPoints(true);
          moveWebgazerElementsIntoPreview();
        }, 300);
      } catch (e) {
        console.warn("webgazer init err", e);
        pushEvent({ ts: new Date().toISOString(), type: "webgazer_init_failed", meta: { message: e?.message } });
      }
    };
    script.onerror = () => {
      console.warn("webgazer load failed");
      pushEvent({ ts: new Date().toISOString(), type: "webgazer_load_failed" });
    };
    document.body.appendChild(script);
  }

  // ---------- camera preview ----------
  async function startCameraPreview() {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError("Camera not supported in this browser/context.");
      pushEvent({ ts: new Date().toISOString(), type: "camera_not_supported" });
      return;
    }

    if (cameraActiveRef.current) {
      setPreviewActive(true);
      try { if (videoRef.current && videoRef.current.paused) await videoRef.current.play(); } catch (e) {}
      // if webgazer loaded, ensure overlay inside preview
      if (webgazerLoadedRef.current) {
        tryEnablePredictionPoints(true);
        moveWebgazerElementsIntoPreview();
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      cameraStreamRef.current = stream;
      cameraActiveRef.current = true;
      setPreviewActive(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.playsInline = true;
        videoRef.current.muted = true;
        await videoRef.current.play().catch(() => {});
      }

      pushEvent({ ts: new Date().toISOString(), type: "camera_stream_started" });

      // load webgazer (it will reuse frames)
      if (!webgazerLoadedRef.current) loadWebgazerScript();
      else {
        tryEnablePredictionPoints(true);
        moveWebgazerElementsIntoPreview();
      }

      // update a score immediately (so progress bar is not still 0)
      computeAndSetScore();
    } catch (err) {
      console.warn("camera access error", err);
      const msg = err?.name === "NotAllowedError" ? "Camera permission denied. Allow camera access." : "Unable to access camera.";
      setCameraError(msg);
      pushEvent({ ts: new Date().toISOString(), type: "camera_access_failed", meta: { message: err?.message } });
      setPreviewActive(false);
      cameraActiveRef.current = false;
      cameraStreamRef.current = null;
    }
  }

  function stopCameraPreview() {
    setPreviewActive(false);
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    cameraActiveRef.current = false;
    pushEvent({ ts: new Date().toISOString(), type: "camera_stream_stopped" });
  }

  // ---------- overlay fallback (draw from window.__gazeBuffer) ----------
  function startOverlayLoop() {
    stopOverlayLoop();
    const canvas = overlayRef.current;
    const wrap = previewBoxRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    function resize() {
      const rect = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener("resize", resize);
    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const buf = (window.__gazeBuffer || []).slice(-40);
      if (buf.length > 0) {
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = "rgba(34,197,94,0.95)";
        ctx.fillStyle = "rgba(34,197,94,0.95)";
        ctx.beginPath();
        const rect = wrap.getBoundingClientRect();
        for (let i = 0; i < buf.length; i++) {
          const p = buf[i];
          const x = (p.x - rect.left) / rect.width * canvas.width / (window.devicePixelRatio || 1);
          const y = (p.y - rect.top) / rect.height * canvas.height / (window.devicePixelRatio || 1);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        for (let i = 0; i < buf.length; i++) {
          const t = i / buf.length;
          const p = buf[i];
          const x = (p.x - rect.left) / rect.width * canvas.width / (window.devicePixelRatio || 1);
          const y = (p.y - rect.top) / rect.height * canvas.height / (window.devicePixelRatio || 1);
          ctx.beginPath();
          ctx.globalAlpha = 0.4 + 0.6 * t;
          ctx.arc(x, y, 1.2 + 3 * t, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      overlayAnimRef.current = requestAnimationFrame(draw);
    }
    overlayAnimRef.current = requestAnimationFrame(draw);
    overlayRef.current.__resizeHandler = resize;
  }
  function stopOverlayLoop() {
    if (overlayAnimRef.current) cancelAnimationFrame(overlayAnimRef.current);
    overlayAnimRef.current = null;
    if (overlayRef.current && overlayRef.current.__resizeHandler) {
      window.removeEventListener("resize", overlayRef.current.__resizeHandler);
      overlayRef.current.__resizeHandler = null;
    }
    if (overlayRef.current) {
      const ctx = overlayRef.current.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
    }
  }

  // ---------- compute gaze confidence ----------
  function computeGazeConfidence() {
    const buf = (window.__gazeBuffer || []).slice();
    if (buf.length < 3) return 0;
    const cx = buf.reduce((s, p) => s + p.x, 0) / buf.length;
    const cy = buf.reduce((s, p) => s + p.y, 0) / buf.length;
    const dists = buf.map((p) => Math.hypot(p.x - cx, p.y - cy));
    const mean = dists.reduce((s, v) => s + v, 0) / dists.length;
    const diag = Math.hypot(window.innerWidth || 1, window.innerHeight || 1);
    const norm = Math.min(1, mean / (diag * 0.12));
    const conf = 1 - norm;
    return Number(Math.max(0, Math.min(1, conf)).toFixed(2));
  }

  // ---------- compute score ----------
  function computeAndSetScore() {
    const now = Date.now();
    const sessionTime = Math.max(1, Math.floor((now - (sessionStartRef.current || now)) / 1000));
    const timeAwaySec =
      Math.floor(awayAccumRef.current / 1000) +
      (awayStartRef.current ? Math.floor((now - awayStartRef.current) / 1000) : 0);
    const S = Math.min(1, timeAwaySec / Math.max(1, sessionTime));
    const gazeConf = computeGazeConfidence();
    const G = webgazerLoadedRef.current ? gazeConf : gazePresentRef.current ? 0.6 : 0;
    const V = document.visibilityState === "visible" ? 1 : 0;
    const inactiveMs = now - lastActivityRef.current;
    const A = Math.min(1, Math.max(0, 1 - inactiveMs / 60000));
    const St = 1;
    const wG = 0.4, wV = 0.25, wA = 0.15, wAway = 0.15, wSt = 0.05;
    const rawFraction = wG * G + wV * V + wA * A + wAway * (1 - S) + wSt * St;
    const rawScore = Math.round(100 * rawFraction);
    targetScoreRef.current = rawScore;
    setComponents({ G, V, A: Number(A.toFixed(2)), S: Number(S.toFixed(2)), St });
  }

  // ---------- smoothing animation (rAF) ----------
  useEffect(() => {
    function animate() {
      const target = targetScoreRef.current || 0;
      const current = lastDisplayedRef.current || 0;
      const ease = 0.18;
      const next = Math.round(current * (1 - ease) + target * ease);
      const close = Math.abs(next - target) <= 1;
      const final = close ? target : next;
      if (final !== current) {
        lastDisplayedRef.current = final;
        setDisplayScore(final);
        if (final > current + 3) {
          setScorePulse(true);
          clearTimeout(window.__scorePulseTimeout);
          window.__scorePulseTimeout = setTimeout(() => setScorePulse(false), 420);
        }
      }
      animFrameRef.current = requestAnimationFrame(animate);
    }
    animFrameRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, []);

  // ---------- activity & visibility ----------
  useEffect(() => {
    function onVis() {
      const now = Date.now();
      if (document.visibilityState !== "visible") {
        awayStartRef.current = now;
        pushEvent({ ts: new Date().toISOString(), type: "visibility_hidden" });
      } else {
        if (awayStartRef.current) {
          awayAccumRef.current += now - awayStartRef.current;
          awayStartRef.current = null;
        }
        pushEvent({ ts: new Date().toISOString(), type: "visibility_visible" });
      }
    }
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    function markActivity() {
      lastActivityRef.current = Date.now();
      if (window.__wasIdle) {
        pushEvent({ ts: new Date().toISOString(), type: "activity" });
        window.__wasIdle = false;
      }
    }
    function idleWatcher() {
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs > 15000 && !window.__wasIdle) {
        window.__wasIdle = true;
        pushEvent({ ts: new Date().toISOString(), type: "user_idle" });
      }
      if (typeof requestIdleCallback === "function") requestIdleCallback(idleWatcher);
      else setTimeout(idleWatcher, 2000);
    }
    window.addEventListener("mousemove", markActivity);
    window.addEventListener("keydown", markActivity);
    window.addEventListener("touchstart", markActivity);
    if (typeof requestIdleCallback === "function") requestIdleCallback(idleWatcher);
    else setTimeout(idleWatcher, 2000);

    return () => {
      window.removeEventListener("mousemove", markActivity);
      window.removeEventListener("keydown", markActivity);
      window.removeEventListener("touchstart", markActivity);
    };
  }, []);

  // ---------- timer/session loop ----------
  useEffect(() => {
    if (!running) return;
    if (!sessionStartRef.current) sessionStartRef.current = Date.now();

    // ensure immediate score update
    computeAndSetScore();

    timerRef.current = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          endSession();
          return 0;
        }
        return prev - 1;
      });
      computeAndSetScore();
    }, 1000);

    return () => clearInterval(timerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  useEffect(() => {
    if (!running) setRemaining(sessionLength);
  }, [sessionLength, running]);

  // ---------- controls ----------
  async function startButtonClicked() {
    if (!cameraActiveRef.current) {
      await startCameraPreview();
      return;
    }
    beginSession();
  }

  function beginSession() {
    setEvents([]);
    awayAccumRef.current = 0;
    gazePresentRef.current = false;
    sessionStartRef.current = Date.now();
    setRunning(true);
    setRemaining(sessionLength);
    pushEvent({ ts: new Date().toISOString(), type: "session_start", length: sessionLength });

    targetScoreRef.current = 0;
    lastDisplayedRef.current = 0;
    setDisplayScore(0);

    // immediate score and progress bar warm-up
    computeAndSetScore();
  }

  function pauseSession() {
    setRunning(false);
    pushEvent({ ts: new Date().toISOString(), type: "session_paused" });
  }

  function resumeSession() {
    setRunning(true);
    pushEvent({ ts: new Date().toISOString(), type: "session_resumed" });
  }

  async function endSession() {
    setRunning(false);

    const now = Date.now();
    const sessionTime = Math.max(1, Math.floor((now - (sessionStartRef.current || now)) / 1000));
    const timeAwaySec =
      Math.floor(awayAccumRef.current / 1000) +
      (awayStartRef.current ? Math.floor((now - awayStartRef.current) / 1000) : 0);
    const S = Math.min(1, timeAwaySec / Math.max(1, sessionTime));
    const gazeConf = computeGazeConfidence();
    const G = webgazerLoadedRef.current ? gazeConf : gazePresentRef.current ? 0.6 : 0;
    const V = document.visibilityState === "visible" ? 1 : 0;
    const inactiveMs = now - lastActivityRef.current;
    const A = Math.min(1, Math.max(0, 1 - inactiveMs / 60000));
    const St = 1;
    const wG = 0.4, wV = 0.25, wA = 0.15, wAway = 0.15, wSt = 0.05;
    const finalRawFraction = wG * G + wV * V + wA * A + wAway * (1 - S) + wSt * St;
    const finalRawScore = Math.round(100 * finalRawFraction);

    // update UI immediately to final score
    targetScoreRef.current = finalRawScore;
    lastDisplayedRef.current = finalRawScore;
    setDisplayScore(finalRawScore);

    const endTs = Date.now();
    const startTs = sessionStartRef.current || endTs;
    const durationSec = Math.floor((endTs - startTs) / 1000);

    const record = {
      session_id: `s_${Date.now()}`,
      start_ts: new Date(startTs).toISOString(),
      end_ts: new Date(endTs).toISOString(),
      duration_sec: durationSec,
      camera_used: !!cameraActiveRef.current,
      final_score: finalRawScore,
      components: { G, V, A: Number(A.toFixed(2)), S: Number(S.toFixed(2)), St },
      events,
    };

    // local save (unchanged)
    const next = [record, ...sessions].slice(0, 200);
    setSessions(next);
    try { localStorage.setItem("focusos_sessions", JSON.stringify(next)); } catch (e) { /* ignore */ }

    // push local event
    pushEvent({ ts: new Date().toISOString(), type: "session_end", final_score: finalRawScore });

    // Fire-and-forget remote save: dynamic import to avoid circular imports
    import("./api")
      .then(({ postSession }) => {
        // small timeout to allow UI to settle (optional)
        return postSession(record)
          .then((res) => {
            pushEvent({ ts: new Date().toISOString(), type: "session_saved_remote", session_id: res.session_id });
          })
          .catch((err) => {
            console.warn("remote save failed", err);
            pushEvent({ ts: new Date().toISOString(), type: "session_save_failed_remote", error: String(err) });
          });
      })
      .catch((impErr) => {
        console.warn("failed to import api client", impErr);
        pushEvent({ ts: new Date().toISOString(), type: "session_save_failed_remote", error: String(impErr) });
      });

    // reset transient session state (keep preview active)
    sessionStartRef.current = null;
    awayAccumRef.current = 0;
    gazePresentRef.current = false;
    setComponents({ G: 0, V: 1, A: 1, S: 0, St: 1 });
    setRemaining(sessionLength);
  }

  function clearHistory() {
    setSessions([]);
    localStorage.removeItem("focusos_sessions");
  }

  // ---------- cleanup ----------
  useEffect(() => {
    return () => {
      try { if (cameraStreamRef.current) cameraStreamRef.current.getTracks().forEach((t) => t.stop()); } catch {}
      try { if (window.webgazer && webgazerLoadedRef.current) window.webgazer.end(); } catch {}
      stopOverlayLoop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- helpers ----------
  const timeDisplay = () => {
    const mins = Math.floor(remaining / 60);
    const secs = remaining % 60;
    return `${mins}:${String(secs).padStart(2,"0")}`;
  };

  // ---------- JSX ----------
  return (
    <div style={{ fontFamily: 'Inter, system-ui, -apple-system, Roboto, "Helvetica Neue", Arial', minHeight: "100vh", background: "#f3f4f6", padding: 20 }}>
      <div style={{ maxWidth: 980, margin: "0 auto" }}>
        <div style={{ background: "#fff", borderRadius: 12, padding: 18, boxShadow: "0 8px 30px rgba(2,6,23,0.06)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {/* Preview box placed here — fixed size + green border */}
            <div
              ref={previewBoxRef}
              aria-hidden
              style={{
                width: 96,
                height: 72,
                borderRadius: 8,
                overflow: "hidden",
                background: "#000",
                border: previewActive ? "2px solid rgba(16,185,129,0.95)" : "1px dashed rgba(156,163,175,0.4)",
                boxSizing: "border-box",
                flex: "0 0 96px",
              }}
            >
              <video
                ref={videoRef}
                style={{ width: "100%", height: "100%", objectFit: "cover", display: previewActive ? "block" : "none", position: "absolute", left: 0, top: 0, zIndex: 5 }}
                playsInline
                muted
                autoPlay
              />
              {/* overlay fallback canvas (only used if webgazer canvas isn't available) */}
              <canvas ref={overlayRef} style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", zIndex: 10, pointerEvents: "none" }} />
            </div>

            <div style={{ flex: 1 }}>
              <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>FocusOS — Micro-Focus Prototype</h1>
              <p style={{ color: "#4b5563", marginTop: 6 }}>Start will request camera permission and show a preview before beginning the session.</p>
            </div>

            <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <label style={{ fontSize: 14 }}>Session:</label>
                <button onClick={() => setSessionLength(120)} style={{ padding: "6px 10px", borderRadius: 8, background: sessionLength === 120 ? "#4f46e5" : "#eef2ff", color: sessionLength === 120 ? "#fff" : "#111827", border: "none" }}>2m</button>
                <button onClick={() => setSessionLength(300)} style={{ padding: "6px 10px", borderRadius: 8, background: sessionLength === 300 ? "#4f46e5" : "#eef2ff", color: sessionLength === 300 ? "#fff" : "#111827", border: "none" }}>5m</button>
                <button onClick={() => setSessionLength(600)} style={{ padding: "6px 10px", borderRadius: 8, background: sessionLength === 600 ? "#4f46e5" : "#eef2ff", color: sessionLength === 600 ? "#fff" : "#111827", border: "none" }}>10m</button>
              </div>

              {!running ? (
                <button onClick={startButtonClicked} style={{ padding: "8px 14px", borderRadius: 8, background: "#10b981", color: "#fff", border: "none" }}>
                  {previewActive ? "Begin Session" : "Start"}
                </button>
              ) : (
                <>
                  <button onClick={pauseSession} style={{ padding: "8px 14px", borderRadius: 8, background: "#f59e0b", color: "#fff", border: "none" }}>Pause</button>
                  <button onClick={endSession} style={{ padding: "8px 14px", borderRadius: 8, background: "#ef4444", color: "#fff", border: "none" }}>End</button>
                </>
              )}
            </div>
          </div>

          {/* content */}
          <div style={{ display: "flex", gap: 16, marginTop: 18, flexWrap: "wrap" }}>
            <div style={{ flex: 1, background: "#f8fafc", padding: 16, borderRadius: 8 }}>
              <div style={{ fontFamily: "monospace", fontSize: 48, textAlign: "center" }}>{timeDisplay()}</div>
              <div style={{ textAlign: "center", color: running ? "#065f46" : "#374151", marginTop: 6 }}>{running ? "Session running" : "Ready"}</div>

              <div style={{ marginTop: 18, textAlign: "center" }}>
                <div style={{ fontSize: 13, color: "#374151" }}>Live Focus Score</div>
                <div style={{ fontSize: 34, fontWeight: 700, marginTop: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                  <div style={{ fontSize: 34, fontWeight: 700, textShadow: displayScore >= 85 ? "0 6px 22px rgba(34,197,94,0.18)" : "none", transition: "text-shadow 300ms ease" }}>{displayScore}</div>
                  <div style={{ width: 16, height: 16, borderRadius: 999, background: displayScore > 80 ? "#16a34a" : displayScore > 60 ? "#f59e0b" : "#ef4444", transform: scorePulse ? "scale(1.45)" : "scale(1)", transition: "transform 320ms cubic-bezier(.2,.9,.2,1)" }} />
                </div>

                {/* PROGRESS BAR — now tied to displayScore */}
                <div style={{ marginTop: 12 }}>
                  <div style={{ width: "100%", background: "#e6eef6", height: 12, borderRadius: 10, position: "relative", overflow: "hidden" }}>
                    <div
                      key={displayScore} /* key helps restart CSS transition reliably when score jumps */
                      style={{
                        width: `${displayScore}%`,
                        height: "100%",
                        position: "absolute",
                        left: 0,
                        top: 0,
                        borderRadius: 10,
                        transition: "width 380ms linear, box-shadow 300ms ease",
                        boxShadow: displayScore >= 85 ? "0 10px 30px rgba(34,197,94,0.18)" : "none",
                        background: displayScore > 80 ? "#10b981" : displayScore > 60 ? "#f59e0b" : "#ef4444",
                      }}
                    />
                  </div>
                </div>

                <div style={{ marginTop: 10, fontSize: 12, color: "#6b7280" }}>Smoothed & updated every second</div>

                <div style={{ marginTop: 12, textAlign: "left", fontSize: 13 }}>
                  <div style={{ marginBottom: 6, fontWeight: 600 }}>Breakdown:</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 13 }}>
                    <div>Gaze: <strong>{components.G}</strong></div>
                    <div>Visible: <strong>{components.V}</strong></div>
                    <div>Activity: <strong>{components.A}</strong></div>
                    <div>AwayRatio: <strong>{components.S}</strong></div>
                    <div>Stillness: <strong>{components.St}</strong></div>
                  </div>
                </div>
              </div>
            </div>

            <div style={{ width: 320, background: "#fff", padding: 12, borderRadius: 8, boxShadow: "inset 0 1px 3px rgba(0,0,0,0.03)" }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Session Events</div>
              <div style={{ marginTop: 8, maxHeight: 200, overflow: "auto", fontSize: 13, color: "#374151" }}>
                {events.slice().reverse().map((e, i) => (
                  <div key={i} style={{ padding: "6px 0", borderBottom: "1px solid #f1f5f9" }}>
                    <div style={{ fontSize: 12, color: "#6b7280" }}>{new Date(e.ts).toLocaleTimeString()}</div>
                    <div>{e.type} {e.length ? `(${e.length}s)` : ""} {e.final_score ? `score:${e.final_score}` : ""}</div>
                  </div>
                ))}
                {events.length === 0 && <div style={{ color: "#9ca3af", paddingTop: 8 }}>No events yet</div>}
              </div>

              <div style={{ marginTop: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Recent Sessions</div>
                <div style={{ marginTop: 8, maxHeight: 160, overflow: "auto", fontSize: 13 }}>
                  {sessions.length === 0 ? (
                    <div style={{ color: "#9ca3af" }}>No sessions recorded</div>
                  ) : (
                    sessions.map((s) => (
                      <div key={s.session_id} style={{ padding: "8px 0", borderBottom: "1px solid #f1f5f9", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                          <div style={{ fontWeight: 600 }}>{s.final_score} • {s.duration_sec}s</div>
                          <div style={{ fontSize: 12, color: "#6b7280" }}>{new Date(s.start_ts).toLocaleString()}</div>
                        </div>
                        <div>
                          <button onClick={() => {
                            const filtered = sessions.filter(x => x.session_id !== s.session_id);
                            setSessions(filtered);
                            try { localStorage.setItem("focusos_sessions", JSON.stringify(filtered)); } catch (e) {}
                          }} style={{ fontSize: 12, color: "#ef4444", background: "transparent", border: "none" }}>
                            delete
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div style={{ marginTop: 10, display: "flex", gap: 8 }}>
                  <button onClick={clearHistory} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #e6eef6", background: "transparent" }}>Clear all</button>
                  <button onClick={() => {
                    const blob = new Blob([JSON.stringify(sessions, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url; a.download = 'focusos_sessions.json'; a.click();
                    URL.revokeObjectURL(url);
                  }} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #e6eef6", background: "transparent" }}>
                    Export
                  </button>
                </div>

              </div>
            </div>
          </div>
        </div>

        <div style={{ marginTop: 18, background: "#fff", borderRadius: 12, padding: 14 }}>
          <h2 style={{ fontSize: 16, fontWeight: 600 }}>Notes & next steps</h2>
          <ul style={{ marginTop: 8, color: "#4b5563" }}>
            <li>WebGazer prediction points are re-enabled and moved into the small preview box so the lines/dots appear on your face (improves gaze quality).</li>
            <li>Tiny stray prediction elements are hidden to avoid the red dot outside the preview.</li>
            <li>Fallback overlay canvas draws from <code>window.__gazeBuffer</code> if webgazer's canvas is not found.</li>
            <li>Progress bar uses the smoothed <code>displayScore</code> and animates as the score changes.</li>
          </ul>
        </div>
      </div>
    </div>
  );

  // overlay loop helpers (declared here so they can access refs)
  function startOverlayLoop() {
    stopOverlayLoop();
    const canvas = overlayRef.current;
    const wrap = previewBoxRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    function resize() {
      const rect = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener("resize", resize);
    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const buf = (window.__gazeBuffer || []).slice(-40);
      if (buf.length > 0) {
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = "rgba(34,197,94,0.95)";
        ctx.fillStyle = "rgba(34,197,94,0.95)";
        ctx.beginPath();
        const rect = wrap.getBoundingClientRect();
        for (let i = 0; i < buf.length; i++) {
          const p = buf[i];
          const x = (p.x - rect.left) / rect.width * canvas.width / (window.devicePixelRatio || 1);
          const y = (p.y - rect.top) / rect.height * canvas.height / (window.devicePixelRatio || 1);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        for (let i = 0; i < buf.length; i++) {
          const t = i / buf.length;
          const p = buf[i];
          const x = (p.x - rect.left) / rect.width * canvas.width / (window.devicePixelRatio || 1);
          const y = (p.y - rect.top) / rect.height * canvas.height / (window.devicePixelRatio || 1);
          ctx.beginPath();
          ctx.globalAlpha = 0.4 + 0.6 * t;
          ctx.arc(x, y, 1.2 + 3 * t, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      overlayAnimRef.current = requestAnimationFrame(draw);
    }
    overlayAnimRef.current = requestAnimationFrame(draw);
    overlayRef.current.__resizeHandler = resize;
  }
  function stopOverlayLoop() {
    if (overlayAnimRef.current) cancelAnimationFrame(overlayAnimRef.current);
    overlayAnimRef.current = null;
    if (overlayRef.current && overlayRef.current.__resizeHandler) {
      window.removeEventListener("resize", overlayRef.current.__resizeHandler);
      overlayRef.current.__resizeHandler = null;
    }
    if (overlayRef.current) {
      const ctx = overlayRef.current.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
    }
  }
}
