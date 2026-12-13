import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eye, Link2, RotateCw, Upload } from 'lucide-react';
import {
  Acrylic3DStudio,
  BACKDROP_MAX_MM,
  BACKDROP_MIN_MM,
  CameraPreset3D,
  DEFAULT_BACKDROP_MM,
  Layout3DMode,
  loadTopoBgImage,
  renderPosterBackgroundCanvas,
} from '../engine/acrylic3d';
import {
  ExternalTemplateRuntimeState,
  LoadedExternalTemplate,
} from '../engine/akmtTypes';
import { renderBackUnmirrored, renderPrintLayers } from '../engine/compositor';
import { renderExternalPrintBundle } from '../engine/declarativeCompositor';
import { downloadBlob } from '../engine/psdExporter';
import { loadFlattenedPsdAsImage } from '../engine/psdLoader';
import { AnyTemplateId, getTemplate } from '../engine/templates';
import { CardConfig, LoadedAssets } from '../engine/types';
import { HexColorInput } from './HexColorInput';

interface Acrylic3DViewProps {
  config: CardConfig;
  assets: LoadedAssets;
  showToast: (msg: string) => void;
  /** Rebuilds the scene when the product template changes, since the cutline
   *  and canvas size are different geometry entirely. */
  templateId: string;
  theme: 'dark' | 'light';
  externalTemplate?: LoadedExternalTemplate | null;
  externalState?: ExternalTemplateRuntimeState | null;
}

export const Acrylic3DView: React.FC<Acrylic3DViewProps> = ({
  config,
  assets,
  showToast,
  templateId,
  theme,
  externalTemplate,
  externalState,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const studioRef = useRef<Acrylic3DStudio | null>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);

  const [layoutMode, setLayoutMode] = useState<Layout3DMode>('dual');
  const [thicknessMm, setThicknessMm] = useState<number>(
    getTemplate(templateId as AnyTemplateId)?.thicknessMm ?? 4.0
  );
  const [backdropMm, setBackdropMm] = useState<number>(DEFAULT_BACKDROP_MM);
  const [frontAngle, setFrontAngle] = useState<number>(0);
  const [backAngle, setBackAngle] = useState<number>(0);
  const [syncAngles, setSyncAngles] = useState(true);
  const [lightAngle, setLightAngle] = useState<number>(135);
  const [exposure, setExposure] = useState<number>(0.5);
  const [autoRotate, setAutoRotate] = useState(false);
  const [bgMode, setBgMode] = useState<'poster' | 'solid' | 'transparent' | 'image'>('poster');
  const [posterTone, setPosterTone] = useState<'light' | 'dark'>(theme);
  const [topoImg, setTopoImg] = useState<HTMLImageElement | null>(null);
  const [solidBg, setSolidBg] = useState<string>('#f1f5f9');
  const [customBgImg, setCustomBgImg] = useState<HTMLImageElement | null>(null);
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [spacePan, setSpacePan] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void loadTopoBgImage().then((img) => {
      if (alive && img) setTopoImg(img);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Follow app theme changes automatically, while still allowing independent manual override
  useEffect(() => {
    setPosterTone(theme);
  }, [theme]);

  const activeThemeColor =
    templateId === 'nameplate'
      ? config.nameplatePrimaryColor || '#5c7296'
      : templateId === 'badge'
        ? config.badgeThemeColor || '#6e9d41'
        : config.colorTop;

  const posterPreviewUrl = useMemo(() => {
    if (bgMode !== 'poster') return null;
    return renderPosterBackgroundCanvas(activeThemeColor, 1440, 960, posterTone, topoImg).toDataURL(
      'image/png'
    );
  }, [bgMode, activeThemeColor, posterTone, topoImg]);

  // Initialize Three.js studio
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    // A machine without a usable WebGL context throws here. Without this guard
    // the exception escapes the effect and unmounts the whole React tree, so
    // the entire app went blank instead of just the 3D tab.
    let studio: Acrylic3DStudio;
    try {
      studio = new Acrylic3DStudio(el);
    } catch (err) {
      setInitError(err instanceof Error ? err.message : String(err));
      return;
    }
    setInitError(null);
    studioRef.current = studio;
    // Auto-rotate drives the angles from inside the render loop; mirror them
    // back into React state so the readouts stay honest.
    studio.onAngles = (f, b) => {
      setFrontAngle(f);
      setBackAngle(b);
    };

    const ro = new ResizeObserver(() => studio.resize());
    ro.observe(el);

    return () => {
      ro.disconnect();
      studio.onAngles = undefined;
      studio.dispose();
      studioRef.current = null;
    };
  }, [templateId]);

  // Space + Left-drag to pan (disables right-click gestures)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePan(true);
        studioRef.current?.setPanMode(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePan(false);
        studioRef.current?.setPanMode(false);
      }
    };
    const onBlur = () => {
      setSpacePan(false);
      studioRef.current?.setPanMode(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Sync layout, thickness & autoRotate
  useEffect(() => {
    studioRef.current?.setLayoutMode(layoutMode);
  }, [layoutMode]);

  useEffect(() => {
    setThicknessMm(getTemplate(templateId as AnyTemplateId)?.thicknessMm ?? 4.0);
  }, [templateId]);

  useEffect(() => {
    studioRef.current?.setThicknessMm(thicknessMm);
  }, [thicknessMm]);

  useEffect(() => {
    studioRef.current?.setBackdropDistanceMm(backdropMm);
  }, [backdropMm]);

  useEffect(() => {
    studioRef.current?.setLightDirection(lightAngle);
  }, [lightAngle]);

  useEffect(() => {
    studioRef.current?.setExposure(exposure);
  }, [exposure, templateId]);

  useEffect(() => {
    studioRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  useEffect(() => {
    studioRef.current?.setShowBackdropShadow(bgMode !== 'transparent');
  }, [bgMode]);

  // Sync card textures when config or assets change
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const studio = studioRef.current;
      if (!studio) return;
      if (externalTemplate && externalState) {
        const bundle = await renderExternalPrintBundle(externalTemplate, externalState, assets);
        if (!cancelled) {
          studio.updateTextures(bundle.printLayers, bundle.backUnmirrored, 0.7);
        }
        return;
      }
      const [layers, backUnmirrored] = await Promise.all([
        renderPrintLayers(config, assets),
        renderBackUnmirrored(config, assets, 1),
      ]);
      if (!cancelled) {
        studio.updateTextures(layers, backUnmirrored, config.pass2BgOpacity ?? 0.7);
      }
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [config, assets, templateId, externalTemplate, externalState]);

  /** Push angles to the studio and mirror them into local state for display. */
  const applyAngles = (f: number, b: number) => {
    setFrontAngle(f);
    setBackAngle(b);
    studioRef.current?.setAngles(f, b, false);
  };

  const handleAngleChange = (which: 'front' | 'back', raw: number) => {
    const value = ((raw % 360) + 360) % 360;
    if (syncAngles) applyAngles(value, value);
    else if (which === 'front') applyAngles(value, backAngle);
    else applyAngles(frontAngle, value);
  };

  const handleUploadBg = async (file: File) => {
    if (/\.psd$/i.test(file.name)) {
      try {
        showToast(`正在解析 3D 背景 PSD：${file.name}...`);
        const img = await loadFlattenedPsdAsImage(file);
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        c.getContext('2d')!.drawImage(img, 0, 0);
        const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
        if (!blob) throw new Error('PNG 编码失败');
        const url = URL.createObjectURL(blob);
        if (customBgUrl) URL.revokeObjectURL(customBgUrl);
        setCustomBgImg(img);
        setCustomBgUrl(url);
        setBgMode('image');
        showToast(`已载入 3D 背景 PSD：${file.name}`);
      } catch (err) {
        showToast(`背景 PSD 解析失败：${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (customBgUrl) URL.revokeObjectURL(customBgUrl);
      setCustomBgImg(img);
      setCustomBgUrl(url);
      setBgMode('image');
      showToast(`已载入 3D 背景图：${file.name}`);
    };
    img.src = url;
  };

  const handleExport = async (transparent: boolean) => {
    const studio = studioRef.current;
    if (!studio) return;
    setExporting(true);
    try {
      const blob = await studio.exportPng(
        2048,
        transparent ? 'transparent' : bgMode,
        config,
        solidBg,
        customBgImg,
        posterTone
      );
      const suffix = transparent ? '3D透明底' : '3D宣传图';
      downloadBlob(blob, `${config.characterName || '内存条'}-${suffix}.png`);
      showToast(`已导出 2048×2048 ${suffix} PNG`);
    } catch (err) {
      showToast(`导出 3D PNG 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const stageBgStyle: React.CSSProperties =
    bgMode === 'poster' && posterPreviewUrl
      ? { backgroundImage: `url(${posterPreviewUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
      : bgMode === 'solid'
        ? { background: solidBg }
        : bgMode === 'image' && customBgUrl
          ? { backgroundImage: `url(${customBgUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
          : {};

  // Render a readable explanation instead of letting the tab go blank on
  // machines where WebGL cannot be initialised (no GPU driver, hardware
  // acceleration disabled, remote desktop, etc.).
  if (initError) {
    return (
      <div className="studio3d-wrap">
        <div className="studio3d-fallback">
          <h3>3D 预览无法启动</h3>
          <p className="studio3d-fallback-msg">{initError}</p>
          <p>这台电脑的浏览器没能建立 WebGL 环境，通常是因为：</p>
          <ul>
            <li>浏览器未开启「硬件加速」</li>
            <li>显卡驱动过旧，或运行在远程桌面 / 虚拟机中</li>
            <li>浏览器版本过旧</li>
          </ul>
          <p>
            可以尝试：在浏览器设置中开启硬件加速后重启浏览器，或改用最新版
            Chrome / Edge。2D 印刷与 PSD 导出不受影响，仍可正常使用。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="studio3d-wrap">
      <div className="studio3d-toolbar">
        <div className="mode-pills">
          {(
            [
              ['dual', '正反双面'],
              ['front', '仅正面'],
              ['back', '仅背面'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              className={`mode-pill ${layoutMode === m ? 'active' : ''}`}
              onClick={() => setLayoutMode(m)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="studio3d-group">
          <Eye size={13} style={{ color: 'var(--muted)' }} />
          {(
            [
              ['hero', '默认视角'],
              ['edge', '侧看 4mm 厚度'],
              ['flat', '正视'],
            ] as [CameraPreset3D, string][]
          ).map(([preset, label]) => (
            <button
              key={preset}
              className="btn btn-sm"
              onClick={() => studioRef.current?.setPreset(preset)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="studio3d-group">
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>厚度 {thicknessMm.toFixed(1)}mm</span>
          <input
            type="range"
            min={1}
            max={8}
            step={0.5}
            value={thicknessMm}
            onChange={(e) => setThicknessMm(Number(e.target.value))}
            style={{ width: 80, accentColor: 'var(--accent)' }}
          />
        </div>

        <div className="studio3d-group" title="同步时两个亚克力一起转；取消同步后可分别调整，做出展开的效果">
          <button
            className={`btn btn-sm ${syncAngles ? 'btn-primary' : ''}`}
            onClick={() => setSyncAngles((v) => !v)}
          >
            <Link2 size={11} /> {syncAngles ? '同步旋转' : '独立旋转'}
          </button>
        </div>

        <div className="studio3d-group">
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>正面 {Math.round(frontAngle)}°</span>
          <input
            type="range"
            min={0}
            max={359}
            step={1}
            value={Math.round(frontAngle)}
            onChange={(e) => handleAngleChange('front', Number(e.target.value))}
            style={{ width: 100, accentColor: 'var(--accent)' }}
          />
        </div>

        <div className="studio3d-group" style={{ opacity: syncAngles ? 0.45 : 1 }}>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>背面 {Math.round(backAngle)}°</span>
          <input
            type="range"
            min={0}
            max={359}
            step={1}
            value={Math.round(backAngle)}
            disabled={syncAngles}
            onChange={(e) => handleAngleChange('back', Number(e.target.value))}
            style={{ width: 100, accentColor: 'var(--accent)' }}
          />
        </div>

        <div className="studio3d-group" title="亚克力与背景板的距离：越近接触阴影越紧实，越远投影越柔和悠长（双击标签回到默认 8mm）">
          <span
            style={{ fontSize: 11, color: 'var(--muted)', cursor: 'pointer' }}
            onDoubleClick={() => setBackdropMm(DEFAULT_BACKDROP_MM)}
          >
            背景距离 {backdropMm.toFixed(0)}mm
          </span>
          <input
            type="range"
            min={BACKDROP_MIN_MM}
            max={BACKDROP_MAX_MM}
            step={1}
            value={backdropMm}
            onChange={(e) => setBackdropMm(Number(e.target.value))}
            style={{ width: 80, accentColor: 'var(--accent)' }}
          />
        </div>

        <div className="studio3d-group" title="光照方向（默认左上角 135°，双击标签重置）">
          <span
            style={{ fontSize: 11, color: 'var(--muted)', cursor: 'pointer' }}
            onDoubleClick={() => setLightAngle(135)}
          >
            光照 {lightAngle}°
          </span>
          <input
            type="range"
            min={0}
            max={360}
            step={5}
            value={lightAngle}
            onChange={(e) => setLightAngle(Number(e.target.value))}
            style={{ width: 80, accentColor: 'var(--accent)' }}
          />
        </div>

        <div className="studio3d-group" title="光照亮度 / 曝光（默认 50%，双击标签重置）">
          <span
            style={{ fontSize: 11, color: 'var(--muted)', cursor: 'pointer' }}
            onDoubleClick={() => setExposure(0.5)}
          >
            亮度 {Math.round(exposure * 100)}%
          </span>
          <input
            type="range"
            min={0.3}
            max={1.4}
            step={0.02}
            value={exposure}
            onChange={(e) => setExposure(Number(e.target.value))}
            style={{ width: 80, accentColor: 'var(--accent)' }}
          />
        </div>

        <div className="studio3d-group">
          <div className="mode-pills">
            {(
              [
                ['poster', '等高线背景'],
                ['solid', '纯色'],
                ['transparent', '透明底'],
                ['image', '自定义背景'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                className={`mode-pill ${bgMode === m ? 'active' : ''}`}
                onClick={() => {
                  if (m === 'image' && !customBgImg) {
                    bgInputRef.current?.click();
                  } else {
                    setBgMode(m);
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {bgMode === 'poster' && (
            <div className="mode-pills" title="随系统明暗主题自动切换，也可单独切换">
              <button
                className={`mode-pill ${posterTone === 'light' ? 'active' : ''}`}
                onClick={() => setPosterTone('light')}
              >
                亮色
              </button>
              <button
                className={`mode-pill ${posterTone === 'dark' ? 'active' : ''}`}
                onClick={() => setPosterTone('dark')}
              >
                暗色
              </button>
            </div>
          )}
          {bgMode === 'solid' && (
            <HexColorInput
              compact
              value={solidBg}
              onChange={(hex) => setSolidBg(hex)}
              title="3D 纯色背景"
            />
          )}
          {bgMode === 'image' && (
            <button className="btn btn-sm" onClick={() => bgInputRef.current?.click()}>
              <Upload size={11} /> 传图片 / PSD
            </button>
          )}
          <input
            ref={bgInputRef}
            type="file"
            accept="image/*,.psd"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadBg(f);
              e.target.value = '';
            }}
          />
        </div>

        <div className="studio3d-group">
          <button
            className={`btn btn-sm ${autoRotate ? 'btn-primary' : ''}`}
            onClick={() => setAutoRotate((r) => !r)}
          >
            <RotateCw size={11} /> 旋转
          </button>
          <button
            className="btn btn-sm"
            disabled={exporting}
            onClick={() => handleExport(true)}
          >
            <Download size={11} /> 透明底 PNG
          </button>
          <button
            className="btn btn-sm btn-primary"
            disabled={exporting}
            onClick={() => handleExport(false)}
          >
            <Download size={11} /> {exporting ? '渲染中...' : '导出 3D 宣传图'}
          </button>
        </div>
      </div>

      <div
        ref={mountRef}
        className={`studio3d-canvas ${bgMode === 'transparent' ? 'checkerboard' : ''}`}
        style={{ ...stageBgStyle, cursor: spacePan ? 'grab' : undefined }}
      />
      <div className="studio3d-tip">左键拖拽 360° 旋转 · 滚轮缩放 · 按住空格+左键（或中键）平移</div>
    </div>
  );
};
