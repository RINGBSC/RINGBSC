# Ring HTTP 接口

同一服务提供桌面页面和 `/api/` 下的 JSON 接口。默认本地地址为 `http://127.0.0.1:4388`。POST 使用 `Content-Type: application/json`，且 `Origin` 必须和服务接受的 Host 对应。来自浏览器的请求应使用同源相对路径。[HTTP 分发实现](../server.mjs)

## 查询

| GET 路径（相对 `/api/`） | 参数 | 结果 |
| --- | --- | --- |
| `market` | 无 | `coins`、`project`、`at`、`snapshot`、来源计数。 |
| `collector/status` | 无 | BSC 收税合约、部署回执、支持的报价资产和经官方回执确认的站外发行绑定。`verified` 表示服务已在 BSC 核验合约字节码和固定地址。 |
| `asset` | `token` 为 BSC 合约 | 合约状态、报价资产、市场资料和可选的 `xMoney`。 |
| `quote-asset` | `address`，默认原生币 | 报价资产地址、代码与精度。 |
| `stocks` | 无 | Flap BSC 报价资产列表 `tokens`。 |
| `block` | 无 | 当前 BSC 区块号的 RPC 结果。 |
| `observations` | `token`、`hours` | 美元观察价 `rows`，含秒级 `ts` 和 `price`。 |
| `flap-history` | `token`、`hours` | 代币的已索引 Portal 成交及覆盖信息。 |
| `activity` | 无 | 已索引市场的近期 Portal 成交。 |
| `portfolio` | `wallet` | BNB、已收录资产余额、创建记录标志、未能读取数量和读取时间。 |
| `flap-meta` | `cid` | 从 Flap 网关读取的元数据 JSON。 |
| `cross-chain/markets` | 无 | 支持多链的 Pangea 资产及各链池资料。 |
| `cross-chain/activity` | 无 | 已识别网络的跨链记录、汇总与读取时间。 |
| `xmoney/config` | 无 | `enabled`、`preview`、`thresholdUSDC`、`gasReserveWei`、支持的 BSC 报价合约 `assets`。 |
| `xmoney/status` | `token` | `payout` 为已激活的归集规则、余额与最近订单，尚无规则时为 `null`。 |

`hours` 接受 1、6、24、168，默认 24。链上整数金额通常以十进制字符串传输，避免 JavaScript 浮点损失。原生 BNB 的报价地址是零地址。

```sh
curl -fsS http://127.0.0.1:4388/api/xmoney/config
curl -fsS http://127.0.0.1:4388/api/market
```

## 上传、报价和发行

| POST 路径（相对 `/api/`） | 请求内容 | 返回与作用 |
| --- | --- | --- |
| `flap-upload` | `creator`、WebP 或 PNG data URL `image`、`description` 及可选外链 | 真正向 Flap 发布文件及元数据，返回 `cid`。 |
| `flap-quote` | `slug`、`side`、`amount`，可选 `user` | `side` 为 `buy` 或 `sell`，输入和返回的 `amount` 都使用各自资产的最小单位。 |
| `cross-chain/quote` | `slug`、`from`、`to`、人类可读数量字符串 `amount`，可选 `user`、`recipient` | 返回 `expires`、`decimals`、`routes`。提供 `call` 的路线可由页面复核，其他可用路线通过官方桥处理。 |
| `xmoney/recipient` | 发起钱包 `owner`、预计代币 `token`、X 用户名 `handle`、整数 `bps`、可选报价地址 `quote` | 返回规范用户名、固定 `xid`、`collector`、分成和资产信息。这个查询本身不写入收款规则。 |
| `launch-intent` | `chainId`、`from`、`to`、`data`、十进制字符串 `value`，X Money 发行附上前一接口的 `xMoney` 对象 | 登记意图并返回 `id` 与预计地址 `expected`。X Money 主网意图要求服务处于 `live`。 |
| `xmoney/broadcast` | `id`、`hash` | 核对已广播发行交易并保存恢复线索。 |
| `launch-receipt` | `id`、`hash` | 核对交易、回执、事件及确认数，登记成功返回代币资料。 |
| `collector/identity` | `handle` | 用于 Flap 官网创建表单的规范用户名和固定数字 X ID。 |
| `collector/binding` | 官网发行交易 `hash`、`handle` | 核验最终回执、实际份额、发行人和收税地址，返回由发行钱包在 BSC 提交的一次性绑定调用。 |
| `collector/quote` | 空对象 | 返回任何 BSC 钱包均可提交的限时结算调用。固定 Base 归集地址、BSC 退款地址、金额和最低输出，成功执行后同一 nonce 失效。 |

例如 25% 分成使用 `bps: 2500`。前端传入的 `token` 是通过该次 salt 算出的税币预计地址。前端在钱包复核中展示返回的 X ID、分成比例和完整归集地址。[发币调用顺序](../public/js/launch.js)

## 收款结果与错误

`GET /api/xmoney/status` 在 `payout` 中返回 `assetBalance`（BSC 报价资产最小单位）、`balanceWei`（BNB wei）、`baseUSDC`（6 位精度）、`paidCents`（已核验美元美分）、`observedAt` 和最多八笔最近订单。未观察到的余额可为 `null`。累计到账统计覆盖所有已记录订单。

服务错误体为 `{"error":"…"}`。校验失败通常返回 400，X 身份不存在可返回 404，收款查询或 X Money 意图达到限流时返回 429，上游暂不可用时可返回 502 或 503。遇到已广播交易，客户端以已有意图 ID 和交易哈希查询回执后再决定后续操作。
