# Ring 桌面发射台

[English user guide](docs/user-guide.en.md) · [How Ring pays an X user](docs/settlement.en.md)

Ring 在 BNB Smart Chain 主网（链 ID 56）运行。Ring 服务维护市场目录、发行记录、价格快照和成交索引。发行与兑换调用 Flap Portal，钱包负责签名。桌面界面支持中文和英文。

| 读者 | 文档 |
| --- | --- |
| 创建代币、交易、查收 X Money 的用户 | [中文教程](docs/user-guide.md) · [English user guide](docs/user-guide.en.md) |
| 接手前后端、行情和跨链模块的开发者 | [系统架构与数据](docs/architecture.md) |
| 追踪交易税如何进入 X Money、如何确认每笔美元付款 | [中文技术图解](docs/settlement.md) · [English technical guide](docs/settlement.en.md) |
| 使用 Ring HTTP 接口的开发者 | [接口参考](docs/api.md) |
| 自行运行或迁移服务的维护者 | [部署、验证与恢复](docs/operations.md) |

正式站点提供桌面发行和查询入口。[Ring 发射台](https://ringbsc.fun/app/launch)

## 本地启动

需要 Node.js 22.13 或更高版本和系统自带的 curl。解压并进入 Ring 目录后运行以下命令。macOS 也可以双击 Start.command。

```sh
npm ci --ignore-scripts
node scripts/init-payouts.mjs
npm start
```

打开 [Ring 首页](http://127.0.0.1:4388/)。服务仅监听本机回环地址。字体及浏览器端 ethers 随源码提供。后端依赖由 package-lock.json 固定。PORT 环境变量可修改端口。

公网通过 HTTPS 反向代理访问，RING_PUBLIC_ORIGIN 指定允许的正式来源，例如 https://ringbsc.fun。后端持续监听回环地址，代码与 SQLite 数据目录可独立更新。

## X Money 交易税分成

![交易税在 BSC 归集，兑换成 Base USDC 后由 Peer 托管。买家使用自己的 X Money 账户给收款人支付美元。](docs/diagrams/funds.zh.svg)

创建税费代币时在费用页选择 X Money，输入收款人的 X 用户名，并指定其占可分配税款的比例。Ring 用固定 X ID、发起钱包、预计代币地址、报价资产和分成比例派生本币专用的收税钱包。Flap 的营销分配字段写入该地址，其他份额按发币人核对的规则分配。收款人须能在 X Money 接收美元。发币人应核实用户身份与收款资格。

结算服务按链上已确认的发行交易启用。已入账的税款通过 NEAR Intents 1Click 换成 Base 原生 USDC，取实时最低到账，批次净额至少 10 USDC。转换和两条链的 Gas 从该币的分成资金支付。普通批次的报价成本上限为 3%，首笔或补充 Gas 的小额兑换为 15%。Ring 以 Peer 的市场价挂单，Peer 买家向该 X 用户名付款。付款时点取决于买家接单。代币详情的 X Money 标签分别列出归集余额、挂单和已核验美元。收款账号改名或查询服务中断时暂停新的付款。

BNB 池使用收到的 BNB 支付 Gas。1Click 资产目录覆盖的 BSC 代币池也可选择 X Money。此时发行钱包在发币成功后另行确认 0.0001 BNB，转入本币归集地址供首次转出报价代币使用。若跳过这一步，可以在代币详情补充。后续 Gas 按实际需要从归集资金补足。缺少可兑换路线的报价资产仍可使用原有的 BSC 钱包受益人模式。

本地默认 `RING_PAYOUT_MODE=preview`，可草拟规则和查询收款地址，服务拒绝 X Money 主网发行、无自动签名进程。`RING_PAYOUT_MODE=live` 使用同一套 SQLite 和一个独占锁运行后台结算。`RING_PAYOUT_MODE=off` 关闭新收款入口。专用密钥文件默认位于数据目录 `payout-keys/settlement.seed`，也可通过 `RING_PAYOUT_SEED_FILE` 指定。以服务用户执行 `node scripts/init-payouts.mjs` 仅初始化一次，文件权限 0600。需单独备份原始密钥和 SQLite 数据目录，恢复时成对使用。公开源码包不会包含任何收款密钥或运行数据。可以配置专用 Base RPC（`RING_BASE_RPC`）、X 官方只读凭据（`RING_X_BEARER`）或 1Click API 凭据（`RING_ONECLICK_TOKEN`）。默认用 FxTwitter 查询公开 X ID。

每笔跨链转账、Peer 授权和托管存款都先记录签名和哈希再广播。重启后，Ring 按原哈希核对回执。美元到账依据同一 Peer 订单内有唯一付款编号的已履约付款。可以用 `npm test` 复现文档中 $2.51 和 $9.49 两笔分批付款的对账结果。[中文流程与凭证算例](docs/settlement.md) · [English walkthrough](docs/settlement.en.md)

## 项目币

项目方自行在 Flap 发行 $RING。发行后，在 ring.config.json 的 projectToken 中填入实际 BSC 合约地址，重启服务。也可以通过 RING_TOKEN_ADDRESS 指定地址。后端读取该地址在 Flap Portal 的状态、名称和代码，成功后启用项目币行情和交易入口。未配置时页面显示待公布。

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
