# 动森物品图鉴

《集合啦！动物森友会》非官方简体中文物品图鉴和分区采购工具。发布入口见仓库的 GitHub Pages 设置。双击 `docs/index.html` 可在断网环境运行。

## 数据范围

内置数据针对游戏 3.0.3，共 4,852 件物品。家具、小物件、壁挂物和天花板装饰合计 2,076 件，其中艺术品的真品和赝品各计独立条目，生日纸杯蛋糕排除。除此之外还有壁纸、地板、地垫、服饰、昆虫、鱼类、海洋生物和植物。服饰按款式组聚合。所有条目都匹配了简体中文、英文和日文名称。

清单可以选获取渠道和改色方式。预算统计所选渠道的已知费用。DIY 材料按配方列明的直接消耗计算，配方中的成品材料可以直接从游戏库存使用。尺寸支持半格。「叶子装饰品」暂用 Nookipedia 的 3×1，社区表为 2×1，待游戏内复核。图鉴使用色块和占地示意，不包含游戏图片。

## 本地运行与更新

```sh
python3 -m http.server 8841 --bind 127.0.0.1 --directory docs
```

打开 [本地页面](http://127.0.0.1:8841/)。清单自动保存在当前浏览器，数据管理可下载离线版、导出和导入兼容 JSON 或 CSV。采购清单窗口支持单独备份与恢复。打开其他链接、换浏览器或保存离线文件时，使用清单备份迁移。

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
