"use client";

import { useState } from "react";

const MAX_SIDE = 1280;

/** Shrinks a camera photo in the browser, so uploads stay small on a phone connection. */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.7);
}

/** Takes a photo with the phone camera (or picks a file) and puts it in the form as a JPEG. */
export function PhotoInput({
  name, label, camera, onFile,
}: { name: string; label: string; camera: "environment" | "user"; onFile: boolean }) {
  const [data, setData] = useState("");
  const [error, setError] = useState("");
  return (
    <div>
      <label className="label" htmlFor={name + "_file"}>
        {label} {onFile && !data && <span className="font-normal text-green-700">(on file, retake only if needed)</span>}
      </label>
      <input
        className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-stone-300 file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium"
        id={name + "_file"} type="file" accept="image/*" capture={camera}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          setError("");
          if (!file) return setData("");
          try {
            setData(await shrink(file));
          } catch {
            setData("");
            setError("That file is not a photo this device can read. Try again.");
          }
        }}
      />
      <input type="hidden" name={name} value={data} />
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {data && <img src={data} alt={`${label} preview`} className="mt-2 max-h-40 rounded border border-stone-200" />}
    </div>
  );
}
