"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { publicPickupMeetsMinimumAdvance } from "@/lib/booking/public-booking-guards";
import { addCalendarDaysYyyyMmDd, getBusinessTodayYyyyMmDd } from "@/lib/utils/booking-dates";

/** First day the booking wizard accepts at its default 10:00 pickup time. */
function firstPickupDay(): string {
  const tomorrow = addCalendarDaysYyyyMmDd(getBusinessTodayYyyyMmDd(), 1);
  return publicPickupMeetsMinimumAdvance(tomorrow, "10:00") ? tomorrow : addCalendarDaysYyyyMmDd(tomorrow, 1);
}

/** Pickup and return dates on the home page; opens the booking wizard on the cars for those dates. */
export function HeroDateSearch() {
  const router = useRouter();
  const [pickup, setPickup] = useState("");
  const [returnDate, setReturnDate] = useState("");

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    // With both dates the wizard skips to the cars; otherwise it opens on its date step, keeping any pickup day.
    router.push(pickup && returnDate ? `/booking?pickup=${pickup}&return=${returnDate}` : pickup ? `/booking?pickup=${pickup}` : "/booking");
  };

  const pickPickup = (day: string) => {
    setPickup(day);
    if (returnDate && returnDate <= day) setReturnDate("");
  };

  return (
    <form
      onSubmit={search}
      aria-label="Find a car by date"
      className="grid grid-cols-2 items-end gap-3 rounded-card bg-[#f7f5fc] p-4 sm:grid-cols-[1fr_1fr_auto] sm:p-5"
    >
      <DatePicker label="Pickup" value={pickup} onChange={pickPickup} min={firstPickupDay()} />
      <DatePicker
        label="Return"
        value={returnDate}
        onChange={setReturnDate}
        min={addCalendarDaysYyyyMmDd(pickup || firstPickupDay(), 1)}
      />
      <Button type="submit" size="lg" className="col-span-2 sm:col-span-1">
        See available cars
      </Button>
    </form>
  );
}
