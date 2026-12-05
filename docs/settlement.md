# Flap 发行与 Peer 结算

## 从表单到链上代币

1. 浏览器读取报价代币精度，把首购金额转换为整数，把百分比转换为基点。1% 等于 100 个基点。Web Worker 以 Flap Portal、对应实现合约和 salt 计算 CREATE2 克隆地址。
2. 标准代币使用 `newTokenV7`，预计地址尾号为 `8888`。税费代币使用 `newTokenV6`，尾号为 `7777`。税费代币把受益人、销毁、持有人、LP 四项基点写入发行参数，合计为 10000。税期按秒编码。
3. X Money 模式先向 `/api/xmoney/recipient` 查询固定 X ID、当前报价资产和独立归集地址。服务规范化用户名，结合 BSC 链 ID、发起人、预计代币地址、X ID、用户名、分配基点和报价资产信息，用专用种子经 HMAC-SHA256 派生签名账户。相同种子和规则可恢复同一地址。
4. `/api/launch-intent` 解码发行 calldata 并保存意图。X Money 路线要求签名参数中的 `beneficiary` 等于派生地址，`mktBps` 和报价合约也必须匹配。实际主网发行由发币人钱包签名。原生币首购用交易 value，BEP-20 首购使用给 Portal 的精确额度授权。
5. 交易广播后，浏览器保存哈希。后端核对发送方、Portal、calldata 哈希、原生币金额、成功回执及其 `TokenCreated` 日志，并要求至少三次确认。确认记录中的 `launchIntent` 与收款规则一致时，后台才会处理该归集地址。

Flap 的公开 Portal 地址为 `0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0`。实现地址、克隆字节码和发行 ABI 见项目代码。[Ring 发行编码](../public/js/flap.js) · [Flap 开发文档](https://docs.flap.sh/en/flap/v2/developers/bonding-curve/launch-tokens)

## 税款、Gas 与可支付净额

Flap 按已签署的营销分成把报价资产发给该币的归集地址。Ring 运营的服务持有派生归集密钥，发币人和收款人各自的个人钱包由本人管理。

| 环节 | 实现 |
| --- | --- |
| 资产发现 | BNB 使用固定的原生资产标识。BEP-20 按 1Click 目录的 BSC 合约地址匹配，过滤已弃用的别名。 |
| 首笔 Gas | BNB 池留出转账费用。BEP-20 池另行确认 0.0001 BNB 到对应归集地址，供首次代币转出使用。 |
| 询价 | 指定来源资产、目的资产、原始整数数量、目的收款地址和退款地址。桥报价必须匹配请求，且满足最低到账与期限。 |
| 换汇 | 常规批次从 BSC 报价资产换为 Base 原生 USDC。必要时先用该币分成补充 Base ETH 或 BSC BNB。常规报价的成本上限为 3%，小额补 Gas 为 15%。 |
| 创建订单 | 归集地址可用 Base USDC 至少为 10 USDC 且有足够 ETH 时，调用 Peer 的 `sell.prepare`，指定 `platform: "xmoney"`、`currency: "USD"`、`payee` 为已绑定用户名。 |
| 合约校验 | 后端核对 Base 链、USDC、受信的 Peer 托管合约、精确授权额度、存款金额、收款人哈希、付款方式及币种，再由归集账户签名。 |
| 美元到账 | Peer 买家向收款人的 X Money 付款并提交凭证。Ring 按已履约、带付款编号和实际美元金额的凭证记账，以美分保存累计值。 |

Base 原生 USDC 合约为 `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`，精度为 6。归集钱包同时在 BSC 和 Base 使用相同的 EVM 地址。链上稳定币余额、Peer 托管金额和收款人的美元到账额分别展示。[Peer SDK](https://www.npmjs.com/package/@zkp2p/sdk) · [NEAR Intents 1Click](https://docs.near-intents.org/)

## 重启、退款与账号更名

结算进程使用独占的 SQLite 锁。准备广播时，先保存已签名交易及哈希。进程恢复后先按该哈希查询回执，必要时重发原交易。已签的跨链报价过期且链上状态未明确时，保持待核对状态。

| 状态 | 下一步依据 |
| --- | --- |
| `idle` | 查询余额、Gas 和收款身份。低于阈值继续归集。 |
| `transactions` | 按顺序核对每笔授权、存款、桥转账或可执行撤回的回执。 |
| `bridging` | 以报价存款地址查询 1Click。成功后读取余额，退款后延迟重试，异常转入核对。 |
| `awaiting-buyer`、`matched`、`delivering` | 通过 Peer 存款编号跟踪待接单、匹配和分批付款。 |
| `delivered`、`returned` | 记录交付或退款，继续核对缺失的付款凭证。同一付款编号在同一笔订单的汇总中只计算一次。 |

系统在新的挂单及相关重发前核对固定 X ID。用户名被另一账号占用时会暂停新付款，有可撤回余额且 Peer 允许时尝试撤回。已经被买家接下的订单依照 Peer 的履约状态处理。身份查询中断会延迟处理。

页面关闭后，后台可用广播提示或 Portal 日志恢复未登记的创建交易。运营恢复时保留原账本、私有种子和已签交易记录，以免丢失原地址或重复处理。[结算调度与记账](../payout-worker.mjs) · [备份与恢复](operations.md)
