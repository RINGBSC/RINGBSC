# Ring desktop user guide

[中文版](user-guide.md) · [How X Money payouts work](settlement.en.md)

Use Ring to launch a token through Flap on BNB Smart Chain, trade it, or follow the share of trading tax assigned to an X user. You can browse markets and draft a launch before connecting a wallet. The globe button in the header switches the interface language. [Open the launchpad](https://ringbsc.fun/app/launch)

## Create a token

**Launch with an X username.** Open **Create a token**, connect your own BSC wallet, enter the X username that should receive the tax, and choose **Publish details & review**. Ring looks up the permanent X ID, generates token artwork and prepares a collection address for this token. Anyone can use this form and sign the launch with their own wallet. [Launch with an X username](https://ringbsc.fun/app/launch)

The name and ticker default to the username. The defaults are a 3% buy tax, a 3% sell tax, 365 days, 100% of distributable tax to the X payee, and an opening buy of 0 BNB. You can edit the name, ticker, tax rates and share. Starting the review publishes the artwork and metadata to Flap IPFS. Check the expected token address and fee, then confirm the launch in your wallet. The issuer pays BSC gas.

**Custom launch.** Choose **Custom launch** to upload artwork, select another quote asset, configure an opening buy or issue a standard token.

1. In the custom form, under **Coin & chain**, enter the name and ticker. Choose BNB or a supported BEP-20 quote asset. The quote asset is what traders spend to buy the coin and what the payout collector receives when Flap distributes tax. Check the contract address when selecting a custom asset.
2. Add the image and project information. You can publish the metadata to Flap from the form or enter an existing Flap-pinned metadata CID. A CID identifies the published metadata. You can keep editing the browser draft before publication.
3. Under **Fees**, choose **Standard token** for a V7 launch or **Tax token** for a V6 launch. A tax token has separate buy and sell rates, each from 1% to 10%. The beneficiary, holder, burn and liquidity allocations together must equal 100% of distributable tax.
4. Under **First buy**, enter an amount in the quote asset, or enter `0` to launch without buying. For a BEP-20 first buy, the wallet may first ask you to approve Flap to spend that amount. Keep BNB in the launching wallet for BSC network fees.
5. Under **Launch**, connect the issuing wallet on BSC (chain ID 56) and choose **Simulate & review**. Check the predicted token address, CID, quote asset, tax rates, allocation and first buy. Sign each intended wallet request. After a successful Flap creation event and three confirmations, Ring registers the token. If you closed the page after broadcasting, use **Check receipt** on the saved transaction when you return.

**The project issuer launches $RING on Flap.** Copy the deployed BSC address from Ring's collector page and look up the payee's X username and permanent numeric ID. Choose **Issue the project’s $RING on Flap** to open the form with Ring's factory selected. Enter the username in `handle`, the full numeric ID in `xid`, and the vault's percentage under Tax Allocation. Flap currently labels this custom template unverified. Check the factory address and sign on Flap with the issuer wallet shown on Ring's collector page. Alternatively, enter the same contract in Flap's ordinary recipient wallet field. After the launch is final, use its transaction hash and the X username to sign the binding on Ring. Each collector binds one token and one payee. The collector page lists supported quote assets. [Collector and payee setup](https://ringbsc.fun/app/collector)

## Route a share to an X user

The username form lets you edit **X share of tax %** directly. In the custom form, select **Tax token** under **Fees**, then choose **X Money · USD** under **Send the beneficiary share to**. In **Recipient on X**, enter the recipient’s username. In **X Money share %**, enter the percentage of *distributable tax* they should receive. The option is available for quote assets supported by the settlement service.

For example, enter **25** for a quarter of distributable tax. If Flap has 40 quote-asset units available to distribute, the collector’s share is 10 units. With burn and liquidity set to zero, the holder share is 75%. The dollar amount the recipient gets depends on the conversion, network costs and actual buyer payments.

At wallet review, read the normalized username, numeric X account ID, share and full Ring collection address together. Check with the recipient that this is their account and that it can receive USD through X Money. A username lookup establishes who owns the handle. X Money eligibility is a separate account condition. The recipient can receive through X Money without posting on X, connecting a crypto wallet or giving Ring their X password.

For a BEP-20 quote asset, a separate wallet request sends **0.0001 BNB** to the token’s collector for its first BSC network fee. If you skip that request, use **Fund gas · 0.0001 BNB** in the token’s **X Money** tab when it appears. A BNB-quoted pool draws BSC gas from the BNB it collects.

![Flap sends the tax share to the BSC collector. Ring converts it to Base USDC and offers it through Peer. A buyer sends USD to the recipient in X Money.](diagrams/funds.en.svg)

## Track a payout

Open the token by its BSC contract address and select **X Money**. Ring tracks the collection wallet and the Peer order. The recipient can also check the incoming transfer in their own X Money activity.

| What the token page shows | How to read it |
| --- | --- |
| **Collected on BSC** | Quote assets observed at the collector. Flap may still be accumulating or processing more tax. |
| **Available on Base** | USDC currently available at the collector. With sufficient Base ETH for gas, Ring can offer a batch of at least 10 USDC for sale. This balance can fall when USDC enters escrow. |
| **Awaiting buyer** or **Buyer matched** | A Peer order is open, or a buyer has taken part of it. The buyer pays the named recipient in X Money. Timing depends on matching, payment and proof. |
| **Verified USD paid** | Actual USD amounts from fulfilled payments with distinct payment IDs within each order. The total can increase in installments. The order table links to the Base deposit transaction. |
| An identity or reconciliation notice | Ring pauses new sales if the handle no longer resolves to the bound X ID. A bridge or provider delay is tracked separately. Use the existing token address and order record to check progress. |

## Trade, transfer and explore

- **Explore** accepts a BSC token contract address. Token details show the quote asset, price observations and indexed Flap trades.
- In **Swap**, choose buy or sell, enter an amount and review the minimum received, any token approval and gas before signing. Refresh an expired quote.
- In **Transfer**, choose BNB or a token and verify the complete BSC recipient address. A token with transfer tax may deliver less than the amount sent.
- **跨链** is the cross-chain menu. Select the asset, source and destination networks, amount and receiving address. Review the route fee and minimum output. Some routes complete on Pangea with a source-chain wallet. Ring handles X Money tax settlements automatically through its own payout flow.
- **Profile** shows BNB, indexed token holdings and Ring launches for an address. **Live data** shows markets and trades covered by the index.

## Try the local preview

From the repository root, use Node.js 22.13 or later, npm and curl.

```sh
npm ci --ignore-scripts
node scripts/init-payouts.mjs
npm start
```

Open `http://127.0.0.1:4388/app/launch`. The default preview lets you draft the X Money settings and inspect the payout configuration. Live X Money issuance and background settlement require a separately configured live instance. Other wallet actions use their displayed network. [Payout mechanics and receipts](settlement.en.md)
