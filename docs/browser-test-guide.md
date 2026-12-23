# Browser test guide

How to check every part of the app by hand, in a browser, step by step. Most of it is about the
hard part of the task: two people must never get the same ticket.

Each test says what to do and what you should see. It takes about 15 minutes.

## Before you start

1. Start the app: `docker compose up -d --build`.
2. Open http://localhost:8080.
3. Scroll to the bottom of the page, click **Reset demo data** and confirm. Do this before each
   round of testing so the numbers below match.

Demo users are picked in the top-right corner (there is no login). Each browser tab keeps its own
user, so **two tabs = two different people**. Most race tests below use:

- **Tab A**: Emma Johnson (the default)
- **Tab B**: Aarav Sharma (pick him in the header)

After a reset, these are the numbers you start with:

| Concert                     | VIP         | Front Row  | General Admission |
| --------------------------- | ----------- | ---------- | ----------------- |
| Tokyo Lights: New Year Live | 40 left     | 90 left    | 1050 left         |
| New Year's Eve Countdown Live | Only 3 left | 20 left    | 500 left          |
| Golden Hour Unplugged (LA)  | Sold out    | Sold out   | 30 left           |

Tip: the counts on the page refresh every 5 seconds, so after an action in one tab, the other tab
updates by itself within 5 seconds.

---

## Part 1: The basics

### 1. Browse concerts

1. Open http://localhost:8080.
2. You see 9 upcoming concerts, each with its date and the time **in the venue's own time zone**.
3. Type `tokyo` in the search box. Only the Tokyo concert stays.

### 2. See all available tickets and how many are left

1. Open **Tokyo Lights: New Year Live**.
2. Each tier shows its price in USD ($100, $50, $10) and how many are left (40, 90, 1050).
3. Under the concert time you also see the time in your own time zone (if it differs).
4. Scroll to **All available tickets**. Click the **VIP**, **Front Row** and **General Admission**
   tabs. VIP and Front Row show seat numbers (`VIP-0041`…), General Admission shows standing
   tickets (`GA #…`). Click **Show more** to page through.
5. Open **New Year's Eve Countdown Live**: VIP shows **Only 3 left**.
6. Open **Golden Hour Unplugged**: VIP and Front Row show **Sold out** and cannot be selected.

### 3. Book tickets, best available (quantity)

1. On Tokyo, click **+** on General Admission 3 times and on VIP once.
2. **Your order** shows both lines and the total: $130.00.
3. Click **Reserve tickets**. You go to **Complete your booking** with a 5-minute timer and the
   exact tickets you got.
4. Click **Pay $130.00**. You see **You're going! Payment received.** with your seat numbers.
5. Go back to the concert: VIP is now 39 left, GA 1047 left.

### 4. Book exact seats

1. On Tokyo, scroll to **All available tickets**, VIP tab.
2. Click two seats, for example `VIP-0042` and `VIP-0043`. They turn highlighted, and the VIP tier
   shows **2 seats chosen · Clear** instead of the + and − buttons.
3. **Your order** lists the seat numbers.
4. Click **Reserve tickets**, then **Pay**. The confirmation shows exactly the seats you picked.
5. Back on the concert, those two seats are gone from the list.

Limit check: you can pick at most 10 seats per tier. After 10, the other seats are disabled.

### 5. Declined payment, then pay again

1. Reserve any ticket.
2. Click **Simulate declined payment**. You see: *Payment was declined. Your tickets are still held,
   please try again.* The timer keeps running and the tickets stay yours.
3. Click **Pay**. The booking is confirmed.

### 6. Cancel a reservation

1. Reserve 2 VIP tickets on Tokyo and note the VIP count (it went down by 2).
2. Click **Cancel booking**. You see **Booking cancelled**.
3. Go back to the concert: within 5 seconds the VIP count goes back up by 2.

### 7. A booking is private to its user

1. Reserve any ticket as Emma and copy the page address (`/bookings/…`).
2. Switch the header to another user and open that address.
3. You see *Booking not found. It may belong to another user.*

---

## Part 2: No double-booking (the critical part)

Open two tabs side by side: **Tab A as Emma**, **Tab B as Aarav** (pick Aarav in Tab B's
header). Reset demo data first.

### 8. Two people pick the same seat

This is the core problem: both see the seat as free, both try to take it.

1. In **both** tabs, open Tokyo and click the **same** VIP seat, for example `VIP-0041`.
   Both tabs show it in **Your order**.
2. In Tab A, click **Reserve tickets**. Emma gets the seat and goes to checkout.
3. In Tab B, click **Reserve tickets**.
4. Tab B shows: *Sorry, VIP-0041 was just taken by someone else. Please pick another seat. Nothing
   was reserved.* The seat is removed from Aarav's order and from his ticket list.

It does not matter how close together you click, even at the same instant: exactly one person gets
the seat. Test 13 shows the same thing with 300 buyers at once.

### 9. Two people want the last tickets

1. In both tabs, open **New Year's Eve Countdown Live** (VIP: Only 3 left).
2. In both tabs, click **+** on VIP 3 times.
3. Click **Reserve tickets** in Tab A, then straight away in Tab B.
4. Tab A gets the 3 tickets. Tab B shows: *Sorry, VIP just sold out. Nothing was reserved.*
5. Within 5 seconds both tabs show VIP as **Sold out**.

If you wait more than 5 seconds before clicking in Tab B, its page has already refreshed and shows
Sold out before you can click. That is also correct.

### 10. All or nothing across tiers

1. Click **Reset demo data**. In both tabs, open **New Year's Eve Countdown Live**.
2. In Tab B, add 1 VIP and 2 General Admission. Note the GA count (500 left).
3. In Tab A, add 3 VIP and click **Reserve tickets** (Emma takes the last VIP).
4. In Tab B, click **Reserve tickets** within 5 seconds (before the page refreshes and lowers the
   VIP selection by itself). You see that VIP just sold out.
5. GA is still 500 left: Aarav's 2 GA tickets were **not** held either. A booking gets every tier
   it asked for, or nothing.

### 11. Held tickets are not for sale

1. In Tab A, reserve 2 Front Row tickets on Tokyo but do **not** pay.
2. In Tab B (same concert), Front Row goes down by 2 within 5 seconds, and those seats are gone
   from the ticket list. Nobody else can take them while Emma is paying.

### 12. An unpaid hold expires and the tickets go back on sale

The hold is 5 minutes. To test faster, restart the API with a 1-minute hold:

```bash
HOLD_MINUTES=1 docker compose up -d backend
```

1. In Tab A, reserve a VIP seat (for example `VIP-0050`) and stay on the checkout page.
2. Wait for the timer to reach 0:00. The page changes to **Your hold expired** (*The tickets went
   back on sale. You were not charged.*).
3. In Tab B, the seat is back in the list and Aarav can book it.

Put the normal hold back afterwards: `docker compose up -d backend`.

### 13. Hundreds of buyers at once

Two tabs cannot click at the exact same millisecond, so the large race is a script. With the app
running:

```bash
npm run load:race -w backend
```

It sends 300 parallel bookings for the scarcest tier, 300 for one single seat, and 20 copies of
the same request. Every line should say `PASS`: no ticket is sold twice, exactly one buyer gets the
single seat, and the 20 copies create one booking. Click **Reset demo data** afterwards.

---

## What each test proves

| Test | Proves                                                                      |
| ---- | --------------------------------------------------------------------------- |
| 1-2  | All available tickets and the quantity left per tier, prices in USD         |
| 3-4  | Booking 1 or more tickets per tier, by quantity or by exact seat           |
| 5-7  | Simulated payment, cancel, and that users are kept apart (mocked, no login) |
| 8    | The same seat is never given to two people                                  |
| 9    | The last tickets are never oversold                                         |
| 10   | A booking with several tiers is all or nothing                              |
| 11   | Tickets on hold cannot be taken by anyone else                              |
| 12   | Unpaid holds end and the tickets go back on sale                            |
| 13   | The same holds under heavy load                                             |

For the same scenarios through the API with `curl`, see [api-guide.md](api-guide.md).
