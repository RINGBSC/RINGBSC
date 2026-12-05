# How trading tax reaches an X Money account

[中文版](settlement.md) · [Desktop user guide](user-guide.en.md)

Suppose a creator directs 25% of a token’s distributable tax to an X user. Flap pays that share into a BSC collection address. Ring converts the funds to Base USDC and offers the USDC for sale through Peer. **The person who sends dollars to the recipient is the buyer who takes the order.** That buyer pays inside X Money and receives the corresponding USDC when the fill is fulfilled. Ring automates collection, conversion, order placement and reconciliation. An order can fill in installments, and timing depends on buyers and payment evidence.

![The Flap tax share travels from a BSC collection address through 1Click to Base USDC in Peer escrow. A buyer pays the recipient in X Money.](diagrams/funds.en.svg)

## Bind the intended account to the launch

Anyone can connect their wallet, enter the payee’s X username and sign a launch. The username form prepares the artwork, metadata and payment route. It defaults to 3% buy and sell taxes and allocates 100% of distributable tax to the payee. The issuer can edit these percentages before signing.

1. **Set the share.** Enter the payee and share in the username form. In a custom launch, select a tax token and X Money under Fees. The buy and sell tax rates determine how much tax accrues. The share determines how much *distributable tax* goes to the beneficiary. If Flap has 40 quote-asset units to distribute, a 25% share sends 10 units to the collector. With liquidity and burn both at zero, holders receive the other 75%. The dollar amount is established by the later payments.
2. **Resolve the X identity.** The browser predicts the tax token address with CREATE2 using the Flap Portal, the token implementation and the salt. It sends this address to `POST /api/xmoney/recipient`. Ring removes a leading `@`, lowercases the handle and looks up the numeric X account ID, `xid`. It uses the X API when a read-only credential is configured and otherwise uses a public profile resolver. The lookup identifies the account. The creator should separately confirm that the recipient can receive USD in X Money.
3. **Derive a collector for these terms.** Ring applies HMAC-SHA256 with its private settlement seed to the version, chain ID 56, creator wallet, predicted token address, X ID, normalized handle, share in basis points, and quote-asset details. The result derives an EVM signing account. The lookup returns public routing information and the collection address. Ring controls this collector. The recipient can receive fiat without supplying a crypto address or X credentials to Ring.
4. **Bind the share to what the creator signs.** In `newTokenV6`, `beneficiary` is the collector and `mktBps` is its share. A quarter is `2500` basis points. When the browser submits `POST /api/launch-intent`, Ring decodes the calldata, derives the address again and checks the token version, quote asset, share and beneficiary. The wallet review shows the handle, X ID, full collector address and percentage together. A standard V7 launch follows its own issuance path.
5. **Activate the matching launch.** After the creator signs, Ring checks a successful receipt, sender, Portal, calldata hash and native value. The Portal’s `TokenCreated` event must name the predicted token and the same creator. The block containing the transaction plus two subsequent blocks give three confirmations. Only the route bound to that confirmed launch intent becomes eligible for settlement. If the browser closes, the backend can recover registration from the broadcast hash or Portal logs. [Flap encoding](../public/js/flap.js) · [Recipient binding](../xmoney.mjs) · [Launch confirmation](../flap-store.mjs)

The creator signs a transaction to the BSC Flap Portal at `0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0`. Ring selects a salt so the predicted tax-token address ends in `7777`. The standard V7 address ends in `8888`. V6 requires `mktBps + deflationBps + dividendBps + lpBps` to total 10000, and `taxDuration` is encoded in seconds. A BNB first buy travels as the transaction value. A BEP-20 first buy sends zero native value and, when needed, an allowance for the exact quantity to the Portal.

## Collect the tax and cross to Base

**A dedicated BSC collector receives the tax allocation for $RING launched on Flap.** Flap applies the issuer's percentage before transfer. Any BSC wallet can pay gas to submit a short-lived quote authorized by Ring. The contract checks the signature, amount, expiry and single-use nonce. The quote fixes the recipient to the collector's Ring wallet on Base and refunds to the original BSC contract. A regular conversion requires at least 10 USDC in minimum output. When Base needs ETH, a preliminary quote must cover 13 USDC before a small part is used for gas. Ring's keeper signs the Base sale. A funded collection wallet can also relay the BSC call. Emergency transfers by the issuer or Flap Guardian can only send to the same Ring settlement wallet. [Verify the collector and submit a settlement](https://ringbsc.fun/app/collector)

On the bonding curve, Flap collects tax in the quote asset. After migration to a DEX, taxed tokens can accumulate in the contract until a qualifying liquidation converts them into the quote asset for distribution. Ring reads the collector’s balance at a finalized BSC block. The newest trade and the next increase shown in **Collected on BSC** can therefore occur at different times. Ring applies the 10 USDC threshold later, during settlement. [Flap tax liquidation mechanics](https://docs.flap.sh/en/flap/developers/basic-and-mechanism/flap-tax-token/tax-liquidation-mechanism)

| Check | What the worker does |
| --- | --- |
| Assets and networks | Accepts native BNB or a supported BSC BEP-20 quote asset matched by contract in the 1Click catalog. The destination is native USDC on Base, chain ID 8453, at the same EVM address as the BSC collector. BSC gas is paid in BNB and Base gas in ETH. |
| Gas available | Leaves BNB for a BSC transfer. For a BEP-20 pool, the launch UI requests a separate initial 0.0001 BNB transfer to the collector. As needed, a small conversion from the allocation can replenish BSC BNB or Base ETH. |
| Acceptable quote | Requests an exact-input 1Click quote. Checks the assets, quantity, collector as destination and refund recipient, minimum output and deadline. At the quoted minimum output, the estimated output value must be at least 97% of estimated input value for a cash conversion, or 85% for a gas conversion. These are quote acceptance limits. |
| Transfer threshold | A cash quote must deliver at least 10 USDC at its minimum output. If gas needs replenishing first, the minimum output on the dry quote for the available source funds must reach 13 USDC. The worker then uses a small portion for gas and rechecks balances. |
| Cross-chain confirmation | Sends BNB or the exact BEP-20 amount to the quote’s deposit address and queries 1Click by that address. On bridge success it reads actual balances again. Once the collector has at least 10 USDC and enough Base ETH, Ring offers the available USDC for sale. This runs independently of the launchpad’s cross-chain menu. |

Native Base USDC is `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` and uses six decimal places. Ten USDC is `10000000` in base units. **Collected on BSC** and **Available on Base** report the most recently observed balances on their respective networks. [Asset discovery](../payout-assets.mjs) · [Quotes, balances and transfers](../payout-network.mjs)

## Turn a USDC sale into a dollar payment

The collector is the **USDC seller**. Ring uses the pinned `@zkp2p/sdk` version 0.18.0 and checks at startup that its sell capabilities include X Money and USD. The payee supplied to the SDK is the handle bound to this launch. Here is the shape of a 12 USDC order.

```js
const plan = await peer.sell.prepare({
  amount: 12_000_000n,
  receive: { platform: "xmoney", currency: "USD", payee: boundHandle },
});
```

The SDK registers the handle with Peer’s payee data service. It returns the hash for this registration in `plan.register.hashedOnchainIds[0]`. Ring requires the deposit transaction’s `paymentMethodData[0].payeeDetails` to equal that hash. This binds the on-chain order to the details registered for the handle. Ring separately retains the numeric `xid` to check who owns the handle on subsequent attempts. Ring’s X API access is for reading account details. The collector signs the two Base transactions in sequence.

1. `approve` gives the production Peer escrow an allowance for exactly the USDC offered.
2. `createDeposit` places that amount of native Base USDC into escrow. Ring checks the X Money payment method, the USD currency, the payee hash from this registration, zero oracle spread and zero delegate. Both transactions must target Base and carry zero native transfer value.
3. Once the deposit receipt is covered by a `safe` Base block, the SDK extracts the `depositId`. Ring stores it with the collector, USDC amount and deposit transaction hash. The page can now show **Awaiting buyer** with **$0.00** verified.
4. A buyer takes all or part of the order, pays the handle through X Money and supplies evidence to Peer. After fulfillment, Peer releases the corresponding USDC to the buyer. Ring polls `peer.sell.order(depositId)` for the fill and payment data. The recipient can check the incoming payment in their own X Money activity. [Peer adapter and transaction checks](../payout-network.mjs)

![Sequence showing who places a deposit, who pays dollars, who supplies proof, and what Ring reads before it credits a payment.](diagrams/payment-proof.en.svg)

## Decide what counts as paid

| Identifier or field | What it establishes |
| --- | --- |
| Numeric `xid` and handle | Which X account the creator selected and whether the handle still resolves to it. Ring checks the ID. The buyer uses the bound handle to pay. |
| BSC launch hash and Base deposit hash | Which transaction created the token and which funded the escrow order. The link in the token page’s order table opens the Base deposit transaction. |
| `depositId` | Which sale the fills belong to. Ring checks the returned ID, total USDC deposited and supported order state against its stored order. |
| `fulfilledAt`, `paymentId` and `fiatPaid` | Which external payment was fulfilled and how many dollars were actually paid. Ring requires a fulfillment time, a payment ID and a finite, nonnegative actual amount. It uses `paidCurrency` when present, otherwise the fill’s `currency`, and requires USD. |

For each order, Ring counts each payment ID once and rounds each actual payment to integer cents. At each poll it keeps the greater of the stored order total and the newly observed total. It then sums the stored cents across all orders for this token. This is **Verified USD paid**. The quoted obligation (`fiatOwed`), USDC released and escrow balance describe other parts of the sale. Ring’s evidence comes from Peer. The recipient’s own balance and incoming transfers are visible in X Money.

**A 12 USDC order, paid in installments.** This example uses two simulated receipts in the repository’s regression test. Run `npm test` to reproduce it.

| Observation | Verified USD on this order |
| --- | ---: |
| Base deposit confirmed, awaiting a buyer | $0.00 |
| First fulfilled fill, payment ID A, $2.51 actually paid | $2.51 |
| A appears again alongside a fill that has not yet been fulfilled | $2.51 |
| Second fulfilled fill, payment ID B, $9.49 actually paid | $12.00 |

To check what the page reports, read `GET /api/xmoney/status?token=<BSC-token-address>`. The following fields illustrate the final row of the test. `amount` uses USDC base units. Both paid amounts use USD cents.

```json
{
  "payout": {
    "paidCents": 1200,
    "orders": [
      { "state": "delivered", "amount": "12000000", "paid_cents": 1200 }
    ]
  }
}
```

Token details list the eight most recent orders, while the verified total covers all recorded orders for that token. The collector can show **Accumulating** while one of its existing orders is **Awaiting buyer** or **Verifying payment**. [Worker and accounting](../payout-worker.mjs) · [Reproducible test](../tests/xmoney.test.mjs) · [HTTP reference](api.md)

## Where funds wait during an interruption

| Situation | Next action and location of funds |
| --- | --- |
| Handle renamed, removed or reassigned | Ring rechecks the fixed X ID before a new sale and before submitting its transactions again. An identity mismatch pauses new payments. If an existing order permits withdrawal, Ring attempts to return its withdrawable USDC to the Base collector. Fills already taken by a buyer continue to be tracked through Peer. |
| X lookup temporarily unavailable or no buyer yet | A lookup outage schedules a retry. While an open order waits for a buyer, its committed USDC is in Peer escrow. Verified dollars increase as qualifying receipts arrive. |
| Bridge refund or uncertain transfer | The bridge refund recipient is the BSC collector. Failed or incomplete deposits remain under review. If an already signed quote expires and submission is uncertain, the worker preserves the original transaction for reconciliation by hash, nonce and refund status. |
| Worker restart or late evidence | One worker holds the lock for a state directory. It saves the signed transaction and hash before broadcasting. On restart it checks the same hash and can resubmit the same transaction. Settlement receipts are checked against BSC’s `finalized` block or Base’s `safe` block. Terminal orders with incomplete fulfilled-payment evidence are polled again. |

Self-hosted instances start in `preview` for drafting and inspection. Real settlement uses `live`, the persistent seed and the durable ledger together. Restoring those as a pair preserves control of existing collectors and the record of outstanding transactions. [Deployment and recovery](operations.md)
