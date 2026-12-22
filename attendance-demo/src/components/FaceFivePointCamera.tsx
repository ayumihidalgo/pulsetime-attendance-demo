"use client";

import { useEffect, useRef, useState } from "react";
import * as faceapi from "face-api.js";
import { Camera, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";

interface Props {
  mode: "enroll" | "verify";
  compact?: boolean;
  onCapture: (payload: {
    dataUrl: string;
    pointsDetected: number;
    descriptor: number[] | null;
  }) => void;
  onAutoDetect?: (descriptor: number[]) => void;
}

export default function FaceFivePointCamera({
  mode,
  compact = false,
  onCapture,
  onAutoDetect,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const autoDetectRef = useRef(onAutoDetect);

  const [ready, setReady] = useState(false);
  const [pointsCount, setPointsCount] = useState(0);
  const [lastDescriptor, setLastDescriptor] = useState<number[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    autoDetectRef.current = onAutoDetect;
  }, [onAutoDetect]);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let interval: ReturnType<typeof setInterval> | null = null;

    async function init() {
      try {
        const MODEL_URL =
          "https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@0.22.2/weights";

        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
          faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        ]);

        if (cancelled) return;

        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user" },
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        setReady(true);
        setError("");

        interval = setInterval(async () => {
          if (cancelled || !videoRef.current || !canvasRef.current) return;
          if (videoRef.current.readyState < 2) return;

          const detection = await faceapi
            .detectSingleFace(
              videoRef.current,
              new faceapi.TinyFaceDetectorOptions({ inputSize: 224 })
            )
            .withFaceLandmarks(true)
            .withFaceDescriptor();

          const ctx = canvasRef.current.getContext("2d");
          if (!ctx) return;

          canvasRef.current.width = videoRef.current.videoWidth;
          canvasRef.current.height = videoRef.current.videoHeight;
          ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);

          if (!detection) {
            setPointsCount(0);
            setLastDescriptor(null);
            return;
          }

          const l = detection.landmarks.positions;
          const fivePoints = [l[36], l[45], l[30], l[48], l[54]];

          ctx.fillStyle = "#22c55e";
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          fivePoints.forEach((pt) => {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 5, 0, 2 * Math.PI);
            ctx.fill();
            ctx.stroke();
          });

          const desc = Array.from(detection.descriptor);
          setPointsCount(5);
          setLastDescriptor(desc);

          if (mode === "verify" && autoDetectRef.current) {
            autoDetectRef.current(desc);
          }
        }, 250);
      } catch {
        if (!cancelled) {
          setError("Camera or model weights unavailable. You can still proceed manually.");
        }
      }
    }

    init();

    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [mode]);

  const handleSnap = () => {
    if (!videoRef.current) return;
    const temp = document.createElement("canvas");
    temp.width = videoRef.current.videoWidth;
    temp.height = videoRef.current.videoHeight;
    temp.getContext("2d")?.drawImage(videoRef.current, 0, 0);
    onCapture({
      dataUrl: temp.toDataURL("image/jpeg", 0.7),
      pointsDetected: pointsCount,
      descriptor: lastDescriptor,
    });
  };

  return (
    <div
      className={
        compact
          ? "h-full w-full"
          : "rounded-2xl border border-slate-200 bg-slate-900 p-4 shadow-sm"
      }
    >
      <div
        className={
          compact
            ? "relative h-full w-full overflow-hidden bg-black"
            : "relative aspect-video overflow-hidden rounded-xl bg-black"
        }
      >
        <video
          ref={videoRef}
          muted
          playsInline
          className="h-full w-full -scale-x-100 object-cover"
        />
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100"
        />

        {!ready && !error && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            {!compact && "Loading 5-point face model..."}
          </div>
        )}

        {!ready && error && (
          <div className="absolute inset-0 flex items-center justify-center p-3 text-center text-[11px] text-amber-300">
            {error}
          </div>
        )}
      </div>

      {!compact && (
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs text-slate-300">
            {pointsCount === 5 ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                5/5 facial points locked
              </>
            ) : (
              "Center face to lock 5 key points"
            )}
          </span>
          <button
            type="button"
            onClick={handleSnap}
            disabled={!ready}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {mode === "enroll" ? (
              <>
                <ShieldCheck className="h-3.5 w-3.5" /> Enroll Face
              </>
            ) : (
              <>
                <Camera className="h-3.5 w-3.5" /> Capture & Verify
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}