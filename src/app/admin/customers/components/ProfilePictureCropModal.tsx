"use client";

import React, { useEffect, useRef, useState } from "react";
import { Crop, Loader2, RotateCcw, User, X, ZoomIn, ZoomOut } from "lucide-react";
import { StaffCenterModal } from "@/components/staff/staff-overlay";
import { Button } from "@/components/ui/button";
import {
  cropAtZoomLevel,
  panCrop,
  zoomCrop,
  zoomLevel,
  type CropRect,
  type ImageSize,
} from "@/lib/customers/profile-crop";
import type { useCustomerDetail } from "../use-customer-detail";

type CropState = ReturnType<typeof useCustomerDetail>;

const OUTPUT_PX = 512;

export function ProfilePictureCropModal({
  open,
  crop,
}: {
  open: boolean;
  crop: Pick<
    CropState,
    | "closeCropModal"
    | "cropError"
    | "cropLoading"
    | "cropDisplaySrc"
    | "cropSourceLabel"
    | "imageNaturalSize"
    | "cropStart"
    | "saveProfilePicture"
    | "savingProfilePic"
  >;
}) {
  if (!open) return null;
  const ready = Boolean(crop.cropDisplaySrc && crop.cropStart && crop.imageNaturalSize.w > 0);

  return (
    <StaffCenterModal
      onClose={crop.closeCropModal}
      ariaLabel="Crop profile picture"
      elevated
      className="w-[calc(100vw-1.5rem)] max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-0 shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
        <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
          <Crop className="h-4 w-4 text-purple-600" /> Profile photo
        </h2>
        <button
          type="button"
          onClick={crop.closeCropModal}
          className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="px-5 py-4">
        {crop.cropError ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {crop.cropError}
          </div>
        ) : null}

        {crop.cropLoading ? (
          <div className="flex items-center justify-center py-16 text-sm text-gray-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-purple-600" /> Loading photo…
          </div>
        ) : ready ? (
          <Cropper
            key={crop.cropDisplaySrc!}
            src={crop.cropDisplaySrc!}
            img={crop.imageNaturalSize}
            start={crop.cropStart!}
            sourceLabel={crop.cropSourceLabel}
            saving={crop.savingProfilePic}
            onCancel={crop.closeCropModal}
            onSave={crop.saveProfilePicture}
          />
        ) : !crop.cropError ? (
          <p className="py-10 text-center text-sm text-gray-500">No photo selected.</p>
        ) : null}
      </div>
    </StaffCenterModal>
  );
}

function Cropper({
  src,
  img,
  start,
  sourceLabel,
  saving,
  onCancel,
  onSave,
}: {
  src: string;
  img: ImageSize;
  start: CropRect;
  sourceLabel: string;
  saving: boolean;
  onCancel: () => void;
  onSave: (blob: Blob) => Promise<void>;
}) {
  const [rect, setRect] = useState<CropRect>(start);
  const [viewport, setViewport] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  // Track the drawn size so the photo always fills the square, however wide the dialog is.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setViewport(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Mouse wheel / trackpad zoom around the cursor (needs a non-passive listener to stop page scroll).
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0015);
      setRect((r) => zoomCrop(r, factor, img, (e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [img]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const all = Array.from(pointers.current.values());
    if (all.length >= 2) {
      // Pinch: zoom by the change in finger distance, around the midpoint.
      const other = Array.from(pointers.current.entries()).find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        const box = e.currentTarget.getBoundingClientRect();
        const mx = ((e.clientX + other.x) / 2 - box.left) / box.width;
        const my = ((e.clientY + other.y) / 2 - box.top) / box.height;
        if (before > 0) setRect((r) => zoomCrop(r, after / before, img, mx, my));
      }
    } else {
      setRect((r) => panCrop(r, e.clientX - prev.x, e.clientY - prev.y, viewport, img));
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 10;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      setRect((r) => panCrop(r, dx, dy, viewport, img));
    } else if (e.key === "+" || e.key === "=") {
      setRect((r) => zoomCrop(r, 1.15, img));
    } else if (e.key === "-") {
      setRect((r) => zoomCrop(r, 1 / 1.15, img));
    }
  };

  const save = async () => {
    const el = imgRef.current;
    if (!el) return;
    setError(null);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT_PX;
      canvas.height = OUTPUT_PX;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas not supported");
      ctx.imageSmoothingQuality = "high";
      const r = rect;
      ctx.drawImage(el, r.x, r.y, r.size, r.size, 0, 0, OUTPUT_PX, OUTPUT_PX);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) throw new Error("Could not encode image");
      await onSave(blob);
    } catch {
      setError("Could not crop this photo. Try another file.");
    }
  };

  const level = zoomLevel(rect, img);
  const placed = (box: number) => {
    const s = box / rect.size;
    return {
      width: img.w * s,
      height: img.h * s,
      transform: `translate(${-rect.x * s}px, ${-rect.y * s}px)`,
    } as const;
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500">
        From {sourceLabel.toLowerCase()}. Drag to move, scroll or pinch to zoom.
      </p>

      <div
        ref={boxRef}
        role="application"
        aria-label="Crop area. Drag or use arrow keys to move, plus and minus to zoom."
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        className="relative mx-auto aspect-square w-full max-w-[340px] cursor-grab touch-none select-none overflow-hidden rounded-xl bg-gray-900 outline-none focus-visible:ring-2 focus-visible:ring-purple-500 active:cursor-grabbing"
      >
        {viewport > 0 ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={imgRef}
            src={src}
            alt=""
            draggable={false}
            className="pointer-events-none absolute left-0 top-0 max-w-none origin-top-left"
            style={placed(viewport)}
          />
        ) : null}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-white/90"
          style={{ boxShadow: "0 0 0 9999px rgba(17,24,39,0.6)" }}
        />
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100"
          onClick={() => setRect((r) => zoomCrop(r, 1 / 1.2, img))}
          aria-label="Zoom out"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(level * 100)}
          onChange={(e) => setRect((r) => cropAtZoomLevel(r, Number(e.target.value) / 100, img))}
          className="h-1.5 flex-1 cursor-pointer accent-purple-600"
          aria-label="Zoom"
        />
        <button
          type="button"
          className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100"
          onClick={() => setRect((r) => zoomCrop(r, 1.2, img))}
          aria-label="Zoom in"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100"
          onClick={() => setRect(start)}
          aria-label="Reset crop"
          title="Reset"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center gap-3 rounded-xl bg-gray-50 px-3 py-2.5">
        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full border-2 border-white shadow">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt="Profile photo preview"
            draggable={false}
            className="pointer-events-none absolute left-0 top-0 max-w-none origin-top-left"
            style={placed(56)}
          />
        </div>
        <p className="text-xs text-gray-500">This is how the profile photo will look.</p>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button type="button" className="flex-1" onClick={() => void save()} disabled={saving || viewport === 0}>
          {saving ? (
            <>
              <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Saving…
            </>
          ) : (
            <>
              <User className="mr-1 h-4 w-4" /> Save photo
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
