import test from "node:test";
import assert from "node:assert/strict";
import {
  buildImportNotes,
  groupNoticePages,
  isSameTicket,
  type ExtractedPage,
  type ExtractedTicket,
} from "../src/lib/tickets/notice-import";
import {
  findVehicleByPlate,
  matchTicketToTrip,
  parseTimeTo24h,
  type FleetVehicle,
  type TripCandidate,
} from "../src/lib/tickets/trip-match";

const tk = (over: Partial<ExtractedTicket>): ExtractedTicket => ({
  courtId: "", prefix: "", ticketNumber: "", violationDate: "", violationTime: "", plate: "", plateState: "",
  amountDue: null, violationCode: "", description: "", ticketType: "parking", crossedOut: false, ...over,
});
const page = (over: Partial<ExtractedPage>): ExtractedPage => ({
  page: 1, continuationOfPrevious: false, noticeTitle: "", courtName: "", noticeDate: "", courtDate: "", courtTime: "",
  respondBy: "", addressedTo: "", hearingDetails: "", tickets: [], ...over,
});

// Shapes taken from the real "Documented Tickets.pdf" scan: a hearing notice listing several
// tickets (two crossed out) with a second page, then a single suspension notice with a plate.
const scan: ExtractedPage[] = [
  page({
    page: 1,
    noticeTitle: "Virtual Hearing Change in Court Date",
    courtName: "East Orange Municipal Court",
    noticeDate: "2026-06-23",
    courtDate: "2026-10-19",
    courtTime: "1:00 p.m.",
    addressedTo: "C Next Gear Auto Ll",
    hearingDetails: "Virtual, Zoom meeting 99705472670",
    tickets: [
      tk({ courtId: "0706", prefix: "E26", ticketNumber: "010948", crossedOut: true }),
      tk({ courtId: "0706", prefix: "E26", ticketNumber: "012691", violationDate: "2026-03-20", violationCode: "39:4-138D" }),
      tk({ courtId: "0706", prefix: "P01", ticketNumber: "262743", violationDate: "2026-03-24", violationCode: "20:2-10" }),
    ],
  }),
  page({ page: 2, continuationOfPrevious: true }),
  page({
    page: 3,
    noticeTitle: "Notice of Proposed License or Registration Suspension",
    courtName: "Jersey City Municipal Court",
    noticeDate: "2026-11-11",
    addressedTo: "Mc R. Cesar",
    tickets: [tk({ courtId: "0906", prefix: "P52", ticketNumber: "263700", violationDate: "2026-09-08", plate: "S83WGU", amountDue: 75 })],
  }),
  page({ page: 4 }),
  page({
    page: 5,
    noticeTitle: "Failure to Appear",
    noticeDate: "2026-12-01",
    tickets: [tk({ courtId: "0706", prefix: "E26", ticketNumber: "12691", violationDate: "2026-03-20", amountDue: 89 })],
  }),
];

test("notices are grouped into one row per ticket with the right pages", () => {
  const { tickets, unrecognizedPages } = groupNoticePages(scan);
  assert.deepEqual(unrecognizedPages, [4]);
  assert.equal(tickets.length, 4);
  const jc = tickets.find((t) => t.ticketNumber === "263700")!;
  assert.deepEqual(jc.pages, [3]);
  assert.equal(jc.municipality, "Jersey City");
  assert.equal(jc.plate, "S83WGU");
  assert.equal(jc.amountDue, 75);
  const crossed = tickets.find((t) => t.ticketNumber === "010948")!;
  assert.equal(crossed.crossedOut, true);
  assert.deepEqual(crossed.pages, [1, 2]);
  assert.equal(crossed.municipality, "East Orange");
});

test("a ticket on two notices keeps both notices' pages and the newer amount", () => {
  const { tickets } = groupNoticePages(scan);
  const t = tickets.find((x) => x.ticketNumber === "012691")!;
  assert.deepEqual(t.pages, [1, 2, 5]);
  assert.equal(t.amountDue, 89);
  assert.equal(t.notices.length, 2);
});

test("dedupe ignores spacing, case and missing court/prefix but not a different prefix", () => {
  assert.equal(isSameTicket({ courtId: "0906", prefix: "p52", ticketNumber: "263 700" }, { ticketNumber: "263700" }), true);
  assert.equal(isSameTicket({ prefix: "P52", ticketNumber: "263700" }, { prefix: "P17", ticketNumber: "263700" }), false);
  assert.equal(isSameTicket({ ticketNumber: "" }, { ticketNumber: "" }), false);
});

test("notes add each notice once and keep staff notes", () => {
  const t = groupNoticePages(scan).tickets.find((x) => x.ticketNumber === "263700")!;
  const first = buildImportNotes(t);
  assert.match(first, /Notice dated Nov 11, 2026: Notice of Proposed License/);
  const again = buildImportNotes(t, `Called court.\n${first}`);
  assert.equal(again, `Called court.\n${first}`);
});

const fleet: FleetVehicle[] = [
  { id: "v1", name: "2021 Toyota Camry", plate: "S83-WGU" },
  { id: "v2", name: "2022 Honda Civic", plate: "T12ABC" },
];
const trip = (over: Partial<TripCandidate>): TripCandidate => ({
  kind: "booking", id: "b1", vehicleId: "v1", vehicleName: "2021 Toyota Camry", label: "Jane Doe", customerId: "c1",
  start: "2026-09-06", end: "2026-09-10", startTime: null, endTime: null, state: "live", status: "completed", ...over,
});

test("time strings parse to 24h", () => {
  assert.equal(parseTimeTo24h("2:05 PM"), "14:05");
  assert.equal(parseTimeTo24h("12:00 AM"), "00:00");
  assert.equal(parseTimeTo24h("08:30:00"), "08:30");
  assert.equal(parseTimeTo24h("10am"), "10:00");
  assert.equal(parseTimeTo24h("soon"), null);
});

test("plate finds the car, allowing one misread character", () => {
  assert.equal(findVehicleByPlate("S83WGU", fleet)?.vehicle.id, "v1");
  const close = findVehicleByPlate("S83WCU", fleet);
  assert.equal(close?.vehicle.id, "v1");
  assert.equal(close?.exact, false);
  assert.equal(findVehicleByPlate("ZZZ999", fleet), null);
});

test("one trip covering the date links automatically", () => {
  const r = matchTicketToTrip({ plate: "S83WGU", violationDate: "2026-09-08" }, fleet, [trip({}), trip({ id: "b2", vehicleId: "v2" })]);
  assert.equal(r.status, "matched");
  assert.equal(r.match?.id, "b1");
});

test("turnover day without a time is ambiguous; with a time it is decided", () => {
  const a = trip({ id: "a", end: "2026-09-08", endTime: "10:00" });
  const b = trip({ id: "b", kind: "turo", start: "2026-09-08", end: "2026-09-12", startTime: "14:00" });
  assert.equal(matchTicketToTrip({ plate: "S83WGU", violationDate: "2026-09-08" }, fleet, [a, b]).status, "ambiguous");
  assert.equal(matchTicketToTrip({ plate: "S83WGU", violationDate: "2026-09-08", violationTime: "9:15 AM" }, fleet, [a, b]).match?.id, "a");
  assert.equal(matchTicketToTrip({ plate: "S83WGU", violationDate: "2026-09-08", violationTime: "16:40" }, fleet, [a, b]).match?.id, "b");
});

test("no trip: shows cancelled bookings, blocks and adjacent trips instead of guessing", () => {
  const r = matchTicketToTrip({ plate: "S83WGU", violationDate: "2026-09-08" }, fleet, [
    trip({ id: "cx", state: "cancelled", status: "cancelled", start: "2026-09-07", end: "2026-09-09" }),
    trip({ id: "blk", kind: "block", state: "block", status: "blocked", start: "2026-09-08", end: "2026-09-08" }),
    trip({ id: "before", start: "2026-09-01", end: "2026-09-06" }),
    trip({ id: "far", start: "2026-08-01", end: "2026-08-03" }),
  ]);
  assert.equal(r.status, "no_trip");
  assert.equal(r.match, null);
  assert.deepEqual(r.nearMisses.map((n) => n.trip.id).sort(), ["before", "blk", "cx"]);
  assert.match(r.nearMisses.find((n) => n.trip.id === "before")!.reason, /Returned 2 days before/);
});

test("tickets with no plate are never auto-linked", () => {
  const r = matchTicketToTrip({ plate: "", violationDate: "2026-09-08" }, fleet, [trip({})]);
  assert.equal(r.status, "no_plate");
  assert.equal(r.match, null);
  assert.equal(r.candidates.length, 1);
});

test("municipality comes from the court letterhead when the notice has one", () => {
  const { tickets } = groupNoticePages(scan);
  assert.equal(tickets.find((t) => t.ticketNumber === "263700")!.municipality, "Jersey City");
  assert.equal(tickets.find((t) => t.ticketNumber === "262743")!.municipality, "East Orange");
});
