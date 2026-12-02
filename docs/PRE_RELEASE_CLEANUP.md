# 正式版发布前待清理清单（Pre-Release Cleanup）

本文件记录 0.x 开发阶段为避免内测/开发版升级崩溃而临时保留的持久化 `migrate` 与兼容代码。计划在发布正式版（或统一重置本地 schema）前逐项清理，保持代码干净。

## 持久化 Store `migrate` 清单

> `defineStore`（`packages/core/sdk/src/store.ts`）在 `parsed.version === expectedVersion` 时会整对象覆盖 state，不会与 `init()` 浅合并；因此在 0.x 新增字段时临时递增 `version` 并保留 `migrate`。

| Store | 位置 | Persist Key | 当前 `version` | 迁移内容 / 原因 |
| --- | --- | --- | --- | --- |
| `appearanceStore` | `packages/client/ui-shell/src/store.ts` | `appearance` | `2` | 从 v1 补齐自定义背景图动态取色字段（`dynamicColorEnabled`、`backgroundPalette`、`backgroundSeedIndex`） |
| `activitySettingsStore` | `packages/client/ui-network-activity/src/state.ts` | `settings` | `2` | 从 v1 补齐简洁模式请求名称开关 `showRequestLabel`（默认 `true`）及各布尔字段默认值 |
| `pluginManagerPreferencesStore` | `packages/client/ui-plugin-manager/src/store.ts` | `preferences` | `3` | 从旧版本补齐 `autoCheckUpdates`、`lastUpdateCheck`、`showSystemPlugins` |
| `gradesSettingsStore` | `packages/plugins/grades/src/store.ts` | `grades-settings` | `2` | 从 v1 补齐 `gpaVisible`、`gpaDisplayMode`、`gradeGachaEnabled` |

## 清理方式

1. 删掉对应 Store `persist` 配置中的 `migrate` 函数，并将 `version` 归回 `1`（或保留当前版本号并仅删 `migrate`，视是否允许旧内测数据回退默认值而定）。
2. 同步移除单测中专门验证旧版本 `version: 1` 迁移的用例（`packages/client/ui-shell/tests/ui-shell.test.tsx`、`packages/client/ui-network-activity/tests/network-activity.test.tsx` 等）。
3. 清理完成后可更新或删除本文件。
