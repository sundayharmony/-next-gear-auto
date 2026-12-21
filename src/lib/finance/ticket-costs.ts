/** The fields Finances needs from a row of GET /api/admin/tickets. */
export interface FinanceTicketRow {
  id: string;
  vehicleId?: string | null;
  status?: string;
  amountDue?: number;
  ticketType?: string;
  municipality?: string;
  state?: string;
  violationDate?: string;
  createdAt?: string;
}

/** Tickets as expenses. Only paid ones count: open tickets may still be dismissed or paid by the renter. */
export function paidTicketCosts(tickets: FinanceTicketRow[]) {
  return tickets
    .filter((ticket) => ticket.status === "paid")
    .map((ticket) => {
      const type = ticket.ticketType || "ticket";
      const place = [ticket.municipality, ticket.state].filter(Boolean).join(", ");
      return {
        id: ticket.id,
        vehicle_id: ticket.vehicleId ?? null,
        category: "tickets" as const,
        amount: Number(ticket.amountDue) || 0,
        description: `${type.charAt(0).toUpperCase()}${type.slice(1)} — ${place || "Unknown"}`,
        date: (ticket.violationDate || ticket.createdAt || "").slice(0, 10),
        created_at: ticket.createdAt || "",
        source: "ticket" as const,
      };
    });
}
