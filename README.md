# 转 PDF

把**照片**和 **Word（.docx）** 转成 PDF。全程本机完成，不上传。拍文件默认做成**白纸扫描件**（去阴影、纸面拉白）；**默认无水印**，需要时打开开关自己填文字。

有两套入口：

- **网页版**：电脑浏览器打开，手机浏览器也能自适应
- **Android APK**：装到手机离线用

做法对齐这些 GitHub 开源项目：

- 照片：[josch/img2pdf](https://github.com/josch/img2pdf) — 一张图一页、按比例适配、不加水印
- Word：[mwilliamson/mammoth](https://github.com/mwilliamson/python-mammoth) — 解析 `docx` 的 `document.xml` / 样式 / 内嵌图
- 输出：Android 系统 `PdfDocument`（无第三方 SDK）
- 水印：可选斜向平铺文字；开关关闭或文案为空时不加
- 扫描增强：拍文件去阴影、把背景拉到白纸色，尽量看不出拍照痕迹（可关）

Word 复杂版式（文本框、修订、SmartArt、分栏）会简化，不等于 Word 打印预览 1:1。老格式 `.doc` 不支持，请先另存为 `.docx`。

License: MIT.

## 网页版（电脑 / 手机浏览器）

转换在浏览器本地完成，文件不上传。电脑、手机打开同一套页面，窄屏自动变成单列。

```bash
bash web/start.sh
# 浏览器打开 http://127.0.0.1:8765/index.html
```

手机和电脑同一局域网时，用电脑的局域网 IP 访问同一端口即可，例如 `http://192.168.x.x:8765/`。

也可直接打开 `web/index.html`（推荐还是走 `start.sh`，避免部分浏览器限制本地文件）。

## Android 安装

把 `android/dist/pdfkit-debug.apk` 拷到手机安装（需允许未知来源）。

## 自己打包

本机需要 `ANDROID_HOME`（Android SDK）和 JDK。不依赖 Gradle、不访问网络。

```bash
export ANDROID_HOME=~/Library/Android/sdk
bash android/build.sh
# 产物：android/dist/pdfkit-debug.apk
```

## 用法

1. 打开网页或 App
2. 默认不加水印。若要加水印：打开「添加文字水印」，填自定义文案
3. **照片转 PDF**：可多选，铺满 A4、不留边框。默认扫描增强（去阴影 / 拉白）；拍风景请关掉该开关
4. **Word 转 PDF**：选 `.docx`
5. 网页版先在右侧（手机在下方）预览每一页，再点「下载 PDF」；App 保存到系统「下载」

Android 上也可从相册或文件管理器「分享到」本应用。
