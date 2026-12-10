"use client";

import { useState } from "react";
import { startVisit } from "@/app/actions";
import { PhotoInput } from "./PhotoInput";
import { SubmitButton } from "./SubmitButton";

type Fix = { lat: number; lng: number; accuracy: number };

/** Starts a doorstep visit: the phone's location, and a photo of the agent with the customer. */
export function VisitForm({ ticketId, address }: { ticketId: number; address: string | null }) {
  const [fix, setFix] = useState<Fix | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const locate = () => {
    if (!navigator.geolocation) return setProblem("This phone cannot give a location.");
    setBusy(true);
    setProblem("");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
        setBusy(false);
      },
      (e) => {
        setProblem(e.code === e.PERMISSION_DENIED ? "Location is blocked for this site. Allow it in the browser settings and try again." : "The phone could not find its location. Try again near a window.");
        setBusy(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };
  return (
    <form action={startVisit} className="space-y-3">
      <input type="hidden" name="ticket_id" value={ticketId} />
      <input type="hidden" name="lat" value={fix ? fix.lat : ""} />
      <input type="hidden" name="lng" value={fix ? fix.lng : ""} />
      <input type="hidden" name="accuracy" value={fix ? fix.accuracy : ""} />
      <p className="text-sm text-stone-600">You are at: {address}. Do this at the customer&apos;s door, before weighing anything.</p>
      <div>
        <button type="button" className="btn-ghost" onClick={locate} disabled={busy} aria-busy={busy}>
          {busy ? "Finding location…" : fix ? "Record location again" : "Record my location"}
        </button>
        {fix && <p className="mt-1 text-sm text-green-800">Location recorded: {fix.lat.toFixed(5)}, {fix.lng.toFixed(5)}, within {Math.round(fix.accuracy)} m.</p>}
        {problem && <p role="alert" className="mt-1 text-sm text-red-700">{problem}</p>}
      </div>
      {!fix && (
        <div>
          <label className="label" htmlFor="no_location">If the phone cannot give a location, write why</label>
          <input className="input" id="no_location" name="no_location" maxLength={200} placeholder="Basement flat, no signal" />
        </div>
      )}
      <PhotoInput name="visit_selfie" label="Photo of you with the customer" camera="user" onFile={false} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="id_holder" required className="mt-1 size-4" />
        <span>The person selling is the person on the ID, and nobody is pressing them to sell. If not, leave without buying.</span>
      </label>
      <SubmitButton pendingText="Saving…">Start the visit</SubmitButton>
    </form>
  );
}
