# 部署、验证与恢复

服务需要 Node.js 22.13 或更新版本、npm 和 curl。浏览器直接加载仓库内的 ES 模块，无需编译前端。运行时需要能访问 BSC RPC、Flap 及相应功能的外部提供商。

## 从源码启动本地预览

```sh
git clone https://github.com/RINGBSC/RINGBSC.git Ring
cd Ring
npm ci --ignore-scripts --no-audit --no-fund
npm test
node scripts/init-payouts.mjs
npm start
```

打开 `http://127.0.0.1:4388/app/launch`。macOS 也可运行根目录的 `Start.command`。初次初始化会生成权限为 0600 的独立结算种子。再次初始化会校验已有文件。已有归集记录时，服务会检查密钥指纹。

本地默认使用 `preview`。可以在发币表单填写测试草稿、查看 X Money 配置及收款地址。桌面回归可验证以下场景。

1. 输入格式错误的 X 用户名，确认表单给出校验提示。
2. 在税费代币设置 25% X 分成，其他销毁与 LP 份额为零时，核对持有人份额为 75%。切换收款方式并刷新页面，检查草稿。
3. 在签名前的只读模拟中，核对预计代币地址、Flap 调用、分配比例和归集地址。
4. 执行 `npm test`。测试使用临时或内存 SQLite 和测试身份，覆盖发行确认、BEP-20 Gas、Peer 计划校验、重启重试、部分成交及凭证去重。链上付款与美元到账是部署后的独立事件。

仓库还提供两项可复现的专项验收。在仓库根目录安装应用依赖后，安装独立的 QA 依赖。桌面脚本需要已安装的 Chrome 和正在运行的本地 Ring，使用 1440 × 1000 窗口、浏览器内接口样本和模拟钱包。EVM 脚本在内存中生成账户、签名、广播并核对回执，可独立运行。

```sh
npm --prefix qa ci --ignore-scripts --no-audit --no-fund
npm --prefix qa run test:evm
RING_QA_ORIGIN=http://127.0.0.1:4388 npm --prefix qa run test:desktop
```

## Linux 服务示例

[systemd 单元](../deploy/ring.service) 和[环境变量示例](../deploy/ring.env.example) 使用通用目录。以下命令供自建实例使用，使用 Bash 和 GNU coreutils。先安装 Node.js 和 curl，确认 `/usr/bin/node` 与实际 Node 路径一致，再在干净的仓库检出目录执行。

```bash
set -euo pipefail
getent passwd ring >/dev/null || sudo useradd --system --user-group --home-dir /var/lib/ring --shell /usr/sbin/nologin ring
sudo install -d -m 0755 /opt/ring/releases
sudo install -d -m 0700 -o ring -g ring /var/lib/ring
sudo install -d -m 0750 -o root -g ring /etc/ring

release=$(git rev-parse HEAD)
candidate="/opt/ring/releases/$release"
sudo mkdir "$candidate"
git archive HEAD | sudo tar -x -C "$candidate"
sudo chown -R ring:ring "$candidate"
(cd "$candidate" && sudo -u ring env HOME=/var/lib/ring npm ci --ignore-scripts --no-audit --no-fund && sudo -u ring npm test)
sudo chown -R root:root "$candidate"
sudo ln -sfn "$candidate" /opt/ring/current.next
sudo mv -Tf /opt/ring/current.next /opt/ring/current
```

首次部署时安装服务和私有配置，再生成持久密钥。以后更新沿用已有配置、密钥和状态目录。

```bash
set -euo pipefail
sudo install -m 0644 deploy/ring.service /etc/systemd/system/ring.service
sudo install -m 0640 -o root -g ring deploy/ring.env.example /etc/ring/ring.env
sudo -u ring env RING_STATE_DIR=/var/lib/ring /usr/bin/node /opt/ring/current/scripts/init-payouts.mjs
sudo systemctl daemon-reload
sudo systemctl enable --now ring.service
curl -fsS http://127.0.0.1:4388/api/xmoney/config
```

公网入口使用自己的 HTTPS 域名。将私有配置中的 `RING_PUBLIC_ORIGIN` 设为完整 HTTPS 来源，重启后让反向代理保留该 Host，并正确传递来访协议。应用监听回环地址。使用出站隧道时让公网 DNS 指向代理入口，源站证书须匹配代理设置的回源主机名。启用应用内 TLS 时同时配置证书和私钥，并由代理校验证书。上述示例使用代理终止 TLS。

## 配置表

| 环境变量 | 用途 |
| --- | --- |
| `PORT`、`RING_PUBLIC_ORIGIN` | 本地监听端口、允许的公网 HTTPS 来源。 |
| `RING_STATE_DIR` | SQLite、结算任务独占锁和默认密钥目录。默认位于源码根的 `runtime/`。 |
| `RING_TOKEN_ADDRESS` | 指定官网展示的项目币地址。若 `ring.config.json` 的 `projectToken` 为 `null`，官网暂停展示。其余情况下优先使用此环境变量。 |
| `RING_BSC_RPC`、`RING_LOGS_RPC` | BSC 常规 RPC 和支持 `eth_getLogs` 的日志 RPC。 |
| `RING_BASE_RPC` | Base 上 USDC、Gas、Peer 交易与回执的 RPC。 |
| `RING_PAYOUT_MODE` | `preview` 预览收款规则，`live` 启动真实结算，`off` 关闭 X Money 入口并停止后台结算。 |
| `RING_PAYOUT_SEED_FILE` | 现有服务专用的持久种子文件，默认取状态目录下的 `payout-keys/settlement.seed`。 |
| `RING_X_BEARER` | 可选的官方 X 只读 API 凭据，缺省时使用公开用户名解析。 |
| `RING_ONECLICK_TOKEN` | 可选的 1Click 凭据。 |
| `RING_TLS_CERT`、`RING_TLS_KEY` | 应用内 HTTPS 所用的证书及私钥路径。两项配套配置。 |

## 启用结算与验收

先在预览模式核对首页、发币页、跨链页、`/api/market`、`/api/xmoney/config`，以及使用计划支持的报价资产所做的询价。核对部署版本、持久种子备份和待处理队列后，把私有配置中的 `RING_PAYOUT_MODE` 调整为 `live` 并重启服务。在公网域名读取配置，应看到 `enabled: true`、`preview: false` 和 `thresholdUSDC: 10`。

同一份状态目录同时只运行一个结算进程。恢复已有实例时，后台会继续符合条件的旧任务。Ring 站内发行按已确认的发行意图激活。Flap 官网发行的项目币由服务核对最终回执、指定发行人、链上收税合约及绑定的 X 账号后激活。

BSC 主网合约参数收录在 `ring.config.json` 的 `taxCollector`。生产服务首次读取时核对链 ID、运行字节码哈希、发行人和固定归集地址。检查 `GET /api/collector/status` 中的 `live` 和 `verified` 均为 `true`。`route` 在发行绑定最终确认后才出现。使用锁定的 Solidity 编译器 0.8.39、Paris EVM 和 200 次优化运行可复核源码。在项目目录安装 QA 依赖后运行 `npm --prefix qa run test:collector`，即可在隔离链检验接税、绑定和公开结算。

## 备份、升级与故障处理

- **备份。** 冷备份时停止服务，将整个状态目录、单独放置的种子和私有配置存入加密备份，再启动服务。在线备份 SQLite 应使用其备份接口。保留与账本配套的原始种子，以及恢复所需的受控访问权限。
- **升级。** 在独立版本目录安装锁定依赖并执行回归，记下当前版本，再切换 `current` 并重启。检查钱包复核页、带时间戳的行情、X Money 配置及待处理任务。发生故障时，核对数据库兼容性后将代码切回上一版本。保留已广播交易对应的最新账本。
- **恢复。** 将成对备份交给服务用户，先以预览模式校验指纹、发行记录和订单。核对未决交易哈希、链上回执、桥状态及 Peer 存款编号后恢复 `live`。两份实例使用同一个种子和各自的数据库副本签名会造成并发风险。
- **Gas 或路由不足。** 在代币详情检查归集资产、BSC Gas 和 Base USDC。BEP-20 首次 Gas 可从详情页补充。额度、最低到账或成本条件不满足时，后台会等待后续可用报价。
- **已签报价过期。** 从私有账本读取该笔哈希，核对 BSC nonce、回执、1Click 存款状态和退款。确认资金去向前保留原始交易记录。
- **美元金额核验。** 用 Peer 存款编号查看匹配、分批付款及退款。对账采用已证明的实际美元金额和付款编号。单纯的桥成功、USDC 授权或买家接单都还不能确认美元到账。
