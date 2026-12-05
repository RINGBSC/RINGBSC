# 系统架构与数据

Ring 由浏览器原生 ES 模块、一个 Node.js HTTP 服务和 SQLite 组成。静态前端使用仓库内的字体和 ethers 模块。后端从锁文件安装 Peer SDK 和 viem，可用 `npm start` 直接启动。

```mermaid
flowchart LR
    UI[桌面浏览器] --> API[Ring HTTP 服务]
    UI --> Wallet[用户钱包]
    Wallet --> Flap[Flap Portal · BSC]
    API --> Flap
    API --> Feeds[Flap 榜单和 IPFS]
    API --> DB[(SQLite)]
    API --> Cross[Pangea 跨链目录和报价]
    Worker[Ring 结算进程] --> DB
    Worker --> Bridge[NEAR Intents 1Click]
    Worker --> Peer[Peer 托管合约 · Base]
    Peer --> Buyer[Peer 买家]
    Buyer -->|支付美元| Money[X Money 美元账户]
```

## 从入口找到实现

| 功能 | 文件 | 工程职责 |
| --- | --- | --- |
| HTTP 与静态站 | [server.mjs](../server.mjs) | 仅监听回环地址，检查 Host 和写请求来源，提供页面、接口、缓存和定时任务。 |
| 桌面应用 | [main.js](../public/js/main.js)、[ui.js](../public/js/ui.js)、[pages.js](../public/js/pages.js) | 页面入口、中英文、行情和详情页。视觉资源、字体、样式随 `public/` 提供。 |
| 钱包及交易 | [wallet.js](../public/js/wallet.js)、[trade.js](../public/js/trade.js) | 选择钱包与链、模拟、估算 Gas、复核、广播与回执。 |
| 发行与元数据 | [launch-x.js](../public/js/launch-x.js)、[launch.js](../public/js/launch.js)、[flap.js](../public/js/flap.js)、[salt-worker.js](../public/js/salt-worker.js)、[metadata.mjs](../metadata.mjs) | 管理草稿和首购、计算预计地址、编码 Portal 调用、校验并上传 WebP。 |
| 市场与索引 | [market.mjs](../market.mjs)、[flap-store.mjs](../flap-store.mjs) | 解析 Flap 公开资料，读取代币状态，登记 Ring 发行，聚合观察价及成交。 |
| 跨链菜单 | [pangea-bridge.mjs](../pangea-bridge.mjs)、[bridge.js](../public/js/bridge.js)、[网络定义](../public/js/bridge-networks.js) | 归并多链池、活动、路线和费用，复核可由 Ring 提交的标准 OFT 调用。 |
| X Money | [身份与账本](../xmoney.mjs)、[资产目录](../payout-assets.mjs)、[链与 Peer 适配](../payout-network.mjs)、[结算任务](../payout-worker.mjs) | 绑定受益人、归集、兑换、挂单、跟踪凭证。 |

## 行情从哪里来

`/api/market` 按 BSC 合约地址合并 Flap 榜单、近期链上成交中发现的代币、Ring 已确认的发行和手工公布的项目币。合约名称或代币代码允许重复。前端以地址区分资产。项目管理员可用 `ring.config.json` 的 `projectToken` 或环境变量指定已发行的项目币。

`getTokenV8Safe` 提供代币当前阶段、报价资产和税率。美元行情还使用 Flap 的公开报价。随仓库发布的两个 JSON 是公开行情与报价资产的启动快照。上游暂时不可用时可显示有时间戳的已有数据。

成交索引读取 Portal 的 `TokenBought` 和 `TokenSold`，保留区块、日志位置、哈希、交易人、金额与价格。后台落后链头若干区块读取，并在刷新时重扫相交的窗口。美元图表按已观察到的价格取样。DEX 上绕过 Portal 的交易和索引离线期间的历史可能超出覆盖范围。

## 持久化边界

| 位置 | 内容与生命周期 |
| --- | --- |
| 浏览器本地存储 | 语言、主题、收藏、发币草稿及钱包请求记录，按网站来源隔离。 |
| SQLite 的 `intents`、`launches` | 发行意图、创建交易及区块哈希。复核成功的币才进入 Ring 发行目录。 |
| `tape`、`scan`、`prices` | 扫描进度、Portal 成交与价格观察值。 |
| `xmoney_meta`、`xmoney_routes` | 密钥指纹与发行绑定规则，包括固定 X ID、报价资产及归集地址。 |
| `xmoney_workers`、`xmoney_orders` | 结算步骤、重试时间、待确认的签名交易、Peer 存款编号和已证明的美元。此数据库属于私有运行数据。 |
| 结算密钥文件 | 独立、持久、仅服务用户可读。恢复已有归集地址需要原密钥。 |

## 两类跨链调用

「跨链」菜单使用 Pangea 数据。可执行的普通 OFT 路线会解码并核对源合约、目标链 EID、接收地址、数量、最低到账、原生费和退款地址。报价会标出可用性和有效期，快速、特殊及部分来源链路线转交官方桥。

税款结算使用 NEAR Intents 1Click 将归集资产换到同一归集地址的 Base 钱包，再调用 Peer。发币人选择 X Money 时即可建立此路径。普通买卖和发行继续使用 Flap。[结算实现](settlement.md)
