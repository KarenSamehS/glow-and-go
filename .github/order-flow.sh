#!/usr/bin/env bash
# Takes one made-up order from request to a paid deposit, through the running
# API. It needs the starting data, curl and jq.
set -euo pipefail
api=${1:-http://localhost:3000}/api/v1
call() { curl -fsS "$@"; }
json='Content-Type: application/json'

token=$(call "$api/admin/auth/login" -H "$json" \
  -d '{"email":"admin@example.com","password":"glow_local_only"}' | jq -er .accessToken)
admin="Authorization: Bearer $token"

number=$(call "$api/orders" -H "$json" -H "Idempotency-Key: $(cat /proc/sys/kernel/random/uuid)" -d '{
  "contactName": "Test Customer", "contactPhone": "01012345678",
  "city": "alexandria", "deliveryMethod": "courier", "address": "1 Test Street",
  "items": [{ "sheinUrl": "https://ar.shein.com/dress-p-1.html", "isHeavy": false,
    "originalPriceAed": "100", "discountedPriceAed": "50", "quantity": 1 }]
}' | jq -er .orderNumber)
order=$(call "$api/admin/orders" -H "$admin" |
  jq -er --arg number "$number" '.orders[] | select(.orderNumber == $number) | .id')

item=$(call "$api/admin/orders/$order" -H "$admin" | jq -er '.items[0].id')
call "$api/admin/orders/$order/confirm-price" -H "$admin" -H "$json" \
  -d "{\"deliveryFeeEgp\":\"70\",\"items\":[{\"id\":$item,\"isHeavy\":false}]}" |
  jq -e '.price.depositEgp == "396.00"'

# The smallest PNG there is: one see-through dot.
base64 -d > /tmp/screenshot.png <<< 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
call "$api/orders/$number/payments" -F phone=01012345678 -F type=deposit \
  -F "instapayReference=TEST-$order-$(date +%s)" -F screenshot=@/tmp/screenshot.png |
  jq -e '.status == "pending" and .amountEgp == "396.00"'

payment=$(call "$api/admin/orders/$order" -H "$admin" | jq -er '.payments[0].id')
call "$api/admin/payments/$payment/screenshot" -H "$admin" | jq -er .url | grep -q '^data:image/png'
call "$api/admin/payments/$payment/confirm" -H "$admin" -H "$json" -d '{"confirmedEgp":"396"}' |
  jq -e '.order.status == "deposit_paid"'
echo "Order $number: deposit paid."
