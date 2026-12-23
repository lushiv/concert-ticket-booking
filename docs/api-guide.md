# API guide: test every booking scenario by hand

Interactive docs (try every endpoint in the browser): **http://localhost:3000/docs**

The commands below use `curl` and [`jq`](https://jqlang.org/) (`brew install jq`).

## 0. Start

```bash
docker compose up -d --build        # Postgres + API, migrates and seeds on start
curl -s localhost:3000/ready         # {"status":"ready"}
```

Seed data: 9 concerts with some tickets already sold. The examples use **Tokyo Lights: New Year Live**:
80 VIP ($100, 40 left), 150 Front Row ($50, 90 left), 1500 GA ($10, 1050 left).
Start again from clean data at any time: `docker compose down -v && docker compose up -d --build`.

Set shared variables once per terminal:

```bash
API=localhost:3000/api
EVENT_ID=$(curl -s $API/events | jq -r '.[] | select(.city | startswith("Tokyo")) | .id')
```

## 1. Browse

```bash
curl -s $API/events/$EVENT_ID | jq                               # tiers, prices, availableQuantity
curl -s "$API/events/$EVENT_ID/tickets?tier=VIP&limit=5" | jq      # individual tickets, paginated
curl -s "$API/events/$EVENT_ID/tickets?tier=VIP&limit=5&cursor=5" | jq   # next page (use nextCursor)
```

## 2. Happy path: reserve → pay → confirmed

```bash
BOOKING_ID=$(curl -s -X POST $API/bookings \
  -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' -H "Idempotency-Key: $(uuidgen)" \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"VIP\",\"quantity\":2},{\"tier\":\"GA\",\"quantity\":3}]}" \
  | tee /dev/stderr | jq -r .id)
```

Expect `201`, `status: PENDING_PAYMENT`, `totalCents: 23000` ($230), 5 tickets and an `expiresAt` 5 minutes ahead.
VIP `availableQuantity` drops by 2 straight away.

```bash
curl -s -X POST $API/bookings/$BOOKING_ID/pay \
  -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' -d '{"outcome":"SUCCESS"}' | jq
```

Expect `200`, `status: CONFIRMED`, `confirmedAt` set. Calling pay again returns the same confirmed booking.

## 3. Payment fails, then the user retries

```bash
BOOKING_ID=$(curl -s -X POST $API/bookings \
  -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' -H "Idempotency-Key: $(uuidgen)" \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"FRONT_ROW\",\"quantity\":1}]}" | jq -r .id)

curl -s -X POST $API/bookings/$BOOKING_ID/pay -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' \
  -d '{"outcome":"FAILURE"}' | jq        # 402 PAYMENT_FAILED, tickets still held

curl -s -X POST $API/bookings/$BOOKING_ID/pay -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' \
  -d '{"outcome":"SUCCESS"}' | jq        # 200 CONFIRMED
```

## 4. Cancel a reservation

```bash
BOOKING_ID=$(curl -s -X POST $API/bookings \
  -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' -H "Idempotency-Key: $(uuidgen)" \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"GA\",\"quantity\":4}]}" | jq -r .id)

curl -s -X DELETE $API/bookings/$BOOKING_ID -H 'X-User-Id: emma.johnson' | jq   # CANCELLED, tickets: []
curl -s -X DELETE $API/bookings/$BOOKING_ID -H 'X-User-Id: emma.johnson' | jq   # 409 INVALID_STATE
```

## 5. Retry safety (idempotency)

Send the **same request twice with the same key**, like a browser retrying after a timeout:

```bash
KEY=$(uuidgen)
BODY="{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"VIP\",\"quantity\":1}]}"
for i in 1 2; do
  curl -s -i -X POST $API/bookings -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' \
    -H "Idempotency-Key: $KEY" -d "$BODY" | grep -iE '^HTTP|replayed|"id"' | cut -c1-80
done
```

Both return `201` with the **same booking id**. The second one also has `Idempotent-Replayed: true`. Only one ticket is held.

Same key with a **different** body is rejected:

```bash
curl -s -X POST $API/bookings -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' \
  -H "Idempotency-Key: $KEY" -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"VIP\",\"quantity\":3}]}" | jq
# 422 IDEMPOTENCY_KEY_REUSED
```

## 6. No double-booking under real concurrency

Fire **150 parallel requests** for 1 VIP ticket each, from 150 different users, while fewer than 150 VIP tickets are left:

```bash
seq 1 150 | xargs -P 50 -I{} curl -s -o /dev/null -w '%{http_code}\n' -X POST $API/bookings \
  -H 'Content-Type: application/json' -H 'X-User-Id: user-{}' -H 'Idempotency-Key: load-{}' \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"VIP\",\"quantity\":1}]}" | sort | uniq -c
```

Expect the number of `201`s to equal the VIP tickets that were left, the rest `409`, and then:

```bash
curl -s $API/events/$EVENT_ID | jq '.tiers[] | select(.code=="VIP")'   # availableQuantity: 0
docker compose exec postgres psql -U tickets -c "
  SELECT t.status, count(*) FROM tickets t JOIN ticket_tiers tt ON tt.id = t.tier_id
  WHERE tt.event_id = '$EVENT_ID' AND tt.code = 'VIP' GROUP BY t.status;"
# HELD + SOLD = 80 exactly. Never more than the tickets that exist.
```

Now ask for more than is left:

```bash
curl -s -X POST $API/bookings -H 'Content-Type: application/json' -H 'X-User-Id: aarav.sharma' -H "Idempotency-Key: $(uuidgen)" \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"VIP\",\"quantity\":1},{\"tier\":\"GA\",\"quantity\":1}]}" | jq
# 409 INSUFFICIENT_INVENTORY for VIP, and the GA ticket was NOT held either (all-or-nothing)
```

## 7. Pick seats, and two buyers clicking the same seat

Choose exact seats with `ticketIds` (ids from the tickets list) instead of `quantity`:

```bash
SEATS=$(curl -s "$API/events/$EVENT_ID/tickets?tier=FRONT_ROW&limit=2" | jq -c '[.tickets[].id]')
curl -s -X POST $API/bookings -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' \
  -H "Idempotency-Key: $(uuidgen)" \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"FRONT_ROW\",\"ticketIds\":$SEATS}]}" \
  | jq '{status, tickets: [.tickets[].seatLabel]}'     # exactly the two seats asked for
```

Now 50 buyers pick **the same** seat at the same moment:

```bash
SEAT=$(curl -s "$API/events/$EVENT_ID/tickets?tier=FRONT_ROW&limit=1" | jq -r '.tickets[0].id')
seq 1 50 | xargs -P 50 -I{} curl -s -o /dev/null -w '%{http_code}\n' -X POST $API/bookings \
  -H 'Content-Type: application/json' -H 'X-User-Id: seat-user-{}' -H "Idempotency-Key: seat-{}" \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"FRONT_ROW\",\"ticketIds\":[\"$SEAT\"]}]}" | sort | uniq -c
# 1 x 201 and 49 x 409. Each 409 is SEAT_UNAVAILABLE with details.ticketIds: ["<that seat>"]
```

## 8. Hold expiry

Restart the API with a 1-minute hold:

```bash
HOLD_MINUTES=1 docker compose up -d backend

BOOKING_ID=$(curl -s -X POST $API/bookings \
  -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' -H "Idempotency-Key: $(uuidgen)" \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"GA\",\"quantity\":1}]}" | jq -r .id)

sleep 65
curl -s -X POST $API/bookings/$BOOKING_ID/pay -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' \
  -d '{"outcome":"SUCCESS"}' | jq          # 410 HOLD_EXPIRED
curl -s $API/bookings/$BOOKING_ID -H 'X-User-Id: emma.johnson' | jq .status   # "EXPIRED" (background job, within 30s)

docker compose up -d backend              # back to the 5-minute hold
```

## 9. Validation and privacy

```bash
curl -s -X POST $API/bookings -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' -H 'Idempotency-Key: v1' \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"VIP\",\"quantity\":0}]}" | jq     # 400, quantity >= 1
curl -s -X POST $API/bookings -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' -H 'Idempotency-Key: v2' \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"VIP\",\"quantity\":11}]}" | jq    # 400, max 10 per tier
curl -s -X POST $API/bookings -H 'Content-Type: application/json' -H 'X-User-Id: emma.johnson' -H 'Idempotency-Key: v3' \
  -d "{\"eventId\":\"$EVENT_ID\",\"items\":[{\"tier\":\"VIP\",\"quantity\":1,\"priceCents\":1}]}" | jq '.totalCents'  # 10000: client price ignored
curl -s $API/bookings/$BOOKING_ID -H 'X-User-Id: aarav.sharma' | jq      # 404: Aarav cannot see Emma's booking
```
