# 动森物品图鉴

《集合啦！动物森友会》非官方简体中文物品图鉴、收藏记录和分区采购工具。发布入口见仓库的 GitHub Pages 设置。双击 `docs/index.html` 可在断网环境运行。

## 数据范围

内置数据针对游戏 3.0.3，共 4,925 件物品。家具、小物件、壁挂物和天花板装饰合计 2,076 件，其中艺术品的真品和赝品各计独立条目，生日纸杯蛋糕排除。除此之外还有壁纸、地板、地垫、服饰、化石、鱼类、昆虫、海洋生物和植物。服饰按款式组聚合。所有条目都匹配了简体中文、英文和日文名称。

类别筛选可直接打开化石（73 件）、鱼类（80 种）和昆虫（80 种）。化石详情列出鉴定方式、所属组合和收购价。鱼类和昆虫详情列出捕捉地点、北半球及南半球的出没月份与时段，并显示适用的鱼影或天气条件。三类图鉴共用搜索和拥有记录。

21 套多部件化石的详情提供拼接预览。可查看整套化石在游戏中的展示图，以及分别列出的已拥有和未拥有部件。点选同组部件可切换详情，收藏状态和两组数量会同步更新。预览图联网加载，图片旁附来源链接。

拥有记录按物品和款式保存。物品详情可将选定款式加入分区采购清单。预算汇总所选获取渠道的费用、改色费用和配方的直接消耗材料。采购清单可单独备份和恢复。图鉴可筛选已拥有和未拥有的款式。电脑端在结果右侧显示详情，窄屏使用弹窗。图片由 Catalogue 的动物森友会图片服务器提供，游戏图片版权归 Nintendo。单文件 HTML 的查询和收藏可离线运行，联网时按需加载图片。尺寸支持半格。「叶子装饰品」暂用 Nookipedia 的 3×1，社区表为 2×1，待游戏内复核。

## 本地运行与更新

```sh
python3 -m http.server 8841 --bind 127.0.0.1 --directory docs
```

打开 [本地页面](http://127.0.0.1:8841/)。拥有标记保存在当前浏览器。数据管理可下载离线版、导入和导出兼容的图鉴 JSON 或 CSV，也可单独备份或合并拥有记录。换浏览器或打开离线文件时，可用拥有记录备份迁移。

### 本地截图识别

在项目根目录新建 `.env`，填入 MiniMax 的订阅 Key。默认使用中国站的 `MiniMax-M3`。若你的订阅授权的是 M3.1 Flash，把模型改为 `MiniMax-M3.1-Flash`。国际站 Key 配 `https://api.minimax.io/v1`。

```dotenv
MINIMAX_API_KEY=在本机填入你的订阅Key
MINIMAX_MODEL=MiniMax-M3
MINIMAX_BASE_URL=https://api.minimax.cn/v1
```

使用 Node.js 22 或更新版本运行。若之前用 Python 启动了同一端口，先关闭原来的进程。

```sh
node --env-file=.env server/local.mjs
```

打开 [本地图鉴](http://127.0.0.1:8841/) 的「截图识别」。选择 JPEG、PNG 或 WebP，可在图上框选游戏区域。点击「开始识别」后，截图的选定区域会发给 MiniMax。点击标框可跳到对应结果，核对款式、渠道和数量后加入目标采购分区。栅栏、竹桩等图鉴外物件可在结果里查看。也可以手动搜索图鉴来补项。

本地服务监听 `127.0.0.1`。Key 保存在本机 `.env`，该文件已被 Git 忽略。GitHub Pages 和下载的 HTML 提供静态图鉴。截图识别接口由本地服务启用。

### 更新图鉴数据

数据更新使用 Python 3.10 以上及 curl。原始 CSV 保存在忽略提交的 `.cache/`。

```sh
python3 scripts/fetch.py --refresh
python3 scripts/build.py
```

入口、样式和交互源码位于 `src/`。只编辑页面源码时，可用 `python3 scripts/build.py --use-cache-pack` 复用上一轮规范化的数据。GitHub Pages 从 `main` 分支的 `/docs` 发布。

## 数据署名

- [ACNH Spreadsheet 社区项目及使用说明](https://nookipedia.com/wiki/Community:ACNH_Spreadsheet)
- [ACNH 社区主表及其编者](https://docs.google.com/spreadsheets/d/13d_LAJPlxMa_DubPTuirkIV4DERBMXbrWQsmSh8ReK4/edit)
- [AeonSake 维护的 ACNH 多语言表](https://docs.google.com/spreadsheets/d/1MMbsvDfu59OY9YBEAfHhFJ6O8vRTllNFgMrX7RBZuyI/edit)
- [Nookipedia 的条目资料与 CC BY-SA 授权说明](https://nookipedia.com/wiki/Nookipedia:General_disclaimer)
- [任天堂更新记录](https://en-americas-support.nintendo.com/app/answers/detail/a_id/49112)
- [The ULTIMATE Catalogue 图片索引与展示](https://catalogue.ac/)
