# 插件模板

复制本目录，修改 `manifest.json` 后实现 `src/index.tsx`。打包后可在应用「我的 → 插件 → 安装 ZIP」侧载。

```bash
# 独立插件仓库
pnpm add -D @orahako/sdk @orahako/ui-primitives @orahako/cli
pnpm exec orahako pack <你的插件目录>

# 宿主仓库根目录
pnpm plugin pack <你的插件目录>
```

插件组件可直接使用 Tailwind 工具类（打包器会自动编译为 `dist/tailwind.css` 并映射宿主主题 Token），自定义 CSS 可通过 `import "./style.css"` 引入；无需自行配置 Tailwind 构建。公共 API 见 [SDK 指南](../core/sdk/README.md)。
