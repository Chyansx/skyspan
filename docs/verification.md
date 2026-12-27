# SkySpan 验证说明

## 星历对照

```sh
npm run verify:orbits
npm run verify:orbits -- /path/to/de440s.bsp
```

第一条只用随源码提供的 [190 个参考位置](../tests/reference/de440s.json)，可离线运行。第二条还会检查可选的同版 [JPL DE440s](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/de440s.bsp) 文件。应用不会下载内核。两条命令均输出每个天体的最大三维距离差和最大方向夹角。下表两项最大值可以发生在不同时间。

| 天体 | 内置算法最大方向差（角秒） | 内置算法最大位置差（km） | 读取同一 BSP 的最大差值（mm） |
| --- | ---: | ---: | ---: |
| 水星 | 10.868 | 3176.35 | 0.0091 |
| 金星 | 4.855 | 2619.19 | 0.0211 |
| 地球 | 1.802 | 2178.78 | 0.0309 |
| 火星 | 3.297 | 5118.70 | 0.0307 |
| 木星 | 7.868 | 33279.08 | 0.1229 |
| 土星 | 17.731 | 127641.71 | 0.2666 |
| 天王星 | 16.832 | 237718.97 | 0.5840 |
| 海王星 | 19.078 | 432644.06 | 0.6848 |
| 冥王星 | 7.758 | 309306.20 | 1.9073 |
| 月球 | 3.172 | 12.89 | 0.0001 |

对照范围为 UTC 2000-01-01 00:00 至 2100-01-01 00:00，含首尾的 19 个等间距历元。每次取八颗行星和冥王星的日心几何位置，以及月球的地心几何位置。DE440s 对火星至冥王星提供各系统质心，内置模型和内核的目标定义可能有差别。所有向量都还原到 J2000 赤道坐标系，不计光行时或观测地的视差。

参考文件记录了实际使用的历元秒数，取自 `astroTime(jdUTC).tt * 86400`，以 TT 近似 TDB。默认模式检查 astronomy-engine 与 DE440s 的差异。可选模式把同一份 BSP 交给 SkySpan 的 SPK 读取器，检查分段求值、中心换算和坐标变换。毫米级差异仅描述同一内核、同一历元下的数值一致性。这里没有独立检验 UTC 到 TDB 的换算，也无法从样本推出全时段误差上限。

脚本以 60 角秒和 1 cm 为这组样本的回归阈值。参考内核的 SHA-256 存在 JSON 中，便于核对版本。下面的独立提取片段只用于复核参考数据，运行网站和上述 npm 命令均无需安装 Python。使用 Python 3、jplephem 2.24 和 NumPy，工作目录设为仓库根目录。

```python
import json
from pathlib import Path
import numpy as np
from jplephem.spk import SPK

ref = json.loads(Path('tests/reference/de440s.json').read_text('utf-8'))
with SPK.open('de440s.bsp') as kernel:
    for epoch in ref['epochs']:
        def vector(origin, target):
            return kernel[origin, target].compute(2451545.0, epoch['et'] / 86400)
        positions = []
        for i in range(1, 10):
            p = vector(0, i) - vector(0, 10)
            if i <= 3:
                p += vector(i, 100 * i + 99)
            positions.append(p)
        positions.append(vector(3, 301) - vector(3, 399))
        np.testing.assert_allclose(positions, epoch['km'], atol=1e-6, rtol=0)
```
