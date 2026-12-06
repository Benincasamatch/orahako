# 社区 Shell 模板

使用 `@orahako/sdk` 编写 API v1 替代 Shell 的最小示例，不依赖宿主私有模块。

```bash
pnpm plugin pack packages/plugin-shell-template
```

安装 ZIP 后，在「我的 → 插件 → 应用界面」选择 **Community Shell**；替代界面右上角提供「恢复默认界面」，停用、卸载或渲染异常也会自动回退到默认 Shell。

实现要点与完整契约见 [SDK 指南](../core/sdk/README.md)：

- 在作用域内认领并渲染公共 Slot（`shell.gate`、`shell.banner`、`shell.activity`、`shell.header.actions`、`shell.sidebar.footer`、`shell.overlay`），并以 `declareChildren: false` 注册 Shell。
- 通过 `BackLayerProvider` 桥接 `ctx.router.registerBackGuard`，以保证弹层优先响应 Android 返回键。
