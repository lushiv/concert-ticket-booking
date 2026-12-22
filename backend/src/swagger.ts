export const apiDescription = `
Book concert tickets without double-booking. All prices are in **US cents** (\`10000\` = $100.00). All times are **UTC**.

## Booking flow

1. **\`GET /api/events\`** to get an \`eventId\`.
2. **\`GET /api/events/{eventId}\`** to show tiers, prices and how many tickets are left, and
   **\`GET /api/events/{eventId}/tickets\`** to list every available ticket (VIP and Front Row have seat numbers).
3. **\`POST /api/bookings\`** to reserve. Per tier, send either \`quantity\` (best available) or \`ticketIds\` (chosen seats).
   Tickets are **held** for a few minutes (\`expiresAt\`). Status: \`PENDING_PAYMENT\`.
4. **\`POST /api/bookings/{bookingId}/pay\`** with \`{"outcome": "SUCCESS"}\`. Status: \`CONFIRMED\`, tickets \`SOLD\`.
   - With \`{"outcome": "FAILURE"}\` you get \`402\`, and the hold stays so the user can pay again.
   - If the hold ran out first you get \`410 HOLD_EXPIRED\` and any payment is refunded.
5. Or **\`DELETE /api/bookings/{bookingId}\`** to cancel and release the tickets.

Unpaid bookings become \`EXPIRED\` when the hold ends, and their tickets go back on sale.

## Headers

| Header | Needed on | Purpose |
|---|---|---|
| \`X-User-Id\` | all \`/api/bookings\` calls | Mocked user, for example \`emma.johnson\`. Users only see their own bookings. |
| \`Idempotency-Key\` | \`POST /api/bookings\` | A new UUID per booking attempt. Retrying with the same key returns the same booking instead of a second one. |

## Errors

Every error has the same shape:

\`\`\`json
{ "error": { "code": "INSUFFICIENT_INVENTORY", "message": "Only 1 VIP tickets available", "details": { "tier": "VIP", "available": 1 } } }
\`\`\`

| Status | Code | Meaning |
|---|---|---|
| 400 | \`VALIDATION_ERROR\` | Bad body, params, query or headers |
| 402 | \`PAYMENT_FAILED\` | Simulated payment declined, tickets still held |
| 404 | \`NOT_FOUND\` | Event or booking not found |
| 409 | \`INSUFFICIENT_INVENTORY\` | Not enough tickets left, nothing was held |
| 409 | \`SEAT_UNAVAILABLE\` | A chosen seat was taken (\`details.ticketIds\` lists which), nothing was held |
| 409 | \`INVALID_STATE\` | Booking is already cancelled, expired or confirmed |
| 409 | \`PAYMENT_IN_PROGRESS\` | Another pay call for this booking is still running |
| 410 | \`HOLD_EXPIRED\` | Hold ended before payment finished |
| 422 | \`IDEMPOTENCY_KEY_REUSED\` | Same Idempotency-Key, different request body |
`;
