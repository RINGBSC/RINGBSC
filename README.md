# Ring 桌面发射台

[English user guide](docs/user-guide.en.md) · [How Ring pays an X user](docs/settlement.en.md)

Ring 在 BNB Smart Chain 主网（链 ID 56）运行。Ring 服务维护市场目录、发行记录、价格快照和成交索引。发行与兑换调用 Flap Portal，发行人使用自己的钱包签名。收款人可以直接在 X Money 查看买家支付的美元。本文收录了完整的资金流、付款时序和逐笔对账示例。[在本页阅读付款图解](#x-money-payments)

| 读者 | 文档 |
| --- | --- |
| 创建代币、交易、查收 X Money 的用户 | [中文教程](docs/user-guide.md) · [English user guide](docs/user-guide.en.md) |
| 接手前后端、行情和跨链模块的开发者 | [系统架构与数据](docs/architecture.md) |
| 追踪交易税如何进入 X Money、如何确认每笔美元付款 | [中文技术图解](docs/settlement.md) · [English technical guide](docs/settlement.en.md) |
| 使用 Ring HTTP 接口的开发者 | [接口参考](docs/api.md) |
| 自行运行或迁移服务的维护者 | [部署、验证与恢复](docs/operations.md) |

## 按角色使用 Ring

- **发币人**连接自己的 BSC 钱包，输入收款人的 X 用户名，即可通过 Flap 发行。Ring 自动查询固定 X ID、生成代币资料和本币收款地址。默认买卖税各 3%、可分配税款全部归该 X 收款人，发行人可以修改。签名前，对照完整归集地址、固定 X ID、报价资产与分成。发行人可以在自己的代币详情里跟踪付款。[站内使用教程](https://ringbsc.fun/app/docs) · [进入发射台](https://ringbsc.fun/app/launch)
- **收款人**确认自己的 X Money 账户能收美元，到账后在 X Money 活动中独立核对。任何人都可以按 BSC 代币合约地址查看该币公开的累计已核验美元。[站内付款图解](https://ringbsc.fun/app/docs?topic=xmoney)
- **维护者**可以在本地预览模式复现身份绑定、付款去重和进程恢复。运行正式结算需要该实例的持久种子和账本。[部署、备份与恢复](docs/operations.md)

## 本地启动

需要 Node.js 22.13 或更高版本和系统自带的 curl。解压并进入 Ring 目录后运行以下命令。macOS 也可以双击 Start.command。

```sh
npm ci --ignore-scripts
node scripts/init-payouts.mjs
npm start
```

打开 [Ring 首页](http://127.0.0.1:4388/)。服务仅监听本机回环地址。字体及浏览器端 ethers 随源码提供。后端依赖由 package-lock.json 固定。PORT 环境变量可修改端口。

公网通过 HTTPS 反向代理访问，RING_PUBLIC_ORIGIN 指定允许的正式来源，例如 https://ringbsc.fun。后端持续监听回环地址，代码与 SQLite 数据目录可独立更新。

本地默认为 `RING_PAYOUT_MODE=preview`。正式实例用 `live` 启动自动结算，`off` 可关闭新收款入口。恢复服务时，原账本须配合原种子 `payout-keys/settlement.seed`，或使用 `RING_PAYOUT_SEED_FILE` 指定其私有路径。结算目录、Base RPC、X 只读凭据和 1Click 凭据的配置见运维文档。[环境配置与恢复](docs/operations.md)

<a id="x-money-payments"></a>

<!-- payout-guide:start -->

## 一笔交易税如何变成 X Money 里的美元

[English technical guide](docs/settlement.en.md) · [桌面使用教程](docs/user-guide.md)

假设发行人给一位 X 用户分配 25% 的交易税。交易发生后，Flap 将可分配税款中的这部分拨给该币的 BSC 归集地址。Ring 用这笔资产换取 Base USDC，在 Peer 上出售。**真正向收款人支付美元的是接单的买家**。买家在自己的 X Money 中付款，履约后取得相应的 USDC。Ring 的后台负责归集、换汇、挂单和对账。成交可以分批，到账时间取决于买家及付款凭证。

![从 BSC 的 Flap 税款，经归集地址、1Click、Base USDC 和 Peer 托管，到买家向 X 用户支付美元。](docs/diagrams/funds.zh.svg)

### 发行时如何把用户名绑定到收税地址

任何人都可以连接自己的钱包、输入收款用户名并签名发行。用户名入口自动准备头像、代币资料和收款规则，买税、卖税默认各 3%，可分配税款默认 100% 归该 X 收款人。发行人可在签名前修改比例。

1. **发行人确定分成。** 在用户名表单设置收款用户名和分成。自定义发行可在「费用」选择税费代币和 X Money。买卖税率决定交易产生多少税，分成比例决定可分配税款中有多少归受益人。例如，Flap 本轮有 40 个报价资产单位可分配，25% 对应 10 个单位。若销毁和流动性份额都为零，持有人份额为 75%。实际美元金额要等买家付款后才确定。
2. **Ring 找到具体的 X 账号。** 浏览器根据 Flap Portal、税费代币实现合约及 salt，通过 CREATE2 计算预计代币地址，然后调用 `POST /api/xmoney/recipient`。后台去掉开头的 `@`，统一转为小写，查询用户名并记录固定数字 `xid`。配置官方只读凭据时查询 X API，默认使用公开资料解析服务。查询确认的是用户名与账号的对应关系。发行人应向收款人确认该账户已能通过 X Money 接收美元。
3. **Ring 派生每个规则独立的归集地址。** 后台将版本、链 ID 56、发行钱包、预计代币地址、固定 X ID、规范用户名、分成基点、报价合约及资产信息，与服务私有种子一同输入 HMAC-SHA256，用结果派生 EVM 账户。收款信息查询只返回公开地址和规则。该地址由 Ring 的结算服务控制，收款人无需提供加密钱包或 X 登录凭据。
4. **发行人将分成写进 Flap 合约调用。** 在税币的 `newTokenV6` 中，`beneficiary` 是归集地址，`mktBps` 是受益人占可分配税款的基点数，25% 写为 `2500`。后台解码 `POST /api/launch-intent` 提交的 calldata，复算归集地址，检查代币版本、报价合约和比例。钱包复核页显示用户名、固定 X ID、完整归集地址及比例。普通 V7 代币使用另一条发行路径。
5. **确认链上确实创建了这枚币。** 发行人签名后，Ring 记录广播哈希并检查成功回执、发送人、Portal 地址、调用数据哈希和原生币金额。Portal 的 `TokenCreated` 必须同时匹配预计代币地址和创建人。包含交易的区块加后续两个区块，共三次确认后，发行记录才与这份意图绑定。后台只处理与已确认发行记录匹配的收款规则。浏览器提前关闭时，后台可通过广播哈希或 Portal 日志恢复登记。[发行编码](public/js/flap.js) · [身份与归集地址](xmoney.mjs) · [发行回执校验](flap-store.mjs)

发币人在 BSC 签名的目标是 Flap Portal（`0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0`）。Ring 筛选 salt，使预计税币地址以 `7777` 结尾，普通 V7 地址以 `8888` 结尾。V6 的 `mktBps + deflationBps + dividendBps + lpBps` 合计为 10000，税期按秒写入 `taxDuration`。选择 BNB 首购时，首购金额随交易发送。BEP-20 首购的原生币金额为零，若额度不足，发行人先对 Portal 授权确切的首购数量。

### 税款什么时候可以结算

**在 Flap 官网发行的 $RING 有专用 BSC 收税合约。** Flap 已按发行人签名的分成比例把税款拨给它，Ring 按实际到账金额结算。任何 BSC 钱包都可付 Gas，把 Ring 为这一笔签发的限时报价提交给合约。合约核对授权、金额、有效期和只能使用一次的序号。报价把 Base 收款地址固定为该合约对应的 Ring 归集钱包，把退款地址固定为原 BSC 合约。普通兑换最低输出 10 USDC。若需要补 Base ETH，先达到等值 13 USDC 的试算门槛，再用小额税款补 Gas。Base 挂单继续由 Ring 的 keeper 签名。归集钱包有足够 BNB 时，keeper 也能代为提交 BSC 交易。发行人和 Flap Guardian 的应急转出只能发送到同一 Ring 归集钱包。[核对合约与提交结算](https://ringbsc.fun/app/collector)

在 Flap 的内盘阶段，交易会以报价资产计收税款。迁移到 DEX 后，税币可能先在合约里累积，到达清算条件后再换成报价资产并分配。Ring 以归集地址在 BSC 已最终确认区块中的余额为准，所以刚发生的交易与详情页的新增归集金额可能有时间差。X Money 的 10 USDC 门槛属于后续结算环节。[Flap 税款清算机制](https://docs.flap.sh/en/flap/developers/basic-and-mechanism/flap-tax-token/tax-liquidation-mechanism)

| 后台检查 | 资金如何处理 |
| --- | --- |
| **在哪条链用什么资产** | 来源是 BSC 上的 BNB，或按合约地址匹配到 1Click 资产目录的 BEP-20 报价代币。目的资产是 Base（链 ID 8453）的原生 USDC，精度 6。Base 收款地址与 BSC 归集地址相同。BSC 使用 BNB 付 Gas，Base 使用 ETH。 |
| **先留够 Gas** | BNB 池从已有 BNB 留出手续费。BEP-20 池需要一笔初始 BNB 才能转出代币，界面在发行后单独请求 0.0001 BNB。后续 Gas 不足时，后台可以用本币的分成补充 BSC BNB 或 Base ETH。 |
| **先试算，再取可执行报价** | 1Click 按确切输入数量报价。后台检查来源与目的资产、数量、同一归集地址作为收款及退款地址、最低输出和有效期。普通兑换要求按最低输出折算的美元价值至少为输入估值的 97%，Gas 小额兑换为 85%。这些是报价接受条件，最终付款金额取决于成交。 |
| **何时转出** | 常规换成 USDC 的可执行报价要求最低到账至少 10 USDC。若本轮需要先补 Gas，整笔来源余额的试算最低输出需达到 13 USDC，随后只拨出一小部分补 Gas，再按新余额重新计算。 |
| **怎样知道已跨链** | 后台将原生 BNB 或确切数量的 BEP-20 转给报价指定的存款地址，按该地址查询 1Click 状态。桥报告成功后重新读取 Base 余额。已有至少 10 USDC 和足够 ETH 时，后台用可用 USDC 挂单。用户无需进入「跨链」菜单操作。 |

Base 原生 USDC 合约为 `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`。10 USDC 在接口中写成 `10000000`。代币详情里的「BSC 待结算余额」和「Base 待付款余额」分别显示两个网络上最近一次观察到的余额。[报价资产目录](payout-assets.mjs) · [报价、Gas 与链上交易](payout-network.mjs)

### 谁把美元付给 X 用户

归集地址在 Peer 上是 **USDC 卖方**。Ring 使用仓库锁定的 `@zkp2p/sdk` 0.18.0。后台启动时检查 `xmoney` 支持 `USD`，准备订单时传入已绑定的用户名。下面是一次示例挂单的参数，数量单位是百万分之一 USDC。

```js
const plan = await peer.sell.prepare({
  amount: 12_000_000n,
  receive: { platform: "xmoney", currency: "USD", payee: boundHandle },
});
```

SDK 向 Peer 的收款资料服务登记用户名。返回的 `plan.register.hashedOnchainIds[0]` 是本次登记的收款信息哈希。Ring 要求待签存款调用的 `paymentMethodData[0].payeeDetails` 等于这个值。这样，链上订单引用了为这个用户名登记的收款资料。Ring 另行保存数字 `xid`，供下次检查用户名归属。Ring 对 X 的 API 调用只读取账号资料。两笔 Base 交易则由归集账户依次签名。

1. `approve` 只授权本次出售的 USDC 数量，授权对象须为生产环境的 Peer 托管合约。
2. `createDeposit` 将同一数量的 Base 原生 USDC 存入该合约。Ring 核对付款方式为 X Money、币种为 USD、链上收款信息哈希匹配本次登记、预言机加价为零、代理地址为零。两笔调用均须在 Base，均不附带原生币转账金额。
3. Base 到达 `safe` 区块后，SDK 从存款回执取出 `depositId`，Ring 将它与存款交易哈希、归集地址、金额一同入账。此时界面可以显示「等待买家」，美元已付款金额仍可为零。
4. 买家接下全部或部分订单，在 X Money 中向指定用户名支付美元并向 Peer 提交付款证明。Peer 完成履约后向买家释放相应的 USDC。Ring 按 `depositId` 轮询 `peer.sell.order` 读取付款记录。收款人可在自己的 X Money 交易记录中核对这笔美元。[Peer 调用与交易校验](payout-network.mjs)

![买家在 X Money 付款并提交凭证，Peer 处理履约并释放 USDC，Ring 按存款编号查询已履约付款。](docs/diagrams/payment-proof.zh.svg)

### 哪份凭证决定页面上的美元金额

| 标识或字段 | 回答的问题 |
| --- | --- |
| 固定 `xid` 与用户名 | 发行时选的是哪个 X 账号？当前用户名是否仍指向它？Ring 用数字 ID 检查身份，买家按已绑定的用户名付款。 |
| 发行交易哈希 / Base 存款交易哈希 | 对应币是否已发行？哪笔交易将 USDC 存入 Peer？详情页订单的链上链接指向后者。 |
| `depositId` | 这些分批成交属于哪张订单？Ring 同时校验 Peer 返回的编号、总存款数量和支持的订单状态。 |
| `fulfilledAt`、`paymentId`、`fiatPaid` | 哪次外部付款已经履约，实际付了多少？Ring 要求有履约时间、付款编号和有限的非负实付金额。优先用 `paidCurrency`，缺失时使用成交的 `currency`，币种须为 USD。 |

Ring 按订单对付款编号去重，将每笔实付美元四舍五入为整数美分。轮询时保留该订单已记录金额与本次计算金额中的较大值，再对该币所有订单求和。页面的「已核验美元到账」取这个总数。订单的应付金额 `fiatOwed`、已释放 USDC 和存款余额分别有其他用途。Ring 读取的是 Peer 的付款凭证，收款人的 X Money 账户余额由 X Money 展示。

**一张 12 USDC 订单的分批付款示例。** 下表采用仓库中的回归测试数据。美元金额来自两份模拟付款凭证。它们可以用 `npm test` 复现，不代表真实用户的付款。

| Ring 这次观察到什么 | 此订单累计已核验美元 |
| --- | ---: |
| Base 存款已确认，进入等待买家状态 | $0.00 |
| 第一笔已履约，付款编号 A，实付 $2.51 | $2.51 |
| 再次读取 A，同时出现一笔尚未履约的记录 | $2.51 |
| 第二笔已履约，付款编号 B，实付 $9.49 | $12.00 |

查询 `GET /api/xmoney/status?token=<BSC代币合约>` 可以复核页面金额。下面选取上述测试结束时的字段。`amount` 使用 USDC 最小单位，两个美元累计值都使用美分。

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

详情页列最近八笔订单，累计金额覆盖该币的全部已记录订单。归集任务显示「归集中」时，已有 Peer 订单仍可单独处于「等待买家」或「核验付款中」。[金额计算与重试](payout-worker.mjs) · [对应回归测试](tests/xmoney.test.mjs) · [查询接口](docs/api.md)

### 发生中断时钱在哪里

| 情况 | Ring 接下来会做什么 |
| --- | --- |
| 用户名更改、注销或换了持有人 | 新挂单与挂单交易重发前重新核对固定 X ID。身份不符时暂停。已有订单可撤回时，后台尝试把可撤部分退回 Base 归集地址。买家已接下的部分继续跟踪 Peer 状态。 |
| X 查询暂时中断或没人接单 | 查询失败会延迟重试。等待买家时 USDC 位于 Peer 托管，已核验美元随有效付款凭证更新。 |
| 桥退款或状态不明 | 桥退款目的地是 BSC 归集地址。失败或存款不完整时保留待核对状态。已签报价到期且广播结果不明时，按原哈希核对交易、nonce 和退款情况。 |
| 结算进程重启或凭证晚到 | 每个状态目录只允许一个后台进程持锁。签名原文和哈希先保存在私有账本，再广播。重启后先按原哈希查回执，必要时重发同一笔交易。BSC 结算回执等到 `finalized`，Base 等到 `safe`。对已结束但履约凭证仍缺字段的订单，后台会继续查询。 |

自建实例从 `preview` 开始，可以草拟和核对收款规则。`live` 配合持久种子和账本才能启用真实结算。迁移已有实例时需一起恢复原种子和账本，才能继续控制原归集地址并核对未完成的订单。[部署、备份与恢复](docs/operations.md)

<!-- payout-guide:end -->

## 项目币

**$RING 的 BSC 代币合约** `0xd3406b464415b1be66da2d07867ab70306dc7777`。[在 BscScan 查看](https://bscscan.com/token/0xd3406b464415b1be66da2d07867ab70306dc7777) · [Ring 项目币页面](https://ringbsc.fun/app/ring)

项目方使用指定发行钱包自行在 Flap 官网发行 $RING。Ring 从 BSC 最终确认的回执核对创建人、实际代币、受益合约和税款分成，随后启用项目币页面与结算任务。运维也可以显式设置已核实的 `projectToken` 或 `RING_TOKEN_ADDRESS`。已部署的收税合约、交易回执和支持资产见站内收税页。[收税合约与公开结算入口](https://ringbsc.fun/app/collector) · [Solidity 源码](contracts/RingTaxCollector.sol) · [主网部署回执](https://bscscan.com/tx/0x8be03e52dc45897601acddba23fd6f18b05abe8b535cbab2b1256986ac02ac0c) · [Sourcify 精确匹配验证](https://repo.sourcify.dev/56/0x2F983e6F0D8122D590A76F9eF97409630B9bF4A1)

## 使用入口

| 本地路径 | 操作与数据 |
| --- | --- |
| /app/explore | 查看 Flap 公共 BSC 榜单、已索引成交中发现的代币和经 Ring 发行的代币，可筛选来源、排序和收藏。搜索支持直接粘贴 BSC 合约。 |
| /app/launch | 配置代币、报价资产、分配规则与首购。可主动将图片及元数据固定至 Flap，或使用已有的 Flap CID。普通币采用 V7，税币采用 V6。发行前核对合约、代币预测地址及 Gas。 |
| /app/swap | 以代币的实际报价资产买入或卖出，展示 Flap 报价与最低到账。BEP-20 授权限定为当前输入金额。 |
| /app/t/flap-合约地址 | 核对代币详情、持有人、价格和已索引成交。美元图表取本机观察到的 Flap 价格，成交图表按已确认 Portal 事件和实际报价资产聚合。 |
| /app/bridge | Pangea 跨链转移、多链市场与跨链记录。普通 OFT 交易经 Ring 核对源合约、目标链、收款地址、输入数量、最低到账及费用，再交给源链钱包模拟。Solana 发起、特殊路由及快速路由在 Pangea 官方桥签名。 |
| /app/transfer | 在 BSC 上转账 BNB 或所选 Flap 代币。确认前展示完整收款地址、金额及原生币费用。 |
| /app/live | 查看已收录市场的 24 小时成交额、已知流动性、市场排行以及已确认的 Portal 成交。 |
| /app/profile | 按 BSC 地址查看 BNB、已收录代币的余额和通过 Ring 创建的币。本地活动可查询待确认交易的回执。 |
| /app/docs | 中英文产品与操作说明。 |
| /app/ring | 项目方发布的官方 $RING 地址及市场入口。 |

## 协议与存储

Flap Portal 为 `0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0`。用户发起发行后，Ring 核对创建意图、发送者、目标合约、调用数据、原生币金额、预计代币地址和 TokenCreated 事件。成功并达到三次确认后纳入 Ring 发行列表。当前 Ring 前端没有设置额外佣金接收人。税币的买卖税和分配按创建者核对的参数写入链上。[Flap 发行规范](https://docs.flap.sh/en/flap/v2/developers/bonding-curve/launch-tokens)

环形首页、发现页与统计页使用 Ring 后端的数据。公共榜单和美元价格取自 Flap，代币状态、报价、资产余额及交易回执从 BSC 读取。市场合计覆盖页面中已收录且有数据的代币。榜单读取失败时使用带时间戳的快照，实时交易报价需要可用的 RPC 与流动性。归档行情从本机开始记录，离线、上游限流以及已经迁移到 DEX 的直接成交会影响历史覆盖。

本地 SQLite 位于 runtime/ring.sqlite。更换目录可设置 RING_STATE_DIR。迁移本机发行记录、观察价格与成交索引时先停止服务，再复制整个 runtime 目录。浏览器按本地地址保存语言、主题、草稿、收藏和签名请求记录。

跨链栏按需读取 Pangea 的多链池、跨链活动和实时报价，仅列出有多链合约的资产。Pangea 的多链兑换、账户、回购与文档可在该栏打开。[Pangea 官方桥](https://www.pangea.trade/app/bridge)

BSC 市场公开读取使用 Flap 官网、Flap 的 IPFS 网关及 BSC 节点。图片发布仅在用户操作发行表单时调用 Flap 上传服务。RING_BSC_RPC 可替换默认 BSC 主网 HTTPS RPC，RING_LOGS_RPC 可单独指定支持 eth_getLogs 的 BSC 节点。默认普通读取使用 bsc-dataseed.bnbchain.org，日志读取使用 rpc-bnb.blockmachine.io。区块浏览链接指向 BscScan。[BNB Chain 节点说明](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/json-rpc-endpoint/)

## 验证方式

桌面浏览器可在未连接钱包时查看市场、搜索代币、切换图表和草拟发行。涉及资金的操作会先读取或模拟链上调用，再显示本地复核页，由用户主动在自己的钱包中确认。源码包包含建立空数据库所需的全部代码，并随附一份公开市场快照。

运行 `npm test` 可核对发行绑定、Peer 交易参数和分批付款的美分记账。中英文教程与流程图的原稿保存在 `docs/`。编辑后运行 `npm run docs:build`，更新同源站内页面和本 README 的付款章节。`npm run docs:check` 检查它们是否与原稿一致。
