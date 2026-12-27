# 坐标飞轮 · 微信读书

如果你只记得一句划线里有「灵感」两个字，能找回它吗？

打开坐标飞轮，在笔记库里搜「灵感」。找到那句话后，点一下「引用创作」，原文、书名和章节就会一起进入编辑器。你只管往下写。

![坐标酱的街角书店](skills/weread-flywheel/assets/zuobiaojiang.png)

## 从 GitHub 安装

你需要一个能在本机运行命令的 Agent 和 Python 3.9 或更高版本。微信读书的只读命令行已经包含在 Skill 里。

**直接把下面这句话发给 Codex 就行。**

```text
请从 https://github.com/ZeroLabOS/weread-flywheel/tree/main/skills/weread-flywheel 安装 weread-flywheel，然后在工作台里打开我的微信读书书架。
```

如果习惯用终端，装好 Git 和 Node.js 后也可以运行以下命令。两种方式选一种即可。

```sh
npx skills add ZeroLabOS/weread-flywheel --skill weread-flywheel -g -a codex
```

在新对话里说「坐标酱，打开我的微信读书书架」，或直接输入 `$weread-flywheel`。如果 Agent 支持本地网页预览，书架就能显示在对话旁边。也可以在同一台电脑的浏览器中打开启动器返回的链接。

## 第一次连接

1. 前往[微信读书官方授权页](https://weread.qq.com/r/weread-skills)，获取自己的 API Key。
2. 回到工作台，把密钥粘贴到本机连接页的密码框里。不要把密钥发给 Agent 或贴到 GitHub。
3. 点「连接并打开我的书架」。书目会先显示，封面、笔记和阅读统计随后更新。

如果本机已设置 `WEREAD_API_KEY`，工作台会优先使用它。macOS 用户也可以在连接页选择保存到钥匙串。只临时填写的密钥会随本地服务关闭而失效。

## 试试这几句话

| 你可以这样说 | 会打开什么 |
| --- | --- |
| 坐标酱，打开我的书架 | 翻看封面，筛选在读、未读和已读完的书 |
| 在坐标飞轮里找关于「创造力」的笔记 | 跨书搜索划线和想法，给想重读的内容加星标 |
| 今天带我回顾 5 条 | 逐条重读到期和星标笔记 |
| 打开创作台 | 接着写本机草稿，或导出 Markdown |
| 打开我的阅读统计 | 按周、月、年或累计查看阅读时长 |

## 本机数据

工作台只监听 `127.0.0.1`。同步时会访问微信读书和封面图片服务。书架缓存、星标、回顾进度和已保存的草稿都在 `~/.local/share/weread-flywheel/`，按密钥分开存储。更换密钥后，原来的草稿不会自动转移。

只看页面时，Agent 无须读取整套笔记。请 Agent 帮你整理素材时，匹配的笔记可能进入对话。退出时可以说「关闭坐标飞轮」，缓存和已保存的草稿会保留。

## 从源码启动

在本仓库根目录运行，默认命令会输出包含本机访问地址的 JSON。请在自己的浏览器里打开其中的 `url`，不要分享运行链接。

```sh
python3 -B skills/weread-flywheel/scripts/launch.py open
```

查看状态或关闭服务可以分别运行以下命令。

```sh
python3 -B skills/weread-flywheel/scripts/launch.py status
python3 -B skills/weread-flywheel/scripts/launch.py stop
```

由坐标原点研究室 ZeroLab 制作。本项目为第三方工具。
