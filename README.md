# 三人斗地主 · WebRTC P2P 联机版

零构建、纯静态部署的三人斗地主网页版，支持 **WebRTC 实时联机**、**自定义 TURN 服务器**、**人机 AI 补位**，可直接通过 GitHub Pages 运行。

## 功能特性
- **完整三人斗地主规则**：叫分（1/2/3 分）、底牌归地主、全套牌型（单张、对子、三张、三带一/二、顺子、连对、飞机不带/带单/带对、四带二单/两对、炸弹、王炸）、炸弹翻倍、春天/反春天判定。
- **WebRTC P2P 联机（星型权威拓扑）**：房主作为权威裁判分发脱敏手牌状态，防止手牌泄露；支持一键复制邀请链接（`?room=DDZ-XXXX`）。
- **TURN / ICE 服务器支持**：
  - 永久配置：直接编辑 [`js/config.js`](js/config.js) 中的 `DEFAULT_ICE_SERVERS`。
  - 临时配置：点击页面右上角 `⚙️ TURN` 按钮，支持填入 TURN URL、Username、Credential 以及开启“仅 TURN 中继”连通性测试。
  - 状态指示：顶部 `ICE` 徽章会自动检测当前连接是否走了 `TURN 中继`、`P2P (STUN)` 或 `局域网直连`。
- **AI 补位与单机练手**：不足 3 人时房主可一键用 AI 补齐空位，也支持直接单机人机练手；对局中玩家掉线自动由 AI 托管。
- **顺手交互**：支持鼠标拖拽多选牌、智能“提示”轮循、Web Audio API 音效与快捷聊天。

## 开启 GitHub Pages 部署
本项目无需编译打包，直接发布根目录即可：
1. 打开仓库 **Settings → Pages**。
2. 在 **Build and deployment → Source** 选择 **Deploy from a branch**。
3. Branch 选择 **`main`**、目录选择 **`/ (root)`**，点击 **Save**。
4. 等待约 1 分钟即可访问：`https://konicchan.github.io/doudizhu-webrtc/`
