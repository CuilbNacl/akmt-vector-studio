<p align="center">
  <img src="assets/app-icon.png" width="128" height="128" alt="AKMT Vector Studio Icon" />
</p>

<p align="center">
  <a href="README.md">简体中文</a> | <strong>English</strong>
</p>

<h1 align="center">AKMT Vector Studio (Arknights Vector Editor & Template Studio v2.1)</h1>

<p align="center">
  A lightweight Windows native desktop suite (<strong>.NET 8 + Microsoft Edge WebView2</strong>) combining an <strong>Adobe Illustrator-like Vector Editor</strong>, a <strong>PSD / AI → <code>.akmt</code> Template Studio</strong>, and a <strong>Built-in Arknights Merch Generator (Lite · 4 Built-in Templates + 3D Acrylic Preview)</strong> — now with live <strong>ZH / EN bilingual UI</strong>.
</p>

---

## Download & Run (Windows 10 / 11 x64)

1. Go to the **[Releases page](https://github.com/CuilbNacl/akmt-vector-studio/releases)** and download `明日方舟模板制作器-桌面版-v2.1-win-x64.zip` (self-contained `.NET 8` runtime bundled — **no extra runtime installation needed**, uses Windows built-in Edge WebView2).
2. **Extract ALL files** from the ZIP to a regular folder (keep `明日方舟模板制作器.exe` next to the `dist/` folder), then double-click `明日方舟模板制作器.exe` to launch.
3. Click **`EN` / `中`** in the top toolbar anytime to live-switch the entire UI and native Windows menu bar between English and Chinese.
4. **Windows SmartScreen notice**: Because this open-source community tool is not signed with a commercial certificate, if Windows shows *"Windows protected your PC"* on first launch, click **"More info" → "Run anyway"**.

> Looking for the pure Web / Portable browser edition? Check out our sister repository 👉 **[arknights-merch-generator](https://github.com/CuilbNacl/arknights-merch-generator)** (includes instant GitHub Pages online access).

---

## Key Features

### 1. Adobe Illustrator-Style Desktop Vector Editor
- **Full 14-Tool Vector Toolbar**: Selection `(V)`, Direct Selection `(A)`, Bezier Pen `(P)`, Rectangle `(M)`, Ellipse `(L)`, Polygon/Star `(Y)`, Line `(\)`, Type `(T)`, Interactive Gradient `(G)`, Eyedropper `(I)`, Smart Object Vector Picker `(S)`, Slice/Cutout `(K)`, Hand `(H)`, Zoom `(Z)`.
- **Precision Paths & Pathfinder**: de Casteljau curve point insertion, smooth/corner anchor conversion, Pathfinder boolean ops (Unite / Minus Front / Intersect / Exclude), smart snapping guides, align & distribute, right-click context menu, rulers/grid, and SVG / HD PNG export.
- **Smooth 60–120 FPS Dual-Canvas Engine**: 3-tier offscreen canvas cache + crisp native-DPR interaction overlay, cursor-anchored `Alt + Wheel` zoom, and `Space + Drag` pan.

### 2. PSD / AI → `.akmt` Template Studio
- **8/16-bit Multi-Layer PSD & Embedded `.ai` Smart Object Parsing**:
  - Directly parses PDF `/Shading` multi-stop gradients and Illustrator `AIPrivateData` real font family, weight, width, and dual-size Alter subtitle styling.
  - Built-in 1D barcode scanner & click-cluster picker (Code 128 / Code 39, adaptive & stretch modes).
  - Floating **Live Template Test Drawer** to preview long operator names, Alter subtitles, and color themes without overwriting template defaults.
  - One-click **"Send to Generator"** button in the header to test your template live in the built-in generator immediately.

### 3. Built-in Arknights Merch Generator (Lite · 4 Default Templates)
- Lossless top workspace switcher **`[ Vector & Template Studio | Merch Generator ]`** with shared Light/Dark theme, live **`EN / 中`** language toggle, and persistent state.
- Includes 4 built-in 600 DPI templates (**RAM Stick**, **Pass · E1**, **Pass · E2**, **Pass · Elite**) plus external `.akmt` template package import.
- Full **2D Front/Back real-time preview, E2 Pen Cutout Studio, Three.js 3D Acrylic preview, 6-Layer Print Check, and 600 DPI layered PSD / PNG export**.

---

## Changelog (v2.1 · 2026-12-13)

- **Live ZH / EN Bilingual UI**: Added one-click `EN / 中` switcher in both Vector Studio and Built-in Merch Generator, synced with the native Windows `.NET 8` menu bar (`File / Edit / Object / View / Help`) and window title, persisted automatically across launches.
- **Bilingual Docs & Guide**: Added `README_EN.md` and bilingual `使用说明.txt` in the release package.

---

## Build from Source (Developers)

Prerequisites: Node.js 20+, .NET 8.0 SDK (Windows).

```powershell
# 1. Install frontend dependencies and build dist/
npm install
npm run build:web

# 2. Publish self-contained single-file WebView2 desktop host
cd host
dotnet publish -c Release -r win-x64 --self-contained true `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true `
  -p:EnableCompressionInSingleFile=true -o ..\release-standalone

# 3. Copy dist/ into the publish output folder
Copy-Item ..\dist ..\release-standalone\dist -Recurse -Force
```

---

## Copyright & Disclaimer

1. All *Arknights*-related lore, faction emblems, class icons, and decorative template elements belong to **Hypergryph**.
2. This tool is strictly for personal hobby, study, and **non-commercial self-printing**. **Commercial use, paid commissions, reselling, or repackaging for profit is strictly prohibited.**
3. When using third-party fanart or external assets, please obtain permission from the original artists. Users assume full responsibility for any copyright infringement.

## AI Assistance Disclosure

1. Portions of the source code and UI design were developed with AI assistance and verified through hands-on testing by the author.
2. Built-in class and faction assets originate from official resources and **do not contain AI-generated character illustrations**.
