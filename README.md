# 品味追踪器 · FELD PLAYBACK

从记得的作品出发，沿风格、配乐、改编和影响找回遗漏的记忆。画布可以拖放、筛选和手动连线。品味报告会根据画布生成文化地图、Top 10 和可逐站浏览的地点篇。

## 启动

需要 Python 3.10 或更高版本。

```bash
python -m pip install -r requirements.txt
python start-local.py
```

服务默认监听本机的 `127.0.0.1:8765`，启动器会打开浏览器。可直接访问 `/report` 查看报告。首次启动复制 `examples/` 中的演示数据。之后的画布、笔记、候选、缓存和自动补图保存在各自电脑上。

基础画布、演示和报告可本地使用。联网检索和模型联想依赖已登录且可使用配置模型的 Codex CLI。Wearlog 导入接受公开衣橱、单品或搭配分享链接。

## 图片与字体

- 瑞瓦肖全景从 [ZA/UM 的 Steam 素材](https://store.steampowered.com/app/632470/DiscoElysium/) 载入。
- 西九龙海滨公园照片由 Ceeseven 拍摄，车窗采用裁切显示。[照片](https://commons.wikimedia.org/wiki/File:Lawn_of_West_Kowloon_Waterfront_Promenade.JPG) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- 香港夜景由 Przemek Jaczewski 拍摄，车窗采用裁切显示。[照片](https://commons.wikimedia.org/wiki/File:Night_view_of_Hong_Kong_from_Tsim_Sha_Tsui.jpg) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
- 公开版使用 [Pixelify Sans](https://github.com/google/fonts/tree/main/ofl/pixelifysans)，字体许可随文件保存在 `assets/PixelifySans-OFL.txt`。
