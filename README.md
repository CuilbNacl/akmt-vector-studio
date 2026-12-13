<p align="center">
  <img src="assets/app-icon.png" width="128" height="128" alt="AKMT Vector Studio Icon" />
</p>

<p align="center">
  <strong>简体中文</strong> | <a href="README_EN.md">English</a>
</p>

<h1 align="center">AKMT Vector Studio（明日方舟矢量编辑与模板制作器 v2.1）</h1>

<p align="center">
  集 <strong>类 Adobe Illustrator 桌面矢量编辑器</strong>、<strong>PSD / AI → <code>.akmt</code> 模板制作器</strong> 与 <strong>内置明日方舟周边生成器（精简版 4 套默认模板 + 3D 亚克力预览）</strong> 于一体的 Windows 轻量原生桌面套件（.NET 8 + Edge WebView2）。
</p>

---

## 下载与运行（Windows 10 / 11 x64）

1. 前往 **[Releases 页面](https://github.com/CuilbNacl/akmt-vector-studio/releases)** 下载最新压缩包 `明日方舟模板制作器-桌面版-v2.1-win-x64.zip`（已内置独立 `.NET 8` 运行时，**无需额外安装环境**，系统自带 Edge WebView2 即可运行）。
2. 将压缩包**完整解压**到任意文件夹（保持 `明日方舟模板制作器.exe` 与同目录 `dist/` 文件夹在一起），双击 `明日方舟模板制作器.exe` 即可启动；顶部工具栏点击 **`EN / 中`** 可一键实时切换中英双语界面（含原生菜单栏）。
3. **关于 Windows SmartScreen 提示**：由于开源个人工具未购买商业代码签名证书，首次运行若弹出「Windows 已保护你的电脑」，点击 **「更多信息」→「仍要运行」** 即可。

> 若仅需纯网页版 / 浏览器离线便携版生成器，也可访问姊妹项目 👉 **[arknights-merch-generator](https://github.com/CuilbNacl/arknights-merch-generator)**（含在线 GitHub Pages 免下载体验）。

---

## 核心功能一览

### 1. 类 Adobe Illustrator 桌面矢量编辑器
- **14 款完整工具栏**：选择 `(V)`、直接选择锚点 `(A)`、贝塞尔钢笔 `(P)`、矩形 `(M)`、椭圆 `(L)`、多边形/星形 `(Y)`、直线 `(\)`、文字 `(T)`、交互渐变 `(G)`、吸管 `(I)`、智能对象点选 `(S)`、框选切片 `(K)`、抓手 `(H)`、缩放 `(Z)`。
- **精准路径与布尔运算**：支持 de Casteljau 曲线插点、锚点平滑/尖角切换、路径查找器（联集 / 减去 / 交集 / 差集）、智能参考线吸附、对齐分布、画布右键菜单、双语标尺网格与 SVG / 高清 PNG 导出。
- **流畅 60–120 FPS 双画布渲染**：三层离屏缓存 + 独立原生 DPR 交互叠层，支持 `Alt + 滚轮` 指针锚定缩放与 `Space + 拖拽` 平移。

### 2. PSD / AI 模板制作器（导出 `.akmt` 模板包）
- **稳吃 8/16-bit 多层 PSD 与内嵌 `.ai` 矢量智能对象**：
  - 直接解析 PDF `/Shading` 数学多色标渐变与 Illustrator `AIPrivateData` 真实字体/字重/字宽/异格双字号后缀；
  - 支持高精度 1D 条形码自动扫描与点选聚拢（支持 Code 128 / Code 39，自适应与拉伸双模式）；
  - 支持「模板实时试填预览」悬浮抽屉（不改动默认参数即可测试超长干员名、异格后缀与换色效果）；
  - 顶部一键 **「发送到生成器」**，无需先存盘再导入即可直接在内置生成器中上传立绘试做与 3D 预览。

### 3. 内置明日方舟周边生成器（精简版 4 套默认模板）
- 顶部 **`[ 矢量与模板制作 | 内置周边生成器 ]`** 一键无损切换（共享暗色/亮色主题，双边状态常驻不丢失）。
- 内置 **内存条、通行证·精一、通行证·精二、通行证·精英干员** 4 套 600 DPI 默认模板，以及外部 `.akmt` 模板包导入管理。
- 完整保留 **2D 正反面实时预览、精二钢笔抠图工作台、Three.js 3D 亚克力实时预览、印刷 6 层检查与 600 DPI 分层 PSD / PNG 一键导出**。

---

## 从源码构建（开发者）

前置要求：Node.js 20+、.NET 8.0 SDK（Windows）。

```powershell
# 1. 安装前端依赖并编译 dist/
npm install
npm run build:web

# 2. 发布独立自包含版 WebView2 桌面壳
cd host
dotnet publish -c Release -r win-x64 --self-contained true `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true `
  -p:EnableCompressionInSingleFile=true -o ..\release-standalone

# 3. 拷贝 dist/ 到发布目录
Copy-Item ..\dist ..\release-standalone\dist -Recurse -Force
```

---

## 版权与免责声明

1. 本工具所涉及的《明日方舟》相关设定、阵营标识、职业图标及模板装饰元素等素材均源自**鹰角网络（Hypergryph）**官方，相关知识产权与版权归鹰角网络及其原版权方所有。
2. 本工具仅供个人兴趣交流、学习与**非盈利性质的自用自印**，**严禁用于任何形式的商业用途、盈利性售卖、代印接单或二次打包倒卖**。
3. 使用本工具制作模板或生成成品时，如涉及第三方画师 / 同人素材，请自行取得原作者授权；因违规商用或侵权行为产生的一切责任均由使用者自行承担。

## AI 辅助声明

1. 本工具的程序代码与界面设计包含 AI 工具的辅助参与，并经作者实测与审核确认后发布。
2. 内置模板所使用的职业与阵营图标等素材均来自官方原图，**不包含 AI 生成的二创立绘**。
