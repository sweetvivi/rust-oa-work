# rust_oa · Web

Vite + React 18 + TypeScript + Ant Design 5，风格参考 new-api。

## 本地开发

```powershell
npm install
npm run dev              # 默认 http://localhost:5273，/api 代理到 :12323
```

## 生产打包

```powershell
npm run build            # 产物在 dist/
npm run preview          # 本地起静态服务器验证
```

## 目录结构

```
web/
├── index.html
├── vite.config.ts       # /api 代理配置
├── src/
│   ├── main.tsx         # 入口：ConfigProvider zhCN + QueryClient + AntApp
│   ├── App.tsx          # 路由聚合 + RequireAuth 守卫
│   ├── api/             # axios 实例 + envelope 拆包 + 各模块 API
│   ├── store/           # zustand persist：token/refreshToken/AuthUser
│   ├── layouts/         # MainLayout（侧栏 + 顶栏）+ RequireAuth
│   └── pages/           # 每页一个目录：Login / Dashboard / Channels / ...
```

## 加一个新页面

1. `src/api/xxx.ts` 定义类型 + `xxxApi` 对象；
2. `src/pages/Xxx/List.tsx` 新建页面；
3. `src/App.tsx` 加一条 `<Route>`；
4. `src/layouts/MainLayout.tsx` 的 `menu` 数组加一项。
