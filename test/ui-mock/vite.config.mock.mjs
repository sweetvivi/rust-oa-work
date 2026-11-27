/**
 * 预览专用 Vite 配置 —— 仅用于 test/ui-mock 环境
 * 复用真实前端源码，但用插件拦截 /api 返回 mock 数据，无需后端。
 * 不修改任何业务文件。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { mockApi } from './mock-data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 真实前端源码根目录
const WEB_ROOT = path.resolve(__dirname, '../../rust_oa/web');
// 依赖装在 web/node_modules，用它的 package.json 作为解析锚点
const nodeRequire = createRequire(path.join(WEB_ROOT, 'package.json'));
const { defineConfig } = nodeRequire('vite');
const reactModule = nodeRequire('@vitejs/plugin-react');
const react = reactModule.default || reactModule;

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
    });
  });
}

function apiMockPlugin() {
  return {
    name: 'oa-api-mock',
    configureServer(server) {
      server.middlewares.use('/api', async (req, res, next) => {
        // 让 Vite 的 HMR 等内部请求正常通过
        const url = req.url || '/';
        const pathOnly = url.split('?')[0];
        const method = req.method || 'GET';

        // 读取请求体（POST/PUT）
        const body = (method === 'POST' || method === 'PUT' || method === 'PATCH')
          ? await readBody(req) : {};

        let data;
        try {
          data = mockApi(method, pathOnly, body);
        } catch (e) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ code: 500, msg: String(e), data: null }));
          return;
        }

        if (data === null) {
          // 未命中的端点：返回空对象，避免前端解构报错
          data = method === 'GET' ? {} : { ok: true };
        }

        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ code: 0, msg: 'ok', data }));
      });
    },
  };
}

export default defineConfig({
  root: WEB_ROOT,
  plugins: [react(), apiMockPlugin()],
  resolve: {
    alias: { '@': path.resolve(WEB_ROOT, 'src') },
  },
  server: {
    port: 5273,
    strictPort: true,
    host: true,
  },
});
