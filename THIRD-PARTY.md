# SkySpan 第三方组件与数据来源

网站构建产物在 `NOTICE.txt` 附有项目和运行时依赖的许可全文。单文件版把同一份说明保存在 HTML 的 `#notices` 文本段中。

## 1. 第三方组件

| 组件 | 版本 | 许可证 | 用途 | 是否随仓库分发 |
| --- | --- | --- | --- | --- |
| Three.js | ^0.170.0 | MIT | WebGL 渲染 | 构建时打包，MIT 声明保留 |
| astronomy-engine | ^2.1.19 | MIT | 行星与月球位置、坐标变换和时间计算 | 构建时打包，MIT 声明保留 |
| Vite | ^6.0.0 | MIT | 构建工具 | 仅开发依赖 |
| GitHub Actions（Pages 官方 Actions） | v3/v4/v5 | MIT | CI 构建与发布 | 仅工作流引用 |

无运行时第三方图片、字体、音频、模型素材。界面图标以 SVG 绘制，天体和地表由网格、GLSL 着色器与 Canvas 2D 生成。

## 2. 数据来源

| 数据 | 来源 | 许可/说明 | 形式 |
| --- | --- | --- | --- |
| 行星近似轨道根数 | NASA JPL, *Approximate Positions of the Major Planets* (Standish) | 公共领域（美国政府作品） | 数值常量，内嵌于 `src/data/bodies.js` |
| 天体现象与任务资料 | [NASA Solar System](https://science.nasa.gov/solar-system/)、[ESA Rosetta](https://www.esa.int/Science_Exploration/Space_Science/Rosetta) | 公开事实，中文简介由项目撰写，没有使用来源图像或模型 | `src/data/bodies.js` |
| 地貌名称和特征 | [IAU / USGS 行星地名录](https://planetarynames.wr.usgs.gov/)、[NASA 行星与卫星资料](https://science.nasa.gov/solar-system/) | 公开地名和地貌描述 | `src/data/figures.js` 中主坑的相对位置、大小与形状为绘制用近似值。`src/data/observations.js` 为项目内模拟场景选取的镜头角度和时刻 |
| 天体物理参数（半径/质量/反照率/自转/温度/重力） | NASA Planetary Fact Sheet / 公开天文资料 | 公共领域 / 事实数据 | 数值常量，内嵌 |
| 矮行星、命名小行星、周期彗星轨道根数 | NASA JPL Small-Body Database（近似） | 公共领域 | 数值常量，内嵌于 `src/data/bodies.js` |
| 卫星轨道与物理参数 | NASA/JPL 公开卫星数据（近似） | 公共领域 | 数值常量，内嵌 |
| 亮星位置/星等/颜色 | Yale Bright Star Catalogue, 5th Revised Ed.（BSC5，9096 颗恒星，经公开 JSON 整理） | 公有领域 / 学术引用 | 数值常量，内嵌于 `src/data/star_data.js`，运行期解码为 Float32Array |
| 海岸线轮廓 | Natural Earth 1:10m `ne_10m_land`（构建期直接解析原始 Shapefile 全精度坐标，量化 0.001° 并按 ±360° 展开经度） | Public Domain（naturalearthdata.com） | base64 + zigzag-delta 编码常量，内嵌于 `src/data/coastline_data.js`，运行期解码为 `{ outer, holes }` 多边形 |
| 全球高程/水深 | Mapzen / AWS Open Data Terrain Tiles v1.1（z6 terrarium 瓦片 4096 张，底层含 SRTM、ASTER GDEM、ETOPO1、GEBCO 等公开数据，经拼接重采样为 0.1°×0.1° 格心格网 3600×1800）；\|lat\|>85° 极区由 NOAA ETOPO1 0.25° 格网补齐 | Terrain Tiles 数据为公开数据汇编（主要为公有领域/CC0 源与 OpenStreetMap 派生数据，详见 https://registry.opendata.aws/terrain-tiles/ 及 Mapzen Terrain Tiles 文档）；ETOPO1 为 Public Domain（NOAA NGDC） | 5 m 量化 zigzag-delta varint 二进制文件 `public/data/elevation.bin`（6.93 MB，gzip ≈5.1 MB），由 `src/core/elevationLoader.js` 异步加载并经 `elevationWorker.js` 解码为 `Int16Array`，运行期做 Catmull-Rom 双三次插值；地形 Worker 接收已校验的格网副本。单文件版将同一份二进制内容以 Base64 内嵌 |
| 火星地形 | [NASA PDS · MGS MOLA MEGDR](https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/megt90n000eb.lbl)，MEGT90N000EB，Smith 等 | MGS-M-MOLA-5-MEGDR-L3-V1.0，公开激光高度计资料，火星表面相对水准面的高程，单位米 | 16 格/度，2×2 均值、8 m 量化，`public/data/mars.bin` |
| 月球地形 | [NASA PDS · LRO LOLA GDR](https://pds-geosciences.wustl.edu/lro/lro-l-lola-3-rdr-v1/lrolol_1xxx/data/lola_gdr/cylindrical/img/ldem_16.lbl)，LDEM_16，2019-03-15，LOLA 科学团队 | LRO-L-LOLA-4-GDR-V1.0，公开激光高度计资料，半径相对 1737.4 km 参考球的差值，原始值乘 0.5 得米 | 16 格/度，2×2 均值、8 m 量化，`public/data/moon.bin` |
| 水星地形 | [NASA PDS · MESSENGER MDIS](https://planetarydata.jpl.nasa.gov/img/data/messenger/MESSDEM_1001/DEM/GLOBAL/IMG/MSGR_DEM_USG_SC_I_V02.LBL)，MSGR_DEM_USG_SC_I_V02，USGS，Becker 等 | MESS-H-MDIS-5-DEM-ELEVATION-V1.0，公开立体测量数字高程，投影参考球 2439.4 km，原始值乘 0.5 得米 | 64 格/度，8×8 均值、4 m 量化，`public/data/mercury.bin` |
| 谷神星地形 | [Dawn FC2 HAMO](https://sbnarchive.psi.edu/pds3/dawn/fc/DWNCHSPG_2/AAREADME.TXT) 与 [LAMO](https://sbnarchive.psi.edu/pds3/dawn/fc/DWNCLSPG_2/AAREADME.TXT)，Preusker、Jaumann 等及 Dawn Framing Camera 科学团队 | DAWN-A-FC2-5-CERESHAMODTMSPG-V1.0 与 DAWN-A-FC2-5-CERESLAMODTMSPG-V1.0，立体测量数字高程。16 位大端原值加参考半径 470 km，减平均半径 473 km | 全球 3600×1800，12 m 量化。两处局部为 4 m 量化，`public/data/ceres.bin` |
| 灶神星地形 | [NASA PDS Small Bodies Node · Dawn FC2 HAMO SPG](https://sbnarchive.psi.edu/pds3/dawn/fc/DWNVSPG_2/AAREADME.TXT)，Preusker 等及 Dawn Framing Camera 科学团队 | DAWN-A-FC2-5-VESTADTMSPG-V1.0，双目摄影测量，以 Claudia double-prime 经度计，原产品覆盖约 95%，含极区插值 | 16 位大端原值乘 2 m，加参考半径 255 km，再减平均半径 262.7 km，4 格/度、24 m 量化，`public/data/vesta.bin` |
| 内陆湖泊轮廓 | [Natural Earth 1:10m `ne_10m_lakes` 5.0.0](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_lakes.zip)（scalerank ≤ 8，885 个有效湖面、131,201 个顶点、221 个湖中岛内环） | Public Domain（naturalearthdata.com） | 保留 NE_ID 和多边形归属，内嵌于 `src/data/lake_data.js` |
| 河流水系 | Natural Earth 1:10m `ne_10m_rivers_lake_centerlines`（scalerank ≤ 8，1556 条、约 221,860 个顶点） | Public Domain（naturalearthdata.com） | base64 + zigzag-delta 编码常量，内嵌于 `src/data/river_data.js` |
| 冰川与冰盖 | Natural Earth 1:10m `ne_10m_glaciated_areas` + `ne_10m_antarctic_ice_shelves_polys`（2057 个冰面、约 168,644 个顶点、723 个冰原岛峰洞，区分冰川/冰盖与浮冰架） | Public Domain（naturalearthdata.com） | base64 + zigzag-delta 编码常量，内嵌于 `src/data/ice_data.js` |
| 城市建成区 | Natural Earth 1:10m `ne_10m_urban_areas`（scalerank ≤ 8，7316 个建成区面、约 173,257 个顶点、228 个洞，面积 ≥ 0.5 km²） | Public Domain（naturalearthdata.com） | 0.001° 量化 + 0.0018° 化简，base64 + zigzag-delta 编码常量，内嵌于 `src/data/urban_data.js` |
| 主要公路网 | Natural Earth 1:10m `ne_10m_roads`（Major/Secondary Highway、Beltway、Bypass，不含轮渡航线；15418 条、约 194,991 个顶点，其中主干/高速/环线 7535 条） | Public Domain（naturalearthdata.com） | 0.002° 量化 + 0.0015° 化简，base64 + zigzag-delta 编码常量，内嵌于 `src/data/road_data.js` |
| 城市位置与人口权重 | GeoNames `cities15000`（人口前 12000 城，仅坐标与人口权重，不含名称） | [GeoNames](https://www.geonames.org/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 0.01° 量化 + 人口对数权重编码常量，内嵌于 `src/data/cities_data.js` |
| 太阳/行星自转轴与本初子午线 | IAU WGCCRE 报告（Archinal et al. 2018, *Celestial Mechanics and Dynamical Astronomy* 130:22） | 学术公开模型参数 | 数值公式常量，内嵌于 `src/core/rotation.js` |
| 月球自转/天平动 | IAU WGCCRE 2015 月球报告（Archinal et al. 2018；`Report of the IAU Working Group on Cartographic Coordinates and Rotational Elements: 2015`，E1–E13 周期项） | 学术公开模型参数 | 数值公式常量，内嵌于 `src/core/rotation.js`（`moonIAU`） |
| 地球定向（岁差/章动/UT1−UTC） | IAU 2006 岁差、IAU 2000B 章动、IAU 2006 ERA（经 astronomy-engine `Rotation_EQD_EQJ`/`SiderealTime` 计算）；IERS EOP 20 C04 逐日 UT1−UTC（https://hpiers.obspm.fr/iers/eop/eopc04/ ，1962-01-01 起至表末，0.1 ms 量化） | IAU 决议公开模型；IERS 数据为公开科学数据（引用 IERS EOP 20 C04） | 定向公式经 astronomy-engine 求解；UT1−UTC 逐日差值编码为 Float32 常量，内嵌于 `src/data/eop.js`（约 32 KB），运行期线性插值 |
| 城市坐标 | 公开地理常识坐标 | 事实数据 | 数值常量，内嵌 |
| 星历对照样本 | [JPL DE440s](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/de440s.bsp)，使用 jplephem 2.24 提取 | JPL 数值资料 | `tests/reference/de440s.json` 仅含 19 个历元的几何位置，供开发对照，随源码分发，不进入应用。提取方法见 [验证说明](docs/verification.md) |
| DE440 星历接口 | [JPL NAIF 行星星历](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/)、[SPK 文档](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/spk.html) | 可选，使用者自行遵守 JPL 条款 | 开发者可传入 DE440s 文件。仓库及两个发行包均不含 BSP 文件 |
| 朔望与弦月测试时刻 | [NASA GSFC，2001–2100 年月相表](https://eclipse.gsfc.nasa.gov/phase/phases2001.html) | 公开天文时刻，按 UTC 取整到分钟 | 仅用于测试 |

### 数据编码说明

火星、月球和水星三个 PDS 产品使用同名标签注明的 16 位有符号数值。火星为大端，月球和水星为小端。重采样只保留高度，均为 2880×1440 格心格网，纬度由南到北、经度从西经 180° 向东，间隔 0.125°。量化步长不代表测量精度。应用不含原始影像、预制法线或漫反射图。原始测量的空隙、插值和配准误差在重采样后仍可能可见，屏幕上的颜色、阴影和更小的细节是渲染近似。

Dawn 只取数字高程，不使用预制几何、颜色表或影像。谷神星的 [HAMO 全球表](https://sbnarchive.psi.edu/pds3/dawn/fc/DWNCHSPG_2/DATA/CE_HAMO_G_00N_180E_EQU_DTM.IMG) 覆盖约 98%，极区有插值。每 6×6 格合并一次，源表最南一行整行缺测，末排仅平均有效的五行。灶神星的 [HAMO 全球表](https://sbnarchive.psi.edu/pds3/dawn/fc/DWNVSPG_2/DATA/VE_HAMO_G_00N_330E_EQU_DTM.IMG) 从西经 210° 向东排列，换算为从西经 180° 起算。64 格/度按 16×16 合并，纬向端点用梯形权重。两颗天体仍沿用项目的近似姿态，时刻仅用于复现镜头。

### 局部高程

每个全球格网后按下表顺序保存两个选区。经度以东为正，纬度以北为正。局部与全球重叠，不计为新增覆盖范围。空隙插值、坐标配准误差和采样间距都会影响地形可见度。

| 天体 | 选区中心（度） | 每区格网 | 每度格数 | 局部数据源 |
| --- | --- | --- | --- | --- |
| 火星 | 奥林帕斯山 (−133, 18.5)、水手谷中段 (−69, −12) | 1536×768 | 64、32 | MOLA MEGDR [北半球](https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg064/megt90n180gb.lbl) 和 [南半球](https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg064/megt00n180gb.lbl) |
| 月球 | 哥白尼 (−20, 10)、第谷 (−11.5, −43.5) | 1024×768 | 64 | [LOLA LDEM_64](https://pds-geosciences.wustl.edu/lro/lro-l-lola-3-rdr-v1/lrolol_1xxx/data/lola_gdr/cylindrical/img/ldem_64.lbl) |
| 水星 | 卡洛里盆地 (162, 30.5)、北斋撞击坑 (16.75, 57.75) | 1024×768 | 16、32 | 同 MDIS 全球源表 |
| 谷神星 | 奥卡托坑 (−120, 20)、阿胡纳山 (−44, −10.5) | 1024×896 | 64、128 | [LAMO 局部表](https://sbnarchive.psi.edu/pds3/dawn/fc/DWNCLSPG_2/DATA/DTM/) 中的 OCCATOR 与 AHUNAMONS，256 格/度，两个方向均按端点配准 |
| 灶神星 | 马尔西娅坑附近 (−20, 10)、南极盆地内侧 (97, −69) | 896×640 | 16 | 同 HAMO 全球源表，使用表中 Claudia double-prime 经度 |

复验时将火星、月球与水星标签同路径的二进制高程文件（`.lbl` 换为 `.img`，水星使用大写 `.IMG`），连同上述四份 Dawn 数值文件放入独立输入目录，运行 `node scripts/encode-relief.mjs <输入目录> <空输出目录>`。源文件名和 SHA-256 见该脚本。它逐块核对文件长度和摘要，按格心重采样，使用与地球相同的差值编码再以 gzip 压缩。常规构建只读仓库中的数值文件。各产品按原始数据集标识引用，项目未获 NASA、USGS 或任务团队背书。

- `coastline_data.js`：Natural Earth 1:10m `ne_10m_land` 原始 Shapefile 陆地面状要素，共 6835 个多边形、约 439,337 个顶点（含 3 个内海/湖泊洞）；坐标量化步长 0.001°（约 111 m），差值经 zigzag-delta + 7-bit varint 后 base64 编码（约 1.20 MB）。跨 180° 经线的多边形在编码阶段按 ±360° 展开，绘制时仅对越界多边形补绘环绕副本。
- `elevation.js`：由 Mapzen/AWS Terrain Tiles v1.1 z6 terrarium 瓦片（拼接后重采样）生成 0.1°×0.1° 格心格网 3600×1800（`lat=-89.95+i·0.1, lon=-179.95+j·0.1`），`|lat|>85°` 由 ETOPO1 0.25° 补齐；高程范围 -10635 m ～ 7000 m，5 m 量化，zigzag-delta + varint 编码为 `public/data/elevation.bin`（6.93 MB），运行期由 Worker 解码为 `Int16Array`（网站版独立加载，单文件版内嵌）。
- `lake_data.js` 使用 Natural Earth 1:10m 主要湖泊轮廓（scalerank ≤ 8）。`scripts/encode-lakes.mjs` 在原始坐标中区分外环与所属内环，按 0.001° 量化，去除连续重复点和 10 个量化后退化的外环。编码保留要素编号，坐标采用 zigzag-delta。原仓库 `src/core/terrain.js` 中主要湖泊的近似水位按 NE_ID 关联，其余湖面按湖内高程格心估算。水位不随模拟日期变化。
- `river_data.js`：Natural Earth 1:10m 河流中心线（scalerank ≤ 8，排除 Lake Centerline），1556 条、约 221,860 个顶点，0.001° 量化，差值经 zigzag-delta + 7-bit varint 后 base64 编码（约 608 KB）。
- `ice_data.js`：Natural Earth 1:10m 冰川/冰盖与南极浮冰架，2057 个冰面、约 168,644 个顶点、723 个岛峰洞，0.001° 量化，与湖泊同格式编码；每个冰面首字节标记类型（0 = 冰川/冰盖，1 = 浮冰架，约 466 KB）。
- `urban_data.js`：Natural Earth 1:10m 城市建成区（scalerank ≤ 8，面积 ≥ 0.5 km²），7316 个面、约 173,257 个顶点、228 个洞，0.001° 量化 + 0.0018° Douglas–Peucker 化简，环按方向区分外环/洞（约 575 KB）。
- `road_data.js`：Natural Earth 1:10m 主要公路（Major/Secondary Highway、Beltway、Bypass，不含轮渡航线），15418 条、约 194,991 个顶点，0.002° 量化（约 222 m）+ 0.0015° 化简；每条线首字节标记等级（1 = 主干高速/环线，0 = 次级公路，约 480 KB）。
- `star_data.js`：BSC5 星表 9096 条记录，赤经 0.1 秒 / 赤纬 0.1 角秒量化，按赤经排序后差分编码，星等与 B-V 为 0.01 量化。
- `cities_data.js`：GeoNames 人口前 12000 城，0.01° 量化坐标 + 人口对数权重 uint8（log10(pop) 3.9 ～ 7.39 映射到 0～255）。
- `eop.js`：IERS EOP 20 C04 逐日 UT1−UTC（MJD 起始 1962-01-01，23703 天至 2026-11-23），0.1 ms 量化 Float32，首值 0.1 ms 量级；表外日期取端点，运行期 `dut1At(jd)` 线性插值。
- 以上数据均为构建期转换生成的数值常量，仓库不含运行时第三方数据请求。

## 3. 素材说明

- `public/icons/icon.svg`：本项目自制矢量图标。
- 无外部图片、贴图、字体、音频、3D 模型文件（海岸线、湖泊与河流轮廓、冰川与冰盖、城市建成区、公路网、星表与城市灯光数据以代码常量内嵌；0.1° 高程为随站点发布的本地数据文件 `public/data/elevation.bin`，运行期无第三方请求）。
- 地球的海陆、地形、公路、冰川与城市建成区来自上表数据。云系、夜间灯点、格网间距以下的山体起伏均为示意。灯光参考 GeoNames 的聚居点权重及 Natural Earth 的建成区范围，不代表独栋建筑。
- 太阳的活动区、行星云带、月海与撞击坑、彗尾、非球形天体的轮廓、银河背景等由程序合成。形状参数与颜色属于视觉设计，不作为观测数据发布。

## 4. 商标

SkySpan 项目名称与图标不因 MIT 许可授权给商业使用作为商标。Three.js 为 mrdoob 及贡献者所有；astronomy-engine 为其作者 Don Cross 及贡献者所有。
