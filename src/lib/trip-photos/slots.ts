export type TripPhase = "before" | "after";

export interface PhotoSlot {
  id: string;
  label: string;
  hint: string;
  required: boolean;
}

/** Guided shots: 8 exterior angles + odometer + fuel gauge are required; damage close-ups are optional. */
export const TRIP_PHOTO_SLOTS: PhotoSlot[] = [
  { id: "front", label: "Front", hint: "Stand back so the whole front of the car is visible", required: true },
  { id: "front_left", label: "Front left corner", hint: "Driver side, front corner", required: true },
  { id: "driver_side", label: "Driver side", hint: "The full left side of the car", required: true },
  { id: "rear_left", label: "Rear left corner", hint: "Driver side, back corner", required: true },
  { id: "rear", label: "Rear", hint: "Whole back of the car, plate visible", required: true },
  { id: "rear_right", label: "Rear right corner", hint: "Passenger side, back corner", required: true },
  { id: "passenger_side", label: "Passenger side", hint: "The full right side of the car", required: true },
  { id: "front_right", label: "Front right corner", hint: "Passenger side, front corner", required: true },
  { id: "odometer", label: "Odometer and fuel", hint: "Dashboard on, showing mileage and the fuel level", required: true },
  { id: "damage_1", label: "Damage close-up 1", hint: "Any scratch, dent or stain you see (optional)", required: false },
  { id: "damage_2", label: "Damage close-up 2", hint: "Optional", required: false },
  { id: "damage_3", label: "Damage close-up 3", hint: "Optional", required: false },
  { id: "damage_4", label: "Damage close-up 4", hint: "Optional", required: false },
];

export const REQUIRED_SLOT_IDS = TRIP_PHOTO_SLOTS.filter((s) => s.required).map((s) => s.id);

export function isTripPhase(v: unknown): v is TripPhase {
  return v === "before" || v === "after";
}

export function isKnownSlot(id: unknown): id is string {
  return typeof id === "string" && TRIP_PHOTO_SLOTS.some((s) => s.id === id);
}

export function slotLabel(id: string): string {
  return TRIP_PHOTO_SLOTS.find((s) => s.id === id)?.label ?? id;
}

export function missingRequiredSlots(uploadedSlotIds: Iterable<string>): string[] {
  const have = new Set(uploadedSlotIds);
  return REQUIRED_SLOT_IDS.filter((id) => !have.has(id));
}

/** Whether a booking status accepts uploads for a phase. */
export function phaseAcceptsUploads(phase: TripPhase, status: string): boolean {
  if (phase === "before") return ["pending_approval", "pending", "confirmed", "active"].includes(status);
  return ["confirmed", "active", "completed"].includes(status);
}

/** Magic-byte check so only real JPEG/PNG data is stored (everything is embedded in PDFs later). */
export function sniffImageType(bytes: Uint8Array): "image/jpeg" | "image/png" | null {
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  return null;
}
