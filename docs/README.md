# 项目文档

- [产品设计](../DESIGN.md)记录目标体验与成功标准。
- [项目约定](../AGENTS.md)记录本插件专属规则。

## 实现与维护

宿主只为包根提供客户端入口。
五个[子行](../cordis.patch.yml)经[注册函数](../src/lib/rows.ts)把启用状态交给[包根](../src/host/index.ts)。
手机客户端在本机 DSH 连接上订阅 `/api/dsh-mobile-utilities.rows`。
每条事件只包含当前启用的子路径名，连接建立时先发送完整快照。
[客户端](../src/client/index.ts)为每个开启的条目创建独立 Cordis 子插件，停用时释放该插件的服务、样式、插槽与触控监听。
桌面和平板不订阅。Atlas 通过[设置声明](../atlas/settings.json)绑定原生开关，功能开关开启时依赖总开关，
两个输入项分别声明使用影响。

升级后检查抽屉布局的 `data-sidebar-drawer`、`data-sidebar-mask` 和 `role="dialog"`，
并核对插件页详情内的返回按钮及紧凑布局外层的列表按钮。
输入框沿用 `conversation.input.overlay`、`conversation.composer.dock` 和 `data-composer-*`。
首条消息动画通过 `mobileComposerCollapse` 识别预览。

收起时，用户点按后在同一次点击中聚焦编辑器才会展开。
展开后，同一对话内带 `data-dsh-composer-edit` 的可用按钮可以直接处理用户点击。
编辑器已有焦点时，阻止按下按钮转移焦点，保留按钮自身的填入和光标处理。
语音活动仍优先，其他背景点击沿用收起规则。

## 验证

`pnpm test` 构建并测试各功能、原生子行映射、真实 Cordis 上的独立启停与卸载，以及异常快照处理。
`pnpm run check` 补充类型、产物和宿主版本检查。
在开发工作区构建本包、`dsh-first-message-motion` 和 `dsh-next-actions` 后，运行 `node scripts/verify-web.mts`，
用一次性 Web 配置验证首发动画、引用、草稿恢复、收起和展开时选用建议、连续换选时的焦点、编辑后追加与背景收起。
[截图脚本](../scripts/shots.mts)取全宽侧栏的中英文画面。
iPhone 主屏幕应用顶部留白、软键盘及浏览器系统返回手势还需在真机检查。
