# AQUA PURE — QA Report

**Date:** 2026-11-10  
**Build under test:** `projects/aqua-pure/` (no-build static ES-module app)  
**Browser:** headless Chrome 156 with hardware WebGL 2 (`ANGLE D3D11`)  
**GPU:** Intel UHD Graphics 770  
**Viewports:** 1440 × 900 desktop / 390 × 844 mobile  
**Result:** **26 / 26 PASS**, 0 failed. Zero console errors, page errors, failed requests or HTTP ≥ 400.

完整机读记录见 [`QA_FINAL.json`](QA_FINAL.json)，证据截图见 [`screens/`](screens/)。

## 本轮背景：issue #4 反馈

原愿望 [MY-Final/wishcraft#4](https://github.com/MY-Final/wishcraft/issues/4) 在预览后收到两条反馈：

1. **草地真实度不够** —— 原实现是平面 + 稀疏细草叶，缺少连续草地、遮挡、近景视差与地面细节。
2. **倒水时水体真实度不够** —— 原水柱是一条笔直透明的管，落点只有白色圆点，水洼是半透明完美圆片。

本轮针对这两点重做，并重新跑完整验收。

## 覆盖项

| 场景 | 检查 | 结果 |
| --- | --- | --- |
| 初始 | 状态 `sealed`、500 ml、瓶盖在瓶口、几何渲染（~1.64M tris / 81 draw calls） | PASS |
| 初始 | 无 console error / page error / 请求失败 / HTTP ≥ 400 | PASS |
| UI | 桌面控制 dock 与状态卡可见，文案为「满瓶 · 未开封」 | PASS |
| 开盖 | 真实点击 `#btn-open`；动画结束后 `phase=open`，瓶盖离开瓶身，防盗环留在瓶颈 | PASS |
| 开盖 | 瓶口俯视截图，水面世界水平 | PASS |
| 倒水 | 瓶身倾斜 68°、水量从 62% 持续下降、水柱可见 | PASS |
| 倒水 | 新水柱、喷雾、冲击泡沫、水洼与低草落水区渲染，无 console/page error | PASS |
| 空瓶 | `phase=empty`、0 ml、草地水洼保留 | PASS |
| 重置 | `phase=sealed`、瓶盖回位、水量回到 100% | PASS |
| 移动端 | 390 × 844：布局可用、控制 dock 可见、无横向溢出 | PASS |

## 视觉迭代验证

### 草地

- 近景改为 **5200 组三维草簇**（每组 6–10 片带锥度/弯曲/颜色渐变的真实草叶），外围再加 **2200 组低模草簇** 接到地平线。
- 草纹理提升到 96 次重复，增加明暗斑块、枯草、三叶草斑点、短草茬与 thatch；同一张纹理生成 bump map，让地面有细碎高低光。
- 根部压暗、法线向上偏置，避免逆光变成黑色细针；瓶身周围与落水点周围做高度/密度渐变。
- 结果：从「平面 + 稀疏细针」变成连续、有遮挡和近景视差的草地；截图见 `qa-initial.jpg`、`qa-ui.jpg`。

### 倒水

- 水柱改为带时间扰动的锥形管，表面有行进波纹、流动高光与泡沫；不再是笔直白色塑料棍。
- 增加 **220 个水柱喷雾**、**480 个落点水花**、**110 个落地薄雾** 粒子。
- 水洼改为自定义水面 shader：不规则 alpha 轮廓、Fresnel 天空反射、移动波纹、太阳高光、瓶身暗色倒影；下垫湿土暗斑和 5 圈扩散涟漪。
- 落点草地做低草清空区；瓶身倾斜姿态降低，相机新增更近的倒水取景。
- 结果：水柱有形态、落点有水花/薄雾、水洼能读出天空反射与波纹；截图见 `qa-pour.jpg`、`qa-empty.jpg`。

## 性能（真实渲染循环）

| 状态 | 分辨率 | FPS（近似） | 三角形 | Draw calls | 说明 |
| --- | --- | --- | --- | --- | --- |
| 初始满瓶 | 1440 × 900, DPR 1 | ~25.7 | 1,644,706 | 81 | 近景草簇 + 透明 PET + PMREM |
| 倒水中 | 1440 × 900, DPR 1 | ~25.4 | 1,654,770 | 103 | 额外水柱/喷雾/水洼 shader |

这是 **视觉细节优先** 的取舍：草地、透明水体、水柱泡沫都会消耗 GPU。若需要更高帧率，可降低 `src/config.js` 中的 `grassClumps` / `grassFringeClumps`，或降低 `render.maxPixelRatio`。

## 已知限制

- 本 QA 使用硬件 WebGL 2（ANGLE D3D11）运行；透明材质在其它 GPU/浏览器上的折射观感可能有细微差异。
- 草地的远景仍由程序化草纹理 + 雾承担；近景草簇在约 1000mm 外交接给纹理，极低视角下能看出密度过渡。
- 水洼的自定义 shader 用近似天空/瓶身倒影，不使用第二次平面反射 pass；这是性能与真实感的折中。
- 水柱、喷雾与薄雾是程序化粒子/几何，不是流体模拟；落点位置由瓶口与倾角动态计算。

## 证据

| | |
| --- | --- |
| ![初始](screens/qa-initial.jpg) | ![界面](screens/qa-ui.jpg) |
| 满瓶、未开封，连续草地 | 桌面 control dock / 状态卡 |
| ![倒水](screens/qa-pour.jpg) | ![空瓶](screens/qa-empty.jpg) |
| 倾斜 68°，新水柱/喷雾/水洼 | 空瓶、湿土与草地水洼 |
| ![开盖](screens/qa-open.jpg) | ![移动端](screens/qa-mobile.jpg) |
| 瓶盖落地，防盗环留在瓶颈 | 390 × 844 移动端布局 |

---

_Generated from the AQUA PURE QA harness. Values are measured in the run described above; no DOM-only visual claims are used._
