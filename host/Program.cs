using System.Drawing;
using System.IO;
using System.Text.Json;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AkmtStudioHost;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new MainForm());
    }
}

internal sealed class MainForm : Form
{
    private readonly WebView2 _webView = new() { Dock = DockStyle.Fill };
    private readonly MenuStrip _menuStrip = new();
    private string _lang = "zh";

    public MainForm()
    {
        Text = "明日方舟模板制作器 — AKMT Studio (WebView2 轻量版)";
        Width = 1460;
        Height = 920;
        MinimumSize = new Size(1024, 680);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(17, 19, 24);

        try
        {
            var exeIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            if (exeIcon != null) Icon = exeIcon;
        }
        catch { }

        BuildChineseMenu("zh");
        Controls.Add(_webView);
        Controls.Add(_menuStrip);
        MainMenuStrip = _menuStrip;

        Load += async (_, _) => await InitWebViewAsync();
    }

    private void SendMenuAction(string action)
    {
        if (_webView.CoreWebView2 == null) return;
        var jsonAction = JsonSerializer.Serialize(action);
        _ = _webView.CoreWebView2.ExecuteScriptAsync($"window.__akmtDispatchMenuAction && window.__akmtDispatchMenuAction({jsonAction});");
    }

    private void BuildChineseMenu(string lang)
    {
        _lang = lang == "en" ? "en" : "zh";
        bool en = _lang == "en";
        Text = en
            ? "AKMT Vector Studio — Arknights Vector & Merch Studio (WebView2)"
            : "明日方舟模板制作器 — AKMT Studio (WebView2 轻量版)";
        _menuStrip.Items.Clear();

        ToolStripMenuItem Item(string zh, string enText, string? action = null, Action? click = null, Keys shortcut = Keys.None)
        {
            var mi = new ToolStripMenuItem(en ? enText : zh);
            if (shortcut != Keys.None) mi.ShortcutKeys = shortcut;
            if (click != null) mi.Click += (_, _) => click();
            else if (action != null) mi.Click += (_, _) => SendMenuAction(action);
            return mi;
        }

        var fileMenu = new ToolStripMenuItem(en ? "File" : "文件");
        fileMenu.DropDownItems.Add(Item("新建空白画板...", "New Blank Artboard...", "new-artboard"));
        fileMenu.DropDownItems.Add(new ToolStripSeparator());
        fileMenu.DropDownItems.Add(Item("导入主 / 正面 PSD...", "Import Main / Front PSD...", "import-main-psd"));
        fileMenu.DropDownItems.Add(Item("另附背面 PSD...", "Import Back PSD...", "import-back-psd"));
        fileMenu.DropDownItems.Add(Item("导入矢量文件 (.ai / .svg / .pdf)...", "Import Vector (.ai / .svg / .pdf)...", "import-vector"));
        fileMenu.DropDownItems.Add(new ToolStripSeparator());
        fileMenu.DropDownItems.Add(Item("导出 .akmt 模板包...", "Export .akmt Package...", "export-akmt"));
        fileMenu.DropDownItems.Add(Item("导出矢量 SVG...", "Export SVG...", "export-svg"));
        fileMenu.DropDownItems.Add(Item("导出高清 PNG...", "Export HD PNG...", "export-png"));
        fileMenu.DropDownItems.Add(new ToolStripSeparator());
        fileMenu.DropDownItems.Add(Item("重新载入", "Reload", click: () => _webView.CoreWebView2?.Reload()));
        fileMenu.DropDownItems.Add(Item("退出", "Exit", click: () => Close()));

        var editMenu = new ToolStripMenuItem(en ? "Edit" : "编辑");
        editMenu.DropDownItems.Add(Item("撤销 (Ctrl+Z)", "Undo (Ctrl+Z)", "undo"));
        editMenu.DropDownItems.Add(Item("恢复 (Ctrl+Y)", "Redo (Ctrl+Y)", "redo"));
        editMenu.DropDownItems.Add(new ToolStripSeparator());
        editMenu.DropDownItems.Add(Item("复制所选对象 (Ctrl+C)", "Copy (Ctrl+C)", "vec-copy"));
        editMenu.DropDownItems.Add(Item("粘贴对象 (Ctrl+V)", "Paste (Ctrl+V)", "vec-paste"));
        editMenu.DropDownItems.Add(Item("原位再制 (Ctrl+D)", "Duplicate (Ctrl+D)", "vec-duplicate"));
        editMenu.DropDownItems.Add(Item("删除所选 (Del)", "Delete (Del)", "vec-delete"));

        var objMenu = new ToolStripMenuItem(en ? "Object" : "对象");
        objMenu.DropDownItems.Add(Item("编组 (Ctrl+G)", "Group (Ctrl+G)", "vec-group"));
        objMenu.DropDownItems.Add(Item("取消编组 (Ctrl+Shift+G)", "Ungroup (Ctrl+Shift+G)", "vec-ungroup"));
        objMenu.DropDownItems.Add(new ToolStripSeparator());
        objMenu.DropDownItems.Add(Item("上移一层", "Bring Forward", "vec-bring-forward"));
        objMenu.DropDownItems.Add(Item("下移一层", "Send Backward", "vec-send-backward"));
        objMenu.DropDownItems.Add(Item("置于顶层", "Bring to Front", "vec-bring-front"));
        objMenu.DropDownItems.Add(Item("置于底层", "Send to Back", "vec-send-back"));
        objMenu.DropDownItems.Add(new ToolStripSeparator());
        objMenu.DropDownItems.Add(Item("转为可编辑路径", "Convert to Path", "vec-convert-path"));

        var viewMenu = new ToolStripMenuItem(en ? "View" : "视图");
        viewMenu.DropDownItems.Add(Item("适应画布 (Ctrl+0)", "Fit Canvas (Ctrl+0)", "zoom-fit"));
        viewMenu.DropDownItems.Add(Item("实际像素 100% (Ctrl+1)", "Actual Pixels 100% (Ctrl+1)", "zoom-100"));
        viewMenu.DropDownItems.Add(Item("放大画布 (Ctrl++)", "Zoom In (Ctrl++)", "zoom-in"));
        viewMenu.DropDownItems.Add(Item("缩小画布 (Ctrl+-)", "Zoom Out (Ctrl+-)", "zoom-out"));
        viewMenu.DropDownItems.Add(new ToolStripSeparator());
        viewMenu.DropDownItems.Add(Item("显示 / 隐藏标尺 (Ctrl+R)", "Toggle Rulers (Ctrl+R)", "toggle-rulers"));
        viewMenu.DropDownItems.Add(Item("显示 / 隐藏网格 (Ctrl+')", "Toggle Grid (Ctrl+')", "toggle-grid"));
        viewMenu.DropDownItems.Add(Item("开关智能参考线 (Ctrl+U)", "Toggle Smart Guides (Ctrl+U)", "toggle-smart-guides"));
        viewMenu.DropDownItems.Add(new ToolStripSeparator());
        viewMenu.DropDownItems.Add(Item("开发者工具 (F12)", "DevTools (F12)", click: () => _webView.CoreWebView2?.OpenDevToolsWindow()));

        var helpMenu = new ToolStripMenuItem(en ? "Help" : "帮助");
        helpMenu.DropDownItems.Add(Item("关于 AKMT Studio (WebView2 轻量版)", "About AKMT Vector Studio", click: () =>
        {
            MessageBox.Show(
                this,
                en
                    ? "AKMT Vector Studio — Arknights Vector & Merch Template Studio\nWebView2 Lightweight Desktop Edition (.NET 8 + Edge WebView2)\n\nIncludes Illustrator-style vector editing, PSD/AI .akmt authoring, built-in 4-template Merch Generator & 3D acrylic preview."
                    : "AKMT Vector Studio — 明日方舟矢量编辑与周边模板制作器\nWebView2 轻量原生版（.NET 8 + Windows Edge WebView2）\n\n内置类 Illustrator 矢量编辑、PSD/AI 模板制作、以及精简版 4 套周边生成器（内存条 / 精一 / 精二 / 精英干员）与 3D 亚克力实时预览。",
                en ? "About" : "关于",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information
            );
        }));

        _menuStrip.Items.AddRange(new ToolStripItem[] { fileMenu, editMenu, objMenu, viewMenu, helpMenu });
    }

    private async Task InitWebViewAsync()
    {
        try
        {
            var userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "AKMT-Vector-Studio-WebView2"
            );
            Directory.CreateDirectory(userDataDir);

            var options = new CoreWebView2EnvironmentOptions("--js-flags=--max-old-space-size=8192");
            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir, options);
            await _webView.EnsureCoreWebView2Async(env);

            var core = _webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;

            var distDir = Path.Combine(AppContext.BaseDirectory, "dist");
            if (!Directory.Exists(distDir))
            {
                var fallbackDist = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "dist"));
                if (Directory.Exists(fallbackDist)) distDir = fallbackDist;
            }

            core.SetVirtualHostNameToFolderMapping(
                "akmt.studio.local",
                distDir,
                CoreWebView2HostResourceAccessKind.Allow
            );

            // Inject window.akmtDesktop bridge matching the Electron preload API 1:1
            const string bridgeScript = @"
(() => {
  const pending = new Map();
  let nextId = 1;
  const menuListeners = new Set();

  window.__akmtDispatchMenuAction = (action) => {
    for (const cb of menuListeners) {
      try { cb(action); } catch {}
    }
  };

  window.chrome.webview.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'response' && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error));
      else resolve(msg.result);
    }
  });

  function bytesToBase64(u8) {
    const CHUNK = 0x8000;
    let bin = '';
    for (let i = 0; i < u8.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  }

  function invokeHost(cmd, payload) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      window.chrome.webview.postMessage({ id, cmd, payload });
    });
  }

  window.akmtDesktop = {
    isDesktop: true,
    saveAkmtFile: (defaultName, bytes) =>
      invokeHost('saveFile', {
        title: '保存 .akmt 模板包',
        defaultName: defaultName || 'custom-template.akmt',
        filters: [
          { name: '明日方舟周边模板包 (*.akmt)', extensions: ['akmt'] },
          { name: 'ZIP 压缩包 (*.zip)', extensions: ['zip'] },
        ],
        base64: bytesToBase64(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)),
      }),
    saveGenericFile: ({ title, defaultName, filters, bytes }) =>
      invokeHost('saveFile', {
        title: title || '导出文件',
        defaultName: defaultName || 'export.svg',
        filters: filters || [{ name: '所有文件', extensions: ['*'] }],
        base64: bytesToBase64(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)),
      }),
    setLanguage: (lang) => {
      window.chrome.webview.postMessage({ id: 0, cmd: 'setLanguage', payload: { lang } });
    },
    onMenuAction: (cb) => {
      menuListeners.add(cb);
      return () => menuListeners.delete(cb);
    },
  };
})();
";
            await core.AddScriptToExecuteOnDocumentCreatedAsync(bridgeScript);
            core.WebMessageReceived += OnWebMessageReceived;

            var devUrl = Environment.GetEnvironmentVariable("AKMT_DEV_URL");
            core.Navigate(!string.IsNullOrWhiteSpace(devUrl) ? devUrl : "https://akmt.studio.local/index.html");
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                this,
                $"WebView2 初始化失败：{ex.Message}\n\n请确认系统已安装 Microsoft Edge WebView2 Runtime。",
                "启动错误",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
        }
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var root = doc.RootElement;
            var id = root.GetProperty("id").GetInt32();
            var cmd = root.GetProperty("cmd").GetString();
            var payload = root.GetProperty("payload");

            if (cmd == "setLanguage")
            {
                var lang = payload.TryGetProperty("lang", out var lEl) ? (lEl.GetString() ?? "zh") : "zh";
                BeginInvoke(() => BuildChineseMenu(lang));
                return;
            }

            if (cmd == "saveFile")
            {
                var title = payload.TryGetProperty("title", out var tEl) ? tEl.GetString() : "保存文件";
                var defaultName = payload.TryGetProperty("defaultName", out var dEl) ? dEl.GetString() : "output.akmt";
                var base64 = payload.GetProperty("base64").GetString() ?? "";

                var filterParts = new List<string>();
                if (payload.TryGetProperty("filters", out var fArr) && fArr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var f in fArr.EnumerateArray())
                    {
                        var name = f.GetProperty("name").GetString() ?? "文件";
                        var exts = f.GetProperty("extensions").EnumerateArray()
                            .Select(x => "*." + (x.GetString() ?? "*").TrimStart('.', '*'))
                            .ToArray();
                        filterParts.Add($"{name}|{string.Join(";", exts)}");
                    }
                }

                using var dlg = new SaveFileDialog
                {
                    Title = title ?? "保存文件",
                    FileName = defaultName ?? "output.akmt",
                    Filter = filterParts.Count > 0 ? string.Join("|", filterParts) : "所有文件 (*.*)|*.*",
                    OverwritePrompt = true,
                };

                object result;
                if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.FileName))
                {
                    var bytes = Convert.FromBase64String(base64);
                    File.WriteAllBytes(dlg.FileName, bytes);
                    result = new { saved = true, filePath = dlg.FileName };
                }
                else
                {
                    result = new { saved = false };
                }

                var resp = JsonSerializer.Serialize(new { type = "response", id, result });
                _webView.CoreWebView2.PostWebMessageAsJson(resp);
            }
        }
        catch (Exception ex)
        {
            try
            {
                using var doc = JsonDocument.Parse(e.WebMessageAsJson);
                var id = doc.RootElement.GetProperty("id").GetInt32();
                var resp = JsonSerializer.Serialize(new { type = "response", id, error = ex.Message });
                _webView.CoreWebView2.PostWebMessageAsJson(resp);
            }
            catch { }
        }
    }
}
